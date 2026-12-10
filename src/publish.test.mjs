import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import YAML from "yaml";
import { initializeRepository, loadWorkspace, runCli, runWithOutputSink, upgradeRepository } from "./core.mjs";
import { publicationFixture } from "./publication.fixture.mjs";
import { publicationDigest, publicationSnapshot } from "./publication-snapshot.mjs";
import { PUBLICATION_STAMP, createPublicationStamp, publishArtifactRef, publishRelease, writePublicationStamp } from "./publish.mjs";
// Hosted commands here must not refresh installed skills in the real home folder.
process.env.TIMDS_SKILLS_REFRESH = "off";

async function fixture(t, embedded = false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-publish-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const sourceRoot = embedded ? path.join(root, "design-system") : root;
  const input = publicationFixture();
  input.media.assets[0].contentType = "application/octet-stream";
  input.media.assets[0].tags = [" logo "];
  const write = async (file, content) => { const absolute = path.join(sourceRoot, file); await fs.mkdir(path.dirname(absolute), { recursive: true }); await fs.writeFile(absolute, content); };
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe", encoding: "utf8" });
  git("init", "-q", "-b", "main"); git("config", "user.name", "TimDS Test"); git("config", "user.email", "test@example.com");
  await write(".gitignore", "dist/\n.timds/cache/\n");
  await write("timds.json", JSON.stringify(input.manifest)); await write("tokens.json", JSON.stringify(input.tokens)); await write("media.json", JSON.stringify(input.media));
  for (const file of input.sourceFiles) await write(file.path, file.content || "x".repeat(file.bytes));
  git("add", "--all"); git("commit", "-q", "-m", "Contract"); git("remote", "add", "origin", "git@github.com:example/design-system.git");
  for (const file of input.artifactFiles) await write(`dist/${file.path}`, file.content);
  const head = () => git("rev-parse", "HEAD").trim();
  return { root, sourceRoot, git, head, write, workspace: await loadWorkspace(root) };
}

// Runs the staging git commands for real and intercepts the push.
const staging = (onPush) => (command, args, cwd) => {
  if (args[0] === "push") return onPush(cwd, args);
  return execFileSync(command, args, { cwd, stdio: "pipe" });
};

// The production ls-remote call resolves a real local remote through Git's
// repository-local URL rewrite; no GitHub request or write is made.
async function localRemote(t, f, branch = "main") {
  const remote = await fs.mkdtemp(path.join(os.tmpdir(), "timds-publish-remote-"));
  t.after(() => fs.rm(remote, { recursive: true, force: true }));
  f.git("init", "--bare", "-q", "-b", branch, remote);
  f.git("push", "-q", remote, `HEAD:refs/heads/${branch}`);
  f.git("config", `url.${remote}.insteadOf`, "https://github.com/example/design-system.git");
  return remote;
}

const resultFor = (stamp, overrides = {}) => ({ status: "published", unchanged: false, automaticUpdates: true, systemId: stamp.systemId, version: stamp.version, publicRoot: "https://example-ds.timds.com/", versionedUrls: { root: "https://example-ds.timds.com/v/1.2.3/", llmsTxt: "https://example-ds.timds.com/v/1.2.3/llms.txt", bundleJson: "https://example-ds.timds.com/v/1.2.3/bundle.json", artifact: "https://example-ds.timds.com/v/1.2.3/.timds-artifact.json" }, ...overrides });
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

test("publication schema matches independent canonical digest vectors", () => {
  assert.equal(publicationDigest(publicationFixture(1)), "92c0dd70ca9c431fdba0b93681dff2ea8234f9a0f73a809576c12b3e83113d36");
  assert.equal(publicationDigest(publicationFixture(2)), "c882edfa69832377a19ce13541cde1594318846d205760a73fb2e59ce647d4a8");
  const input = publicationFixture();
  const original = publicationDigest(input);
  input.manifest.workspace = { build: ["other tool"] };
  assert.equal(publicationDigest(input), original, "private build configuration is outside the snapshot");
  input.artifactFiles.reverse(); input.sourceFiles.reverse();
  assert.notEqual(publicationDigest(input), original, "schema-1 asset order is retained");
  assert.equal(publicationSnapshot(input).media.assets[0].rights.status, "");
});

for (const embedded of [false, true]) test(`stamps local ${embedded ? "embedded" : "standalone"} bytes with the checkout commit`, async (t) => {
  const f = await fixture(t, embedded);
  const stamp = await createPublicationStamp(f.workspace);
  assert.equal(stamp.contentDigest, publicationDigest(publicationFixture()));
  assert.equal(stamp.sourceCommit, f.git("rev-parse", "HEAD").trim());
  await f.write("dist/viewer/styles.css", "changed bytes");
  assert.notEqual((await createPublicationStamp(f.workspace)).contentDigest, stamp.contentDigest);
  await f.write("docs/new.md", "# Uncommitted\n");
  await assert.rejects(createPublicationStamp(f.workspace), /Commit the source contract/);
});

test("artifact push stamps the ref and saves the local stamp only after push succeeds", async (t) => {
  const f = await fixture(t); let stagedStamp; let staged;
  await localRemote(t, f);
  const options = { repository: "example/design-system" };
  await assert.rejects(publishArtifactRef(f.workspace, { ...options, run: staging(() => { throw new Error("push denied"); }) }), /push denied/);
  await assert.rejects(fs.access(path.join(f.sourceRoot, PUBLICATION_STAMP)), /ENOENT/);
  // Ignored build output is part of the stamped artifact and must be pushed.
  await f.write("dist/.gitignore", "*.map\n");
  await f.write("dist/viewer/app.js.map", "{}");
  const calls = [];
  const stamp = await publishArtifactRef(f.workspace, { ...options, run(command, args, cwd) {
    calls.push(args);
    return staging((stage) => {
      stagedStamp = JSON.parse(execFileSync(process.execPath, ["-e", "process.stdout.write(require('fs').readFileSync('.timds-artifact.json'))"], { cwd: stage, encoding: "utf8" }));
      staged = execFileSync("git", ["ls-files"], { cwd: stage, encoding: "utf8" }).trim().split("\n").sort();
    })(command, args, cwd);
  } });
  assert.deepEqual(stagedStamp, stamp);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.sourceRoot, PUBLICATION_STAMP), "utf8")), stamp);
  assert.deepEqual(staged, [".gitignore", ".timds-artifact.json", "bundle.json", "viewer/app.js.map", "viewer/index.html", "viewer/styles.css"]);
  assert.deepEqual(calls.at(-1), ["push", "-q", "--force", "origin", "HEAD:refs/heads/timds-published"]);
  assert.ok(calls.every((args) => !["init", "commit", "push"].includes(args[0]) || args.includes("-q")), "stdout stays parseable for --json");
});

for (const [branch, embedded] of [["main", false], ["master", true], ["release/source", false]]) test(`artifact push refuses to replace the remote default branch ${branch}`, async (t) => {
  const f = await fixture(t, embedded);
  if (branch !== "main") f.git("branch", "-m", branch);
  const manifest = JSON.parse(await fs.readFile(f.workspace.manifestPath, "utf8"));
  manifest.artifact.publishRef = branch;
  await f.write("timds.json", JSON.stringify(manifest));
  f.git("add", "--all"); f.git("commit", "-q", "-m", "Artifact ref equals source branch");
  const remote = await localRemote(t, f, branch);
  const sourceHead = f.head();
  const calls = [];
  await assert.rejects(publishArtifactRef(await loadWorkspace(f.root), {
    repository: "example/design-system", run: (command, args) => calls.push(args),
  }), /artifact\.publishRef .* is the remote default branch/);
  assert.deepEqual(calls, [], "refuse before staging or pushing an orphan artifact commit");
  assert.equal(f.git("--git-dir", remote, "rev-parse", `refs/heads/${branch}`).trim(), sourceHead);
  assert.equal(f.git("--git-dir", remote, "show", `${branch}:${embedded ? "design-system/" : ""}timds.json`).trim(), JSON.stringify(manifest));
  await assert.rejects(fs.access(path.join(f.sourceRoot, PUBLICATION_STAMP)), /ENOENT/);
});

test("artifact push refuses a remote HEAD without a resolvable default branch", async (t) => {
  const f = await fixture(t);
  const remote = await localRemote(t, f);
  f.git("--git-dir", remote, "update-ref", "--no-deref", "HEAD", f.head());
  const calls = [];
  await assert.rejects(publishArtifactRef(f.workspace, {
    repository: "example/design-system", run: (command, args) => calls.push(args),
  }), /Cannot resolve the remote default branch/);
  assert.deepEqual(calls, []);
  await assert.rejects(fs.access(path.join(f.sourceRoot, PUBLICATION_STAMP)), /ENOENT/);
});

test("artifact push refuses a checkout that is not the remote default-branch head", async (t) => {
  const f = await fixture(t); const calls = [];
  for (const head of ["0".repeat(40), null]) {
    await assert.rejects(publishArtifactRef(f.workspace, { repository: "example/design-system", remoteHead: () => ({ ref: "refs/heads/main", sha: head }), run: (command, args) => calls.push(args) }), /not the default-branch head of https:\/\/github\.com\/example\/design-system\.git/);
  }
  assert.deepEqual(calls, []);
  await assert.rejects(fs.access(path.join(f.sourceRoot, PUBLICATION_STAMP)), /ENOENT/);
});

test("stamps committed blob bytes and sizes, not checkout-filtered files", async (t) => {
  const f = await fixture(t);
  const expected = publicationDigest(publicationFixture());
  await f.write(".gitattributes", "docs/** text eol=crlf\n");
  f.git("add", "--all"); f.git("commit", "-q", "-m", "Attributes");
  await fs.rm(path.join(f.sourceRoot, "docs"), { recursive: true });
  f.git("checkout", "--", "docs");
  assert.match(await fs.readFile(path.join(f.sourceRoot, "docs/getting-started.md"), "utf8"), /\r\n/, "the checkout is CRLF");
  assert.equal(f.git("status", "--porcelain"), "");
  assert.equal((await createPublicationStamp(f.workspace)).contentDigest, expected);
});

test("ON and unchanged success verify the public stamp without sending the operator token", async (t) => {
  const f = await fixture(t); const stamp = await writePublicationStamp(f.workspace);
  for (const unchanged of [false, true]) {
    const requests = [];
    const result = await publishRelease(f.workspace, { token: "timds_test", portalUrl: "https://portal.example.com", fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return json(requests.length === 1 ? resultFor(stamp, { unchanged }) : stamp);
    } });
    assert.equal(result.unchanged, unchanged);
    assert.equal(requests[0].url, "https://portal.example.com/api/timds/publish");
    assert.deepEqual(JSON.parse(requests[0].options.body), { systemId: stamp.systemId, version: stamp.version, sourceCommit: stamp.sourceCommit, contentDigest: stamp.contentDigest });
    assert.equal(requests[1].url, "https://example-ds.timds.com/.timds-artifact.json");
    assert.equal(requests[1].options.headers.Authorization, undefined);
  }
});

test("OFF reports the exact waiting candidate and never reads the unchanged public root", async (t) => {
  const f = await fixture(t); const stamp = await writePublicationStamp(f.workspace); let requests = 0;
  const expected = resultFor(stamp, { status: "awaiting-operator", automaticUpdates: false, operatorUrl: "https://timds.com/c/client", candidate: { versionId: "version", version: stamp.version, sourceCommit: stamp.sourceCommit, contentDigest: stamp.contentDigest } });
  assert.deepEqual(await publishRelease(f.workspace, { token: "timds_test", fetchImpl: async () => { requests++; return json(expected); } }), expected);
  assert.equal(requests, 1);
});

test("rejects missing, old and changed local stamps before any request", async (t) => {
  const f = await fixture(t); const options = { token: "timds_test", fetchImpl: () => { throw new Error("must not request"); } };
  await assert.rejects(publishRelease(f.workspace, options), /No local/);
  const stamp = await writePublicationStamp(f.workspace);
  for (const field of ["version", "sourceCommit", "contentDigest", "systemId"]) {
    await writePublicationStamp(f.workspace, { ...stamp, [field]: "old" });
    await assert.rejects(publishRelease(f.workspace, options), /differs from the local/);
  }
  await writePublicationStamp(f.workspace, stamp);
  await f.write("dist/bundle.json", "different");
  await assert.rejects(publishRelease(f.workspace, options), /differs from the local/);
});

test("publication rejection and stale public bytes fail the command", async (t) => {
  const f = await fixture(t); const stamp = await writePublicationStamp(f.workspace);
  await assert.rejects(publishRelease(f.workspace, { token: "timds_test", fetchImpl: async () => json({ error: "candidate does not match" }, 409) }), /409: candidate does not match/);
  for (const status of [401, 403, 500]) await assert.rejects(publishRelease(f.workspace, { token: "timds_test", fetchImpl: async () => json({ error: "rejected" }, status) }), new RegExp(String(status)));
  for (const field of ["root", "llmsTxt", "bundleJson", "artifact"]) {
    const { [field]: omitted, ...versionedUrls } = resultFor(stamp).versionedUrls;
    await assert.rejects(publishRelease(f.workspace, { token: "timds_test", fetchImpl: async () => json(resultFor(stamp, { versionedUrls })) }), /Invalid TimDS publication response/);
  }
  await assert.rejects(publishRelease(f.workspace, { token: "timds_test", fetchImpl: async () => json(resultFor(stamp, { publicRoot: "http://example-ds.timds.com/" })) }), /Invalid public root URL/);
  await assert.rejects(publishRelease(f.workspace, { token: "timds_test", fetchImpl: async (url) => json(url.endsWith("/publish") ? resultFor(stamp) : { ...stamp, contentDigest: "f".repeat(64) }) }), /public root does not serve/);
});

test("rejects artifact symlinks and reserved root metadata", async (t) => {
  const f = await fixture(t);
  await fs.symlink("index.html", path.join(f.sourceRoot, "dist/viewer/link.html"));
  await assert.rejects(createPublicationStamp(f.workspace), /symbolic links/);
  await fs.unlink(path.join(f.sourceRoot, "dist/viewer/link.html"));
  await f.write("dist/.timds-artifact.json", "{}");
  await assert.rejects(createPublicationStamp(f.workspace), /reserved/);
});

test("CLI skip flags call the endpoint and print actionable OFF and verified ON results", async (t) => {
  const f = await fixture(t); const stamp = await writePublicationStamp(f.workspace);
  for (const status of ["published", "awaiting-operator"]) {
    const result = resultFor(stamp, status === "published" ? {} : { status, automaticUpdates: false, operatorUrl: "https://timds.com/c/client", candidate: { versionId: "version", version: stamp.version, sourceCommit: stamp.sourceCommit, contentDigest: stamp.contentDigest } });
    t.mock.method(globalThis, "fetch", async (url) => json(url.endsWith("/publish") ? result : stamp));
    const lines = [];
    await runWithOutputSink((line) => lines.push(line), () => runCli(["publish", "--root", f.root, "--skip-build", "--skip-push", "--token", "timds_test"]));
    assert.match(lines.join("\n"), status === "published" ? /Verified public stamp: https:\/\/example-ds\.timds\.com\/\.timds-artifact\.json/ : /awaiting operator publication.*\nOpen https:\/\/timds.com\/c\/client/);
    t.mock.restoreAll();
  }
});

test("managed workflow finishes extraction and ref push before promotion", async () => {
  const source = await fs.readFile(new URL("../templates/timds-standalone.yml", import.meta.url), "utf8");
  const workflow = YAML.parse(source);
  const steps = workflow.jobs.publish.steps;
  const upload = steps.findIndex((step) => step.run?.includes("extract --skip-build --publish"));
  const push = steps.findIndex((step) => step.run?.includes("timds-publish-artifact"));
  const publish = steps.findIndex((step) => step.run?.includes("publish --skip-build --skip-push"));
  assert.ok(upload < push && push < publish);
  assert.equal(publish, steps.length - 1);
  assert.match(steps[upload].run, /exit 1/);
  assert.equal(steps[publish].env.TIMDS_ACCESS_TOKEN, "${{ secrets.TIMDS_ACCESS_TOKEN }}");
  // A missing operator token stops the release before the version commit lands.
  const prepare = workflow.jobs["prepare-release"].steps;
  assert.equal(prepare[0].env.TIMDS_ACCESS_TOKEN, "${{ secrets.TIMDS_ACCESS_TOKEN }}");
  assert.match(prepare[0].run, /exit 1/);
  assert.ok(prepare.findIndex((step) => step.id === "commit") > 0);
});

// Each released stock workflow, whether its hash was recorded in
// installation.json or predates that record, advances to publication.
for (const [fixtureName, recorded] of [["timds-standalone-before-publish.yml", true], ["timds-standalone-before-publish.yml", false], ["timds-standalone-locked-dependencies.yml", false]]) test(`adopted stock automation ${fixtureName} (${recorded ? "recorded" : "legacy"}) advances to publication and remains repeatable`, async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-workflow-upgrade-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main"); git("config", "user.name", "TimDS Test"); git("config", "user.email", "test@example.com");
  await initializeRepository(root, { standalone: true });
  const previous = await fs.readFile(new URL(`fixtures/${fixtureName}`, import.meta.url), "utf8");
  const workflow = ".github/workflows/timds-design-system.yml";
  await fs.writeFile(path.join(root, workflow), previous);
  const recordPath = path.join(root, ".timds/installation.json");
  const record = JSON.parse(await fs.readFile(recordPath, "utf8"));
  if (recorded) record.managedFiles[workflow] = createHash("sha256").update(previous).digest("hex");
  else delete record.managedFiles[workflow];
  await fs.writeFile(recordPath, JSON.stringify(record));
  git("add", "--all"); git("commit", "-q", "-m", "Previous stock automation");
  const upgraded = await upgradeRepository(root);
  assert.ok(upgraded.releaseAutomationChanges.includes(workflow));
  assert.match(await fs.readFile(path.join(root, workflow), "utf8"), /publish --skip-build --skip-push/);
  git("add", "--all"); git("commit", "-q", "-m", "Publication automation");
  assert.deepEqual((await upgradeRepository(root)).releaseAutomationChanges, []);
});

test("upgrade reports the operator token the refreshed release workflow now requires", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-workflow-upgrade-cli-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q", "-b", "main"); git("config", "user.name", "TimDS Test"); git("config", "user.email", "test@example.com");
  await initializeRepository(root, { standalone: true });
  const workflow = ".github/workflows/timds-design-system.yml";
  await fs.writeFile(path.join(root, workflow), await fs.readFile(new URL("fixtures/timds-standalone-before-publish.yml", import.meta.url), "utf8"));
  git("add", "--all"); git("commit", "-q", "-m", "Previous stock automation");
  const lines = [];
  await runWithOutputSink((line) => lines.push(line), () => runCli(["upgrade", "--root", root]));
  assert.match(lines.join("\n"), /Managed automation: 1 files updated\nThe release workflow now requires the TIMDS_ACCESS_TOKEN repository secret/);
});

test("trusted in-process publication receives exact artifact bytes and never resolves CLI credentials", async (t) => {
  const f = await fixture(t); const stamp = await writePublicationStamp(f.workspace);
  const credentialFile = path.join(f.root, "invalid-credentials.json");
  await fs.writeFile(credentialFile, "invalid credentials JSON must not be read");
  const reads = [];
  const result = await publishRelease(f.workspace, {
    portalUrl: "not a portal URL", credentialsPath: credentialFile,
    publisher: async ({ stamp: received, files }) => {
      assert.deepEqual(received, stamp);
      for (const expected of publicationFixture().artifactFiles) assert.deepEqual(files.find(file => file.path === expected.path).content, expected.content);
      return resultFor(received);
    },
    fetchImpl: async (url, options) => { reads.push({ url, options }); return json(stamp); },
  });
  assert.equal(result.status, "published");
  assert.equal(reads.length, 1);
  assert.equal(reads[0].url, "https://example-ds.timds.com/.timds-artifact.json");
  assert.equal(reads[0].options.headers.Authorization, undefined);
  assert.equal((await createPublicationStamp(f.workspace)).contentDigest, stamp.contentDigest);
});

test("in-process publication keeps stamp, response, and public-byte validation", async (t) => {
  const f = await fixture(t); const stamp = await writePublicationStamp(f.workspace);
  let called = false;
  const publisher = async () => { called = true; return resultFor(stamp); };
  await f.write("dist/bundle.json", "different bytes");
  await assert.rejects(publishRelease(f.workspace, { publisher }), /differs from the local/);
  assert.equal(called, false);
  await f.write("dist/bundle.json", publicationFixture().artifactFiles.find(file => file.path === "bundle.json").content);
  await assert.rejects(publishRelease(f.workspace, { publisher: async () => ({ ...resultFor(stamp), version: "wrong" }) }), /Invalid TimDS publication response/);
  await assert.rejects(publishRelease(f.workspace, { publisher, fetchImpl: async () => json({ ...stamp, contentDigest: "wrong" }) }), /public root does not serve/);
});

for (const embedded of [false, true]) test(`file-tree provenance equals Git provenance for ${embedded ? 'embedded' : 'standalone'} source`, async t => {
  const { createPublicationStampFromFiles } = await import('./publish.mjs');
  const f = await fixture(t, embedded);
  const prefix = embedded ? 'design-system/' : '';
  const sourceFiles = f.git('ls-tree', '-r', '-z', 'HEAD').split('\0').filter(Boolean).map(record => {
    const [header, name] = record.split('\t'), [mode, , oid] = header.split(' ');
    return { path: name.slice(prefix.length), mode, encoding: 'base64', content: execFileSync('git', ['cat-file', 'blob', oid], { cwd: f.root }).toString('base64') };
  });
  sourceFiles.reverse(); // The helper must restore Git tree order itself.
  const artifactFiles = publicationFixture().artifactFiles;
  const stamp = createPublicationStampFromFiles({ sourceCommit: f.head(), sourceFiles, artifactFiles });
  assert.deepEqual(stamp, await createPublicationStamp(f.workspace));
  assert.throws(() => createPublicationStampFromFiles({ sourceCommit: f.head(), sourceFiles, artifactFiles, version: 'different' }), /identity differs/);
  assert.throws(() => createPublicationStampFromFiles({ sourceCommit: 'not-a-commit', sourceFiles, artifactFiles }), /committed source revision/);
});

test('file-tree publication verifies bytes before the publisher and public stamp after it without a workspace', async () => {
  const { createPublicationStampFromFiles, publishReleaseFromFiles } = await import('./publish.mjs');
  const input = publicationFixture();
  const sourceFiles = [
    ...['manifest', 'tokens', 'media'].map(key => ({ path: key === 'manifest' ? 'timds.json' : `${key}.json`, content: Buffer.from(JSON.stringify(input[key])) })),
    ...input.sourceFiles.map(file => ({ path: file.path, content: Buffer.from(file.content || 'x'.repeat(file.bytes)) })),
  ];
  const stamp = createPublicationStampFromFiles({ sourceCommit: 'a'.repeat(40), sourceFiles, artifactFiles: input.artifactFiles });
  let calls = 0;
  const result = await publishReleaseFromFiles({ stamp, sourceFiles, artifactFiles: input.artifactFiles.map(file => ({ path: file.path, encoding: 'base64', content: file.content.toString('base64') })),
    publisher: async ({ stamp: received, files }) => { calls++; assert.deepEqual(received, stamp); assert.deepEqual(files, input.artifactFiles); return resultFor(stamp); },
    fetchImpl: async (url, options) => { assert.equal(url, 'https://example-ds.timds.com/.timds-artifact.json'); assert.equal(options.headers.Authorization, undefined); return json(stamp); },
  });
  assert.equal(calls, 1); assert.equal(result.status, 'published');
  assert.throws(() => createPublicationStampFromFiles({ sourceCommit: stamp.sourceCommit, sourceFiles, artifactFiles: input.artifactFiles.map(file => ({ ...file, mode: '120000' })) }), /regular files/);
  await assert.rejects(publishReleaseFromFiles({ stamp, sourceFiles, artifactFiles: [...input.artifactFiles, { path: 'injected.txt', content: Buffer.from('changed') }], publisher: async () => { calls++; } }), /differs from the supplied/);
  assert.equal(calls, 1);
});

test('publication ancestry comes from the committed parent record and agrees across file-tree and Git adapters', async t => {
  const { createPublicationStampFromFiles, publishReleaseFromFiles } = await import('./publish.mjs');
  const f = await fixture(t);
  const original = await createPublicationStamp(f.workspace);
  const lineage = { systemId: 'example/parent', sourceId: '00000000-0000-4000-8000-000000000101', version: '1.0.0', commit: 'a'.repeat(40), mode: 'full' };
  const parent = { schemaVersion: 1, ...lineage, baseline: { site: { views: [{ id: 'brand', label: 'Brand', pages: [{ slug: '', title: 'Brand' }] }] }, formats: null } };
  await f.write('.timds/parent.json', JSON.stringify(parent));
  await assert.rejects(createPublicationStamp(f.workspace), /Commit the source contract/);
  f.git('add', '.timds/parent.json'); f.git('commit', '-qm', 'Record parent');
  const stamp = await createPublicationStamp(f.workspace);
  assert.deepEqual(stamp.lineage, lineage);
  assert.equal(stamp.contentDigest, original.contentDigest, 'ancestry is provenance outside the existing snapshot digest');
  const sourceFiles = f.git('ls-tree', '-r', '-z', 'HEAD').split('\0').filter(Boolean).map(record => {
    const [header, name] = record.split('\t'), [mode, , oid] = header.split(' ');
    return { path: name, mode, content: execFileSync('git', ['cat-file', 'blob', oid], { cwd: f.root }) };
  });
  assert.deepEqual(createPublicationStampFromFiles({ sourceCommit: f.head(), sourceFiles, artifactFiles: publicationFixture().artifactFiles }), stamp);
  const result = await publishReleaseFromFiles({ stamp, sourceFiles, artifactFiles: publicationFixture().artifactFiles,
    publisher: async ({stamp: received}) => { assert.deepEqual(received.lineage, lineage); return resultFor(received); },
    fetchImpl: async () => json(stamp),
  });
  assert.equal(result.status, 'published');
  await assert.rejects(publishReleaseFromFiles({ stamp, sourceFiles, artifactFiles: publicationFixture().artifactFiles,
    publisher: async ({stamp: received}) => resultFor(received),
    fetchImpl: async () => json({ ...stamp, lineage: { ...lineage, version: '2.0.0' } }),
  }), /public root does not serve/);
  let published = false;
  await assert.rejects(publishReleaseFromFiles({ stamp: { ...stamp, lineage: { ...lineage, commit: 'b'.repeat(40) } }, sourceFiles, artifactFiles: publicationFixture().artifactFiles, publisher: async () => { published = true; } }), /differs from the supplied/);
  assert.equal(published, false);
  await f.write('.timds/parent.json', JSON.stringify({ ...parent, version: '2.0.0' }));
  await assert.rejects(createPublicationStamp(f.workspace), /Commit the source contract/);
});

for (const embedded of [false, true]) test(`publication recognizes portable lineage aliases in ${embedded ? 'embedded' : 'standalone'} source`, async t => {
  const { createPublicationStampFromFiles } = await import('./publish.mjs');
  const f = await fixture(t, embedded);
  const lineage = { systemId: 'example/parent', sourceId: '00000000-0000-4000-8000-000000000101', version: '1.0.0', commit: 'a'.repeat(40), mode: 'full' };
  const parent = { schemaVersion: 1, ...lineage, baseline: { site: { views: [] }, formats: null } };
  const alias = '.TIMDS/PARENT.JSON';
  await f.write(alias, JSON.stringify(parent));
  await assert.rejects(createPublicationStamp(f.workspace), /Commit the source contract/);
  f.git('add', '--all'); f.git('commit', '-qm', 'Record portable parent alias');
  assert.deepEqual((await createPublicationStamp(f.workspace)).lineage, lineage);
  await f.write(alias, JSON.stringify({ ...parent, version: '2.0.0' }));
  await assert.rejects(createPublicationStamp(f.workspace), /Commit the source contract/);

  const input = publicationFixture();
  const sourceFiles = [
    { path: 'timds.json', content: JSON.stringify(input.manifest) },
    { path: 'tokens.json', content: JSON.stringify(input.tokens) },
    { path: alias, content: JSON.stringify(parent) },
  ];
  const options = { sourceCommit: f.head(), sourceFiles, artifactFiles: input.artifactFiles };
  assert.deepEqual(createPublicationStampFromFiles(options).lineage, lineage);
  assert.throws(() => createPublicationStampFromFiles({ ...options, sourceFiles: [...sourceFiles, { path: '.timds/parent.json', content: JSON.stringify(parent) }] }), /Duplicate publication lineage paths/);
});
