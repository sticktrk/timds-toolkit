import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));

test("sever leaves a hosted source and an embedded session's parent records in place", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "timds-sever-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const hosted of [true, false]) {
    const cwd = path.join(directory, hosted ? "source" : "session");
    const system = hosted ? cwd : path.join(cwd, "design-system");
    const args = hosted ? ["--standalone", "--provider", "hosted", "--portal-url", "https://host.example.test"] : [];
    execFileSync(process.execPath, [cli, "init", "--root", cwd, ...args], { stdio: "pipe" });
    if (!hosted) {
      await fs.mkdir(path.join(cwd, ".timds"), { recursive: true });
      await fs.writeFile(path.join(cwd, ".timds/session.json"), "{}");
    }
    const parent = path.join(system, ".timds/parent.json");
    const record = JSON.stringify({
      schemaVersion: 1, systemId: "example/parent", sourceId: "11111111-1111-4111-8111-111111111111",
      version: "1", commit: "1".repeat(40), mode: "structure",
      baseline: { site: JSON.parse(await fs.readFile(path.join(system, "src/site.json"), "utf8")), formats: null },
    });
    await fs.writeFile(parent, record);
    const result = spawnSync(process.execPath, [cli, "sever", "--yes"], { cwd, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /host administrator.*POST .*\{source\}\/sever.*next publication/);
    assert.equal(await fs.readFile(parent, "utf8"), record);
  }
});
