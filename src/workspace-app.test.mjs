import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { collectBundleFiles } from "./bundle.mjs";
import { initializeRepository, submitWorkspace } from "./core.mjs";
import { sessionChanges } from "./hosted.mjs";
import { loadOffshootSource } from "./offshoots.mjs";

test("a scaffolded app builds offline and keeps agent tools separate from private profile access", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "timds-app-")), app = path.join(root, "app");
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "timds.json"), JSON.stringify({ systemId: "example/core" }));
  const original = JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "example" } } });
  await writeFile(path.join(root, "package-lock.json"), original);
  const scaffold = () => execFileSync(process.execPath, [fileURLToPath(new URL("../bin/timds.mjs", import.meta.url)), "consumer", "scaffold", "app", "--workspace", "--root", root, "--skip-install"], { stdio: "pipe" });
  scaffold();
  assert.throws(scaffold);
  execFileSync("npm", ["ci", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: app, stdio: "pipe" });
  execFileSync("npm", ["run", "build", "--offline"], { cwd: app, stdio: "pipe" });
  assert.deepEqual(await readdir(path.join(app, "dist")), ["main.mjs"]);
  const bundled = await readFile(path.join(app, "dist/main.mjs"), "utf8");
  assert.deepEqual(bundled.match(/^\s*(?:import|export)\b[^;]*?\bfrom\s*["'](?!(?:cloudflare|node):)[^"']+["']/gm) ?? [], []);
  const { files } = await sessionChanges(root, { files: [], session: { baseRevision: "base" } });
  assert.equal(files.get("package-lock.json").toString(), original);
  assert.ok(files.has("app/timds.app.json") && files.has("app/package-lock.json") && files.has("app/src/session.mjs"));
  assert.ok(![...files.keys()].some(name => name.startsWith("app/dist/") || name.startsWith("app/node_modules/")));
  const bundle = await collectBundleFiles(root, { include: ["**"], exclude: [] });
  assert.ok(!bundle.files.some(file => file.path.startsWith("app/")));
  const manifest = JSON.parse(await readFile(path.join(app, "timds.app.json"), "utf8"));
  assert.equal(manifest.tests, true);
  const { default: worker } = await import(pathToFileURL(path.join(app, "dist", manifest.mainModule)));
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  for (const file of manifest.migrations) db.exec(await readFile(path.join(app, "migrations", file.name), "utf8"));
  db.exec(await readFile(path.join(app, "seed/example.sql"), "utf8"));
  const events = [];
  const env = {
    TIMDS_TICK_SECRET: "example", TIMDS: { emit: event => events.push(event) },
    DB: { prepare(sql) {
      const statement = db.prepare(sql);
      return { first: () => statement.get(), run: () => statement.run(), bind: (...args) => ({ first: () => statement.get(...args), run: () => statement.run(...args) }) };
    } },
  };
  const request = (route, init) => worker.fetch(new Request("https://app.example.com" + route, init), env);
  const api = await (await request("/api/openapi.json")).json();
  assert.equal(api.paths["/api/status"].get.operationId, "get_status");
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "set_status", arguments: { state: "closed" } } });
  const call = headers => request("/_timds/app/mcp", { method: "POST", body, headers });
  const caller = { authorization: "Bearer example", "X-TimDS-Principal-Id": "example" };
  assert.equal((await call({})).status, 403);
  assert.equal((await call({ ...caller, "X-TimDS-Grants": "read" })).status, 403);
  assert.equal((await (await request("/api/status")).json()).state, "open");
  assert.equal((await call({ ...caller, "X-TimDS-Grants": "read,write" })).status, 200);
  assert.equal((await (await request("/api/status")).json()).state, "closed");
  assert.deepEqual(api.paths["/api/me"].delete.security, [{ session: [] }]);
  for (const name of ["export_me", "erase_me"]) {
    const operation = manifest.operations.find(item => item.name === name);
    assert.equal(operation.access, "none");
    assert.equal(operation.personalData, true);
    const params = { name, arguments: {} };
    assert.equal((await request("/_timds/app/mcp", {
      method: "POST", headers: { ...caller, "X-TimDS-Grants": "read,write" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params }),
    })).status, 403);
  }
  const { createSession } = await import(pathToFileURL(path.join(app, "src", "session.mjs")));
  db.exec("INSERT INTO app_people VALUES ('a','One'), ('b','Two')");
  const cookie = await createSession(env, "a");
  assert.match(cookie, /; Path=\/api;/);
  const headers = { Cookie: cookie.split(";")[0], Origin: "https://app.example.com" };
  const other = { Cookie: (await createSession(env, "b")).split(";")[0] };
  assert.equal((await request("/api/me?id=a")).status, 403);
  assert.deepEqual(await (await request("/api/me?id=b", { headers })).json(), { id: "a", displayName: "One" });
  assert.equal((await request("/api/me", { method: "DELETE", headers: { ...headers, Origin: "https://other.example.com" } })).status, 403);
  const erased = await request("/api/me?id=b", { method: "DELETE", headers });
  assert.equal(erased.status, 200);
  assert.match(erased.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal((await request("/api/me", { headers })).status, 403);
  assert.equal(db.prepare("SELECT count(*) AS n FROM app_sessions WHERE person_id='a'").get().n, 0);
  assert.equal((await (await request("/api/me", { headers: other })).json()).id, "b");
  assert.deepEqual(events.map(event => event.type), ["status.changed"]);
  const stored = () => db.prepare("SELECT (SELECT state FROM app_status) AS state, (SELECT count(*) FROM app_people) AS people, (SELECT count(*) FROM app_sessions) AS sessions").get();
  const before = stored();
  const run = () => request("/_timds/app/test", { method: "POST", headers: { authorization: "Bearer example" } });
  assert.equal((await run()).status, 404);
  env.TIMDS_APP_STAGING = "1";
  assert.equal((await request("/_timds/app/test", { method: "POST" })).status, 403);
  const report = await (await run()).json();
  assert.deepEqual({ ...report, passed: report.passed > 0 }, { ok: true, passed: true, failed: 0, failures: [] });
  assert.deepEqual(stored(), before);
  assert.equal(events.length, 1);
});

test("a plain app folder keeps its authored files and excludes leftover local state", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "timds-app-local-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  await initializeRepository(root, { standalone: true, systemId: "example/core", name: "Example" });
  await mkdir(path.join(root, "app/.wrangler/state"), { recursive: true });
  const local = ["app/.dev.vars.local", "app/.wrangler/state/db.sqlite"];
  for (const name of [...local, "app/theme.css"]) await writeFile(path.join(root, name), "example");
  const bundle = await collectBundleFiles(root, { include: ["app/**"], exclude: [] });
  assert.deepEqual(bundle.files.map(file => file.path).filter(name => name.startsWith("app/")), ["app/theme.css"]);
  await assert.rejects(submitWorkspace(root, "Update theme", { dryRun: true }), /local app state/);
  await writeFile(path.join(root, "app/.gitignore"), ".dev.vars*\n.wrangler/\n");
  git("add", "-f", "--", ...local);
  await assert.rejects(submitWorkspace(root, "Update theme", { dryRun: true }), /local app state/);
  git("-c", "user.name=Example", "-c", "user.email=test@example.com", "commit", "-qm", "Track synthetic state");
  await assert.rejects(loadOffshootSource(root), /Unsafe offshoot source path/);
});
