import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
const exec = promisify(execFile);
const sourceId = randomUUID();
const sessionId = randomUUID();
const submissionId = randomUUID();
const publicationId = randomUUID();
const operationId = randomUUID();
const systemId = "example/core";
const oldCommit = "a".repeat(40);
const newCommit = "b".repeat(40);
const laterCommit = "c".repeat(40);
const siteRoute = `/api/timds/sources/${sourceId}/site`;
const sourceRoute = `/api/timds/design-systems/${sourceId}`;
const publishRoute = `/api/timds/submissions/${submissionId}/publish`;
const sessionRoute = `/api/timds/sessions/${sessionId}`;
const publicationRoute = `/api/timds/publications/${publicationId}`;
const publicRoot = "https://example.test/design-system/";
const liveUrl = "https://live.example.test/";
const site = {
  id: randomUUID(), sourceId, operationId, url: "https://site.example.test/",
  sourceCommit: oldCommit, deployedCommit: oldCommit, status: "ready", stage: "ready",
  deployments: [{ sourceCommit: oldCommit, status: "ready", stage: "ready" }],
};
const failedDeployment = {
  sourceCommit: newCommit, status: "failed", stage: "build",
  error: "Site build failed.", buildOutput: "Astro: Cannot resolve src/components/Hero.astro",
};
const failedSite = { ...site, sourceCommit: newCommit, status: "failed", stage: "build", error: failedDeployment.error, deployments: [failedDeployment, ...site.deployments] };

async function fixture(t, route, { workspace = true } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "timds-hosted-site-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const requests = [];
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const entry = {
      url: request.url, method: request.method, authorization: request.headers.authorization,
      ...(request.headers["x-timds-content-principal"] ? { principal: request.headers["x-timds-content-principal"] } : {}),
      body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined,
    };
    requests.push(entry);
    const result = await route(entry);
    if (result?.hang) return;
    if (!result) return response.writeHead(404).end(JSON.stringify({ error: "Route not found" }));
    const { status = 200, payload, headerOnly } = result;
    response.writeHead(status, { "Content-Type": "application/json", "X-TimDS-API-Version": "1" });
    response.end(JSON.stringify(headerOnly ? payload : { apiVersion: 1, ...payload }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const portal = `http://127.0.0.1:${server.address().port}`;
  const session = { id: sessionId, sourceId, systemId, status: "open", liveUrl };
  const provider = { kind: "hosted", url: portal };
  const state = path.join(root, ".timds", "session.json");
  if (workspace) {
    await mkdir(path.dirname(state));
    await writeFile(state, JSON.stringify({ apiVersion: 1, session, provider, files: [] }));
    await writeFile(path.join(root, "timds.json"), JSON.stringify({ systemId, provider }));
    await mkdir(path.join(root, "site"));
    await writeFile(path.join(root, "site", "timds.consumer.json"), JSON.stringify({ designSystem: { workspace: true, systemId } }));
  }
  const env = { ...process.env, TIMDS_ACCESS_TOKEN: "timds_smoke", TIMDS_PORTAL_URL: "", TIMDS_SKILLS_REFRESH: "off" };
  const run = async (...args) => {
    const options = { cwd: root, env, timeout: 12_000 };
    try { return { ...await exec(process.execPath, [cli, ...args], options), code: 0 }; }
    catch (error) {
      if (typeof error.code !== "number") throw error;
      return { code: error.code, stdout: error.stdout, stderr: error.stderr };
    }
  };
  return { portal, root, state, session, run, requests, env };
}

test("hosted site CLI discovers the live preview and reads session diagnostics", async t => {
  const f = await fixture(t, ({ url }) => {
    if (url === sessionRoute + "/status") return { payload: { session: f.session } };
    if (url !== sessionRoute + "/diagnostics") return;
    return { headerOnly: true, payload: {
      state: "running", dev: { state: "ready", site: "failed", output: "Cannot find site module" },
      dependencyCache: { state: "hit" }, siteDependencyCache: { state: "miss" },
      wakeStartedAt: "2026-11-17T00:00:00Z", wakePhases: { siteDependencies: 357 },
    } };
  });
  const status = await f.run("status", "--root", path.join(f.root, "site"), "--json");
  assert.equal(status.code, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).sitePreviewUrl, liveUrl + "site/");
  const diagnostics = await f.run("diagnostics");
  assert.equal(diagnostics.code, 0, diagnostics.stderr);
  for (const content of [/Site preview: failed/, /Cannot find site module/, /Dependency cache: hit/, /Site dependency cache: miss/, /siteDependencies: 357 ms/]) {
    assert.match(diagnostics.stdout, content);
  }
  const json = await f.run("diagnostics", "--json");
  assert.equal(json.code, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).dev.site, "failed");
  await rm(path.join(f.root, "site"), { recursive: true });
  const noSite = await f.run("status", "--json");
  assert.equal(noSite.code, 0, noSite.stderr);
  assert.equal(JSON.parse(noSite.stdout).sitePreviewUrl, undefined);
});

test("site show reports failed build output and retry reuses the host operation", async t => {
  let authorized = false;
  const f = await fixture(t, request => {
    if (request.url === siteRoute) return { payload: { site: failedSite } };
    if (request.url === sourceRoute.replace(sourceId, encodeURIComponent(systemId))) return { payload: { source: { id: sourceId } } };
    if (request.url === siteRoute + "/retry") return authorized
      ? { status: 202, payload: { site: { ...failedSite, status: "deploying", error: null } } }
      : { status: 403, payload: { error: "An active host administrator is required." } };
  });
  await rm(f.state); // A hosted source checkout can resolve its manifest without a session.
  const summary = await f.run("site", "show");
  assert.equal(summary.code, 0, summary.stderr);
  assert.match(summary.stdout, new RegExp(`Requested commit: ${newCommit}`));
  assert.match(summary.stdout, new RegExp(`Deployed commit: ${oldCommit}`));
  assert.match(summary.stdout, /Recent deployments:/);
  assert.match(summary.stdout, /Cannot resolve src\/components\/Hero\.astro/);
  const wait = await f.run("site", "show", "--source-id", sourceId, "--wait", "--json");
  assert.equal(wait.code, 1);
  const result = JSON.parse(wait.stdout);
  assert.equal(result.siteDeployment.status, "failed");
  assert.equal(result.site.deployments[0].buildOutput, failedDeployment.buildOutput);
  const refused = await f.run("site", "retry", "--source-id", sourceId);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /active host administrator/);
  authorized = true;
  const retry = await f.run("site", "retry", "--source-id", sourceId, "--json");
  assert.equal(retry.code, 0, retry.stderr);
  assert.equal(JSON.parse(retry.stdout).site.status, "deploying");
  assert.deepEqual(f.requests.at(-1), {
    url: siteRoute + "/retry", method: "POST", authorization: "Bearer timds_smoke",
    body: { apiVersion: 1, operationId },
  });
});

test("site show waits for a pinned commit and times out while an older commit is ready", async t => {
  let reads = 0;
  let deploy = false;
  const f = await fixture(t, ({ url }) => {
    if (url !== siteRoute) return;
    reads++;
    return { payload: { site: deploy && reads >= 2 ? { ...site, sourceCommit: newCommit, deployedCommit: newCommit } : site } };
  }, { workspace: false });
  const args = ["site", "show", "--source-id", sourceId, "--portal-url", f.portal, "--wait", "--commit", newCommit, "--json"];
  const timeout = await f.run(...args, "--timeout-seconds", "1");
  assert.equal(timeout.code, 1);
  assert.equal(JSON.parse(timeout.stdout).siteDeployment.status, "timeout");
  deploy = true;
  reads = 0;
  const success = await f.run(...args, "--timeout-seconds", "9");
  assert.equal(success.code, 0, success.stderr);
  assert.deepEqual(JSON.parse(success.stdout).siteDeployment, { sourceCommit: newCommit, status: "ready" });
  assert.equal(reads, 2);
});

test("site show reports a failure before the deployment starts and ignores an earlier commit's error", async t => {
  const failure = {
    ...site, sourceCommit: newCommit, status: "failed", stage: "load",
    error: "Site operation failed before the build started.",
  };
  let currentSite = failure;
  const f = await fixture(t, ({ url }) => url === siteRoute && { payload: { site: currentSite } });
  const args = ["site", "show", "--wait", "--commit", newCommit, "--timeout-seconds", "1", "--json"];

  const failed = await f.run(...args);
  assert.equal(failed.code, 1);
  assert.deepEqual(JSON.parse(failed.stdout).siteDeployment, {
    sourceCommit: newCommit, status: "failed", stage: "load", error: failure.error,
  });

  // The desired pointer can change before the host resets the old error.
  currentSite = { ...failedSite, sourceCommit: laterCommit };
  const waiting = await f.run("site", "show", "--wait", "--commit", laterCommit, "--timeout-seconds", "1", "--json");
  assert.equal(waiting.code, 1);
  assert.equal(JSON.parse(waiting.stdout).siteDeployment.status, "timeout");
});

test("site show detects a superseded commit without a deployment row", async t => {
  let reads = 0;
  const f = await fixture(t, ({ url }) => {
    if (url === siteRoute) return { payload: { site: ++reads === 1
      ? { ...site, sourceCommit: newCommit, status: "deploying" }
      : { ...site, sourceCommit: laterCommit, deployedCommit: laterCommit },
    } };
    if (url === sourceRoute) return { payload: {
      currentVersion: { sourceCommit: laterCommit },
      versions: [{ sourceCommit: newCommit }],
    } };
  });
  const args = ["site", "show", "--wait", "--timeout-seconds", "8", "--json"];
  const observed = await f.run(...args);
  assert.equal(observed.code, 1);
  assert.equal(JSON.parse(observed.stdout).siteDeployment.status, "superseded");
  assert.equal(JSON.parse(observed.stdout).siteDeployment.sourceCommit, newCommit);
  assert.equal(reads, 2);
  assert.equal(f.requests.some(request => request.url === sourceRoute), false);

  const pinned = await f.run(...args, "--commit", newCommit);
  assert.equal(pinned.code, 1);
  assert.equal(JSON.parse(pinned.stdout).siteDeployment.status, "superseded");
  assert.equal(f.requests.at(-1).url, sourceRoute);
});

test("site show includes source discovery in the wait deadline", async t => {
  const lookup = `/api/timds/design-systems/${encodeURIComponent(systemId)}`;
  const f = await fixture(t, ({ url }) => url === lookup && { hang: true });
  await rm(f.state);
  const result = await f.run("site", "show", "--wait", "--timeout-seconds", "1", "--json");
  assert.equal(result.code, 1);
  assert.deepEqual(JSON.parse(result.stdout).siteDeployment, {
    sourceCommit: null, status: "timeout",
    error: "Timed out after 1 seconds waiting for the site deployment.",
  });
  assert.deepEqual(f.requests.map(request => request.url), [lookup]);
});

test("site show honors an explicit source and host from another host's session", async t => {
  const remote = await fixture(t, ({ url }) => url === siteRoute && { payload: { site } }, { workspace: false });
  const local = await fixture(t, () => undefined);
  const implicit = await local.run("site", "show", "--portal-url", remote.portal, "--json");
  assert.equal(implicit.code, 1);
  assert.match(implicit.stderr, /Session belongs to a different TimDS host/);
  assert.equal(remote.requests.length, 0);

  const explicit = await local.run("site", "show", "--source-id", sourceId, "--portal-url", remote.portal, "--json");
  assert.equal(explicit.code, 0, explicit.stderr);
  assert.deepEqual(JSON.parse(explicit.stdout).site, site);
  assert.deepEqual(remote.requests.map(request => request.url), [siteRoute]);
  assert.equal(local.requests.length, 0);
});

test("an editor without manual publish rights can follow a rolling publication without publishing twice", async t => {
  let rollingPublish = true;
  const list = `/api/timds/design-systems/${encodeURIComponent(systemId)}/submissions?current=true`;
  const f = await fixture(t, ({ url, method }) => {
    if (url === list && method === "GET") return { payload: {
      canPublish: false, rollingPublish,
      ...(rollingPublish === undefined ? {} : { rollingPublishDefault: false, rollingPublishOverride: rollingPublish || null }),
      submissions: [{ id: submissionId, sessionId, status: "submitted", autoPublish: false }],
    } };
    if (url === sessionRoute + "/submit" && method === "POST") return { payload: {
      session: { ...f.session, baseRevision: oldCommit },
      submission: { id: submissionId, ...(rollingPublish ? { publicationId } : {}) },
    } };
    if (url === publicationRoute && method === "GET") return { payload: { publication: { id: publicationId, status: "queued" } } };
  });
  const settings = await f.run("submissions", "--json");
  assert.equal(settings.code, 0, settings.stderr);
  const { canPublish, rollingPublish: enabled, rollingPublishDefault, rollingPublishOverride, submissions } = JSON.parse(settings.stdout);
  assert.equal(canPublish, false);
  assert.equal(enabled, true);
  assert.equal(rollingPublishDefault, false);
  assert.equal(rollingPublishOverride, true);
  assert.equal(submissions[0].autoPublish, false);
  const submitted = await f.run("submit", "--note", "Update palette");
  assert.equal(submitted.code, 0, submitted.stderr);
  assert.ok(submitted.stdout.includes(submissionId));
  assert.ok(submitted.stdout.includes(`publication show ${publicationId} --portal-url '${f.portal}'`), submitted.stdout);
  const receipt = await f.run("submit", "--note", "Update palette", "--json");
  assert.equal(JSON.parse(receipt.stdout).submission.publicationId, publicationId);
  const checked = await f.run("publication", "show", publicationId, "--portal-url", f.portal, "--json");
  assert.equal(JSON.parse(checked.stdout).status, "queued");
  assert.deepEqual(f.requests.map(row => row.url), [list, sessionRoute + "/submit", sessionRoute + "/submit", publicationRoute]);
  for (const mode of [false, undefined]) {
    rollingPublish = mode;
    const current = await f.run("submissions", "--json");
    assert.equal(current.code, 0, current.stderr);
    assert.equal(JSON.parse(current.stdout).rollingPublish, mode);
    assert.equal(JSON.parse(current.stdout).rollingPublishOverride, mode === false ? null : undefined);
    const manual = await f.run("submit", "--note", "Manual review");
    assert.equal(manual.code, 0, manual.stderr);
    assert.ok(manual.stdout.includes(submissionId));
    assert.doesNotMatch(manual.stdout, /publication show/);
  }
  assert.match((await f.run("submissions")).stdout, /unavailable/);
  assert.ok(!f.requests.some(row => row.url === publishRoute));
  assert.ok(f.requests.filter(row => row.url === sessionRoute + "/submit").every(row => !Object.hasOwn(row.body, "autoPublish")));
});

test("hosted submit keeps the explicit publication choice through rebase and refuses unsafe fallback", async t => {
  const route = sessionRoute + "/submit-with-options";
  const f = await fixture(t, ({ url, method, body }) => {
    if (url !== route || method !== "POST" || body.note === "Older host") return;
    const session = { ...f.session, baseRevision: newCommit };
    if (f.requests.length === 1) return { status: 409, payload: {
      session, stale: true, conflicts: [], files: [], rebasedChanges: { changedFiles: body.changedFiles, deletedPaths: [] },
    } };
    return { payload: { session, submission: { id: submissionId, autoPublish: body.autoPublish, ...(body.autoPublish ? { publicationId } : {}) } } };
  });
  for (const args of [["--auto-publish", "--no-auto-publish"], ["--auto-publish=false"], ["--auto-publish", "false"], ["--no-auto-publsh=true"]]) {
    assert.equal((await f.run("submit", "--note", "Review", ...args)).code, 1);
  }
  const preview = await f.run("submit", "--note", "Review", "--no-auto-publish", "--resolve", "notes.txt", "--dry-run", "--json");
  assert.equal(JSON.parse(preview.stdout).autoPublish, false);
  assert.equal(f.requests.length, 0);
  const review = await f.run("submit", "--note", "Review", "--no-auto-publish", "--json");
  assert.equal(review.code, 0, review.stderr);
  assert.deepEqual(JSON.parse(review.stdout).submission, { id: submissionId, autoPublish: false });
  assert.equal(f.requests[1].body.baseRevision, newCommit);
  const automatic = await f.run("submit", "--auto-publish", "--note", "Release", "--json");
  assert.equal(automatic.code, 0, automatic.stderr);
  assert.equal(JSON.parse(automatic.stdout).submission.publicationId, publicationId);
  assert.equal((await f.run("submit", "--no-auto-publish", "--note", "Older host")).code, 1);
  assert.deepEqual(f.requests.map(row => row.body.autoPublish), [false, false, true, false]);
  assert.ok(f.requests.every(row => row.url === route));
});

test("hosted submit and update synchronize merged files without sending or overwriting edits made in flight", async t => {
  const file = (path, text) => ({ path, encoding: "base64", content: Buffer.from(text).toString("base64"), mode: "100644" });
  let merged;
  const f = await fixture(t, async ({ body }) => {
    if (f.requests.length === 1) {
      await writeFile(path.join(f.root, "next.txt"), "in progress");
      await writeFile(path.join(f.root, "CHANGELOG.md"), "## Unreleased\n");
      return { status: 409, payload: {
        session: { ...f.session, baseRevision: oldCommit }, stale: true, conflicts: [],
        files: [file("obsolete.txt", "earlier")], rebasedChanges: { changedFiles: body.changedFiles, deletedPaths: [] },
      } };
    }
    if (f.requests.length === 2) {
      merged = [...body.changedFiles.filter(item => item.path !== "page.html"), file("page.html", "ours and theirs"), file("added.txt", "theirs")];
      return { payload: { session: { ...f.session, baseRevision: newCommit }, files: merged, submission: { id: submissionId } } };
    }
    await writeFile(path.join(f.root, "next.txt"), "later");
    return { payload: { session: { ...f.session, baseRevision: laterCommit }, files: [...merged, ...body.changedFiles] } };
  });
  await writeFile(path.join(f.root, "page.html"), "ours");
  await writeFile(path.join(f.root, "CHANGELOG.md"), "## Unreleased\n\n- Edit page\n");
  const review = await f.run("submit", "--note", "Review", "--no-auto-publish", "--json");
  assert.equal(review.code, 0, review.stderr);
  assert.equal(JSON.parse(review.stdout).submission.id, submissionId);
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.requests[1].body.changedFiles, f.requests[0].body.changedFiles);
  assert.equal(await readFile(path.join(f.root, "CHANGELOG.md"), "utf8"), "## Unreleased\n");
  await writeFile(path.join(f.root, "CHANGELOG.md"), "## Unreleased\n\n- Edit page\n");
  assert.equal(await readFile(path.join(f.root, "page.html"), "utf8"), "ours and theirs");
  assert.equal(await readFile(path.join(f.root, "added.txt"), "utf8"), "theirs");
  await assert.rejects(readFile(path.join(f.root, "obsolete.txt")), { code: "ENOENT" });
  const update = await f.run("update", "--note", "Next", "--json");
  assert.equal(update.code, 0, update.stderr);
  assert.equal(f.requests[2].body.baseRevision, newCommit);
  assert.deepEqual(f.requests[2].body.changedFiles, [file("next.txt", "in progress")]);
  assert.deepEqual(f.requests[2].body.deletedPaths, []);
  const draft = await f.run("submit", "--note", "Later", "--dry-run", "--json");
  assert.deepEqual(JSON.parse(draft.stdout).changedFiles, [file("next.txt", "later")]);
});

test("a concurrent local conflict keeps the accepted publication receipt and the prior workspace baseline", async t => {
  const f = await fixture(t, async ({ body }) => {
    await writeFile(path.join(f.root, "page.html"), "still editing");
    const files = body.changedFiles.map(item => item.path === "page.html" ? { ...item, content: Buffer.from("merged").toString("base64") } : item);
    return { payload: { session: { ...f.session, baseRevision: newCommit }, files, submission: { id: submissionId, publicationId } } };
  });
  await writeFile(path.join(f.root, "page.html"), "reviewed");
  const release = await f.run("submit", "--note", "Release", "--auto-publish", "--json");
  assert.equal(release.code, 0, release.stderr);
  const receipt = JSON.parse(release.stdout);
  assert.equal(receipt.submission.publicationId, publicationId);
  assert.ok(receipt.checkCommand.includes(publicationId));
  assert.equal(receipt.applied, false);
  assert.deepEqual(receipt.localConflicts, ["page.html"]);
  assert.equal(await readFile(path.join(f.root, "page.html"), "utf8"), "still editing");
  assert.deepEqual(JSON.parse(await readFile(f.state, "utf8")).files, []);
  assert.equal(f.requests.length, 1);
});

test("a linked release note submits from the snapshot and a later unsafe link cannot hide the receipt", async t => {
  const f = await fixture(t, async ({ body }) => {
    await symlink("../outside", path.join(f.root, "work-in-progress"));
    const files = [...body.changedFiles, { path: "page.html", encoding: "base64", content: Buffer.from("theirs").toString("base64") }];
    return { payload: { session: { ...f.session, baseRevision: newCommit }, files, submission: { id: submissionId, publicationId } } };
  });
  await writeFile(path.join(f.root, "notes.md"), "## Unreleased\n\n- Edit page\n");
  await symlink("notes.md", path.join(f.root, "CHANGELOG.md"));
  const release = await f.run("submit", "--note", "Release", "--auto-publish", "--json");
  assert.equal(release.code, 0, release.stderr);
  const receipt = JSON.parse(release.stdout);
  assert.equal(receipt.submission.publicationId, publicationId);
  assert.ok(receipt.checkCommand.includes(publicationId));
  assert.equal(receipt.applied, false);
  assert.ok(receipt.localSyncError);
  await assert.rejects(readFile(path.join(f.root, "page.html")), { code: "ENOENT" });
  assert.equal(f.requests.length, 1);
});

test("a local path added during a stale submit stops an overlapping automatic retry", async t => {
  const f = await fixture(t, async ({ body }) => {
    await mkdir(path.join(f.root, "links"), { recursive: true });
    await writeFile(path.join(f.root, "links/page.html"), "local draft");
    return { status: 409, payload: {
      session: { ...f.session, baseRevision: newCommit }, stale: true, conflicts: [],
      files: [{ path: "links", encoding: "base64", content: Buffer.from("theirs").toString("base64") }],
      rebasedChanges: { changedFiles: body.changedFiles, deletedPaths: [] },
    } };
  });
  const release = await f.run("submit", "--note", "Release", "--auto-publish", "--json");
  assert.equal(release.code, 1);
  assert.deepEqual(JSON.parse(release.stdout).localConflicts, ["links"]);
  assert.equal(await readFile(path.join(f.root, "links/page.html"), "utf8"), "local draft");
  assert.equal(f.requests.length, 1);
});

test("a recovered submission receipt without a snapshot never advances only the local revision", async t => {
  const f = await fixture(t, () => ({ payload: {
    session: { ...f.session, baseRevision: newCommit }, submission: { id: submissionId, publicationId },
  } }));
  const before = JSON.parse(await readFile(f.state, "utf8"));
  before.session.baseRevision = oldCommit;
  await writeFile(f.state, JSON.stringify(before));
  const recovery = await f.run("submit", "--note", "Release", "--auto-publish", "--json");
  assert.equal(recovery.code, 0, recovery.stderr);
  const receipt = JSON.parse(recovery.stdout);
  assert.equal(receipt.applied, false);
  assert.equal(receipt.submission.publicationId, publicationId);
  const next = await f.run("submit", "--note", "Continue", "--dry-run", "--json");
  assert.equal(JSON.parse(next.stdout).baseRevision, oldCommit);
  assert.equal(f.requests.length, 1);
});

test("publication show can read by ID independently of the enclosing workspace", async t => {
  let returnedId = publicationId;
  const f = await fixture(t, request => {
    if (request.url === publicationRoute) return { payload: { publication: { id: returnedId, status: "queued" } } };
  });
  // Even a workspace selected for a different binary release can supply the host.
  await writeFile(path.join(f.root, ".timds", "installation.json"), JSON.stringify({
    schemaVersion: 2, name: "@dtconcepts/timds", mode: "binary", version: "0.0.1", executable: "timds-cli",
  }));
  const current = await f.run("publication", "show", publicationId);
  assert.equal(current.code, 0, current.stderr);
  assert.ok(current.stdout.includes(`Publication ${publicationId}: queued`), current.stdout);

  // An explicit host needs no workspace discovery or session metadata.
  await writeFile(f.state, "unfinished JSON");
  const args = ["publication", "show", publicationId, "--portal-url", f.portal, "--token", "publication_reader"];
  const shown = await f.run(...args, "--json");
  assert.equal(shown.code, 0, shown.stderr);
  assert.equal(JSON.parse(shown.stdout).id, publicationId);
  assert.equal(f.requests.at(-1).authorization, "Bearer publication_reader");
  returnedId = randomUUID();
  const mismatched = await f.run(...args);
  assert.notEqual(mismatched.code, 0);
  assert.equal(mismatched.stdout, "");
  assert.deepEqual(f.requests.map(request => [request.method, request.url]), Array(3).fill(["GET", publicationRoute]));
});

test("publish follows its release ID and preserves a successful publication on site failure", async t => {
  let currentSite = site;
  let stall = false;
  let siteUnavailable = false;
  let accepted = "published";
  let acceptedId = publicationId;
  const published = { id: publicationId, sourceId, submissionId, status: "published", stage: "close", error: null, result: {
    publicRoot, version: "2026.11.17-1", publication: { version_id: publicationId },
  } };
  const f = await fixture(t, ({ url, body, method }) => {
    if (url === publishRoute && (body.preflight || body.dryRun)) return { payload: {
      preflight: { submissionId, sessionId, systemId, version: "2026.11.17-1" },
    } };
    if (url === publishRoute) return { status: 202, payload: {
      publication: accepted === "published" ? published : { id: acceptedId, sourceId, submissionId, status: accepted, stage: "queued", error: null, result: null },
    } };
    if (url === sessionRoute + "/status") return { payload: { session: f.session, submissions: [{ id: submissionId, status: "submitted" }] } };
    if (url === publicationRoute && method === "GET") return { payload: { publication: { ...published, status: "failed", stage: "build", error: "Build failed: missing token color.brand", result: null } } };
    if (url === siteRoute) {
      if (stall) return { hang: true };
      if (siteUnavailable) return { status: 503, payload: { error: "Temporary site read failure" } };
      return { payload: { site: currentSite } };
    }
    if (url === sourceRoute) return { payload: {
      currentVersion: { id: randomUUID(), sourceCommit: oldCommit },
      versions: [{ id: publicationId, sourceCommit: newCommit }],
    } };
  });
  const dryRun = await f.run("publish", "--submission", submissionId, "--dry-run", "--json");
  assert.equal(dryRun.code, 0, dryRun.stderr);
  assert.equal(f.requests.length, 1);
  const pending = await f.run("publish", "--submission", submissionId, "--yes");
  assert.equal(pending.code, 0, pending.stderr);
  assert.match(pending.stdout, /Published: https:\/\/example\.test/);
  // The id is printed as soon as the host accepts, before the published line.
  const acceptedLine = pending.stdout.indexOf(`Publication ${publicationId}: published (submission ${submissionId})`);
  assert.ok(acceptedLine >= 0 && acceptedLine < pending.stdout.indexOf("Published:"), pending.stdout);
  const npx = "npx --yes @dtconcepts/timds@latest";
  const checkArgs = `publication show ${publicationId} --portal-url '${f.portal}'`;
  assert.ok(pending.stdout.includes(`Check: ${npx} ${checkArgs}`), pending.stdout);
  assert.match(pending.stdout, new RegExp(`Site deployment ${newCommit}: pending`));
  assert.ok(pending.stdout.includes(`Follow: ${npx} site show --source-id ${sourceId} --portal-url '${f.portal}' --wait --commit ${newCommit}`), pending.stdout);
  currentSite = failedSite;
  const failed = await f.run("publish", "--submission", submissionId, "--yes", "--wait-site", "--json");
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /Design System publication succeeded/);
  const report = JSON.parse(failed.stdout);
  assert.equal(report.status, "published");
  assert.equal(report.result.publicRoot, publicRoot);
  assert.equal(report.siteDeployment.status, "failed");
  assert.equal(report.site.deployments[0].buildOutput, failedDeployment.buildOutput);
  assert.equal(JSON.parse(await readFile(f.state, "utf8")).session.status, "closed");
  currentSite = null;
  const noSite = await f.run("publish", "--submission", submissionId, "--yes", "--wait-site", "--json");
  assert.equal(noSite.code, 0, noSite.stderr);
  assert.equal(JSON.parse(noSite.stdout).site, null);
  assert.equal(f.requests.at(-1).url, siteRoute);

  siteUnavailable = true;
  const unavailable = await f.run("publish", "--submission", submissionId, "--yes", "--json");
  assert.equal(unavailable.code, 0, unavailable.stderr);
  const unavailableReport = JSON.parse(unavailable.stdout);
  assert.equal(unavailableReport.siteDeployment.status, "unknown");
  assert.equal(unavailableReport.siteDeployment.sourceCommit, newCommit);
  assert.match(unavailableReport.siteFollowCommand, new RegExp(`--wait --commit ${newCommit}$`));

  // --no-wait returns after the accept, leaves a queued session open, and
  // publication show reads the state later without writing anything.
  assert.match((await f.run("publish", "--submission", submissionId, "--yes", "--no-wait", "--wait-site")).stderr, /--no-wait returns before the site deploys/);
  assert.match((await f.run("publish", "--submission", submissionId, "--no-wait", "--dry-run")).stderr, /--no-wait requires a publication/);
  await writeFile(f.state, JSON.stringify({ apiVersion: 1, session: f.session, provider: { kind: "hosted", url: f.portal }, files: [] }));
  accepted = "queued";
  const before = f.requests.length;
  const started = await f.run("publish", "--yes", "--no-wait");
  assert.equal(started.code, 0, started.stderr);
  assert.ok(started.stdout.trim().endsWith(`Publication ${publicationId}: queued (submission ${submissionId})\nCheck: ${npx} ${checkArgs}`), started.stdout);
  assert.equal(JSON.parse(await readFile(f.state, "utf8")).session.status, "open");
  assert.ok(f.requests.slice(before).every(request => request.url !== publicationRoute && request.url !== siteRoute), "no polling");
  const startedJson = await f.run("publish", "--yes", "--no-wait", "--json");
  assert.equal(startedJson.code, 0, startedJson.stderr);
  assert.ok(startedJson.stderr.includes(`Check: ${npx} ${checkArgs}`), startedJson.stderr);
  assert.deepEqual(JSON.parse(startedJson.stdout), { id: publicationId, sourceId, submissionId, status: "queued", stage: "queued", error: null, result: null, apiVersion: 1 });
  const read = before => f.requests.slice(before).map(request => `${request.method} ${request.url}`);
  const shown = await f.run("publication", "show", publicationId, "--portal-url", f.portal);
  assert.equal(shown.code, 0, shown.stderr);
  assert.equal(shown.stdout.trim(), [`Publication ${publicationId}: failed (build)`, `Submission: ${submissionId}`,
    "Error: Build failed: missing token color.brand", `Source: ${sourceId}`].join("\n"));
  const reads = f.requests.length;
  const shownJson = await f.run("publication", "show", publicationId, "--json");
  assert.equal(shownJson.code, 0, shownJson.stderr);
  assert.equal(JSON.parse(shownJson.stdout).error, "Build failed: missing token color.brand");
  assert.deepEqual(read(reads), [`GET ${publicationRoute}`]);
  assert.notEqual((await f.run("publication", "show", randomUUID(), "--portal-url", f.portal)).code, 0);

  // An npm client can copy the printed command and run its pinned CLI.
  await writeFile(path.join(f.root, "package.json"), JSON.stringify({ scripts: { timds: "timds" } }));
  await mkdir(path.join(f.root, "node_modules", ".bin"), { recursive: true });
  await symlink(cli, path.join(f.root, "node_modules", ".bin", "timds"));
  const npmOptions = { cwd: f.root, env: f.env };
  const viaScript = await exec("npm", ["run", "--silent", "timds", "--", "publish", "--yes", "--no-wait"], npmOptions);
  const check = viaScript.stdout.split("\n").find(line => line.startsWith("Check: "))?.slice("Check: ".length);
  assert.equal(check, `npm run timds -- ${checkArgs}`);
  const checked = await exec("sh", ["-c", check], npmOptions);
  assert.ok(checked.stdout.includes(`Publication ${publicationId}: failed (build)`), checked.stdout);

  acceptedId = "two words";
  const malformed = await f.run("publish", "--yes", "--no-wait");
  assert.notEqual(malformed.code, 0);
  assert.doesNotMatch(malformed.stdout, /Check:/);

  accepted = "published";
  stall = true;
  const timeout = await f.run("publish", "--submission", submissionId, "--yes", "--wait-site", "--timeout-seconds", "1", "--json");
  assert.equal(timeout.code, 1);
  const timeoutReport = JSON.parse(timeout.stdout);
  assert.equal(timeoutReport.siteDeployment.status, "timeout");
  assert.equal(timeoutReport.siteFollowCommand, undefined);
});

test("rollback only replaces the live release the publisher reviewed", async t => {
  const targetLabel = "2026.11.16-1";
  const targetId = randomUUID();
  const newerId = randomUUID();
  let currentVersionId = publicationId;
  let publishDuringRollback = false;
  const f = await fixture(t, ({ url, method, body }) => {
    if (url !== `/api/timds/design-systems/${encodeURIComponent(systemId)}/rollback` || method !== "POST") return;
    assert.equal(body.version, targetLabel);
    if (body.expectedCurrentVersionId !== undefined && body.expectedCurrentVersionId !== currentVersionId) {
      return { status: 409, payload: { error: "The current publication changed" } };
    }
    if (body.dryRun) {
      const payload = { dryRun: true, versionId: targetId, currentVersionId };
      if (publishDuringRollback) currentVersionId = newerId;
      return { payload };
    }
    currentVersionId = targetId;
    return { payload: { action: "rollback" } };
  });
  const args = ["rollback", targetLabel, "--expected-current-version-id", publicationId, "--yes"];
  publishDuringRollback = true;
  const raced = await f.run(...args);
  assert.equal(raced.code, 1, raced.stdout);
  assert.match(raced.stderr, /current publication changed/);
  assert.equal(currentVersionId, newerId);
  assert.deepEqual(f.requests.map(r => r.body.expectedCurrentVersionId), [publicationId, publicationId]);

  const stale = await f.run(...args);
  assert.equal(stale.code, 1);
  assert.equal(f.requests.length, 3);
  assert.equal(f.requests.at(-1).body.dryRun, true);
  publishDuringRollback = false;
  currentVersionId = publicationId;
  const applied = await f.run(...args);
  assert.equal(applied.code, 0, applied.stderr);
  assert.equal(currentVersionId, targetId);
});

test("site content CLI runs discovery, draft, preview and revision-checked publication outside a workspace", async t => {
  const principalId = randomUUID(), content = siteRoute + "/content";
  const collections = content + "/" + site.id + "/collections";
  const entries = collections + "/posts/entries";
  const entry = { id: "entry-1", _rev: "r1", draftRevisionId: null };
  const f = await fixture(t, ({ url, method, principal, body }) => {
    if (url === content && method === "GET" && !principal) {
      return { payload: { version: 1, available: true, sourceId, siteId: site.id, principalId } };
    }
    if (principal !== principalId) return { status: 403, payload: { error: "Identity changed" } };
    if (url === collections && method === "GET") return { payload: { collections: [{ slug: "posts" }] } };
    if (url === entries + "?cursor=next%2Fpage&limit=5" && method === "GET") return { payload: { entries: [entry], nextCursor: null } };
    if (url === entries && method === "POST" && body.data.title === "Example") return { status: 201, payload: { entry } };
    if (url === entries + "/entry-1" && method === "GET") return { payload: { entry } };
    if (url === entries + "/entry-1/preview" && method === "GET") return { payload: { html: "<p>Example</p>", entry } };
    if ((url === entries + "/entry-1" && method === "PATCH") || (url === entries + "/entry-1/publish" && method === "POST")) {
      if (body._rev !== entry._rev || body.draftRevisionId !== entry.draftRevisionId) return { status: 409, payload: { error: "Content changed" } };
      entry._rev += "a";
      entry.draftRevisionId = method === "PATCH" ? "draft-2" : null;
      return { payload: { entry } };
    }
  }, { workspace: false });
  // A wake has just a portal URL, a bearer placeholder and its source ID.
  f.env.TIMDS_PORTAL_URL = f.portal;
  f.env.TIMDS_ACCESS_TOKEN = "supplied-by-the-host";
  const run = (...args) => f.run("site", "content", ...args, "--source-id", sourceId);
  const json = async (...args) => {
    const answer = await run(...args);
    assert.equal(answer.code, 0, answer.stderr);
    return JSON.parse(answer.stdout);
  };
  const input = path.join(f.root, "entry.json");
  assert.equal((await json("list")).collections[0].slug, "posts");
  assert.equal((await json("list", "posts", "--limit", "5", "--cursor", "next/page")).entries[0].id, entry.id);
  await writeFile(input, JSON.stringify({ data: { title: "Example" } }));
  await json("draft", "posts", "--file", input);
  const read = (await json("read", "posts", entry.id)).entry;
  await writeFile(input, JSON.stringify({ _rev: read._rev, draftRevisionId: read.draftRevisionId, data: { title: "Edited" } }));
  const edited = (await json("draft", "posts", entry.id, "--file", input)).entry;
  assert.equal((await json("preview", "posts", entry.id)).entry._rev, edited._rev);
  assert.match((await run("publish", "posts", entry.id, "--file", input)).stderr, /409.*Content changed/);
  await writeFile(input, JSON.stringify({ _rev: edited._rev, draftRevisionId: edited.draftRevisionId }));
  assert.equal((await json("publish", "posts", entry.id, "--file", input)).entry.draftRevisionId, null);
  assert.ok(f.requests.every(r => r.authorization === "Bearer supplied-by-the-host"));
  assert.equal(f.requests.filter(r => r.url === content).length, 8);
});
