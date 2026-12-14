import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

test("a scaffolded workspace app builds offline and keeps writes behind the private tool route", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "timds-app-")), app = path.join(root, "app");
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, "timds.json"), JSON.stringify({ systemId: "example/core" }));
  const scaffold = () => execFileSync(process.execPath, [fileURLToPath(new URL("../bin/timds.mjs", import.meta.url)), "consumer", "scaffold", "app", "--workspace", "--root", root, "--skip-install"], { stdio: "pipe" });
  scaffold();
  assert.throws(scaffold);
  execFileSync("npm", ["run", "build", "--offline"], { cwd: app, stdio: "pipe" });
  const manifest = JSON.parse(await readFile(path.join(app, "timds.app.json"), "utf8"));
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
      return { first: () => statement.get(), bind: (...args) => ({ run: () => statement.run(...args) }) };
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
  assert.deepEqual(events.map(event => event.type), ["status.changed"]);
});
