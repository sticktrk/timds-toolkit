import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// A hosted command brings older installed skills up to the running release.
const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const systemId = "timds-example/core";
const sha256 = (content) => createHash("sha256").update(content).digest("hex");

test("a hosted agent command refreshes stale installed skills, keeps edits, and stays inside the folder", async (t) => {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), "timds-skills-refresh-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const home = path.join(directory, "home");
  const work = path.join(directory, "work");
  await mkdir(home, { recursive: true });
  await mkdir(work, { recursive: true });

  const server = createServer((request, response) => {
    response.writeHead(request.url.endsWith("/agents") ? 200 : 404, { "Content-Type": "application/json" });
    response.end(JSON.stringify(request.url.endsWith("/agents") ? { apiVersion: 1, sourceId: randomUUID(), agents: [] } : { error: "Route not found" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const portal = `http://127.0.0.1:${server.address().port}`;

  const run = async (args, env = {}) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: work, signal: AbortSignal.timeout(20_000),
      env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), TIMDS_ACCESS_TOKEN: "synthetic-cli-token", TIMDS_SKILLS_REFRESH: "", ...env },
    });
    const stdout = [], stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    const [code] = await once(child, "close");
    return { code, stdout: Buffer.concat(stdout).toString("utf8"), stderr: Buffer.concat(stderr).toString("utf8") };
  };
  const agentList = ["agent", "list", "--system-id", systemId, "--portal-url", portal];

  assert.equal((await run(["skills", "install", "--portal-url", portal, "--system-id", systemId])).code, 0);
  const recordPath = path.join(work, ".timds", "skills.json");
  const installed = await readFile(recordPath, "utf8");
  const hosted = ".agents/skills/timds-core/SKILL.md";
  const edited = Object.keys(JSON.parse(installed).managedFiles).find((relative) => relative !== hosted && relative.endsWith("SKILL.md"));
  const shipped = await readFile(path.join(work, hosted), "utf8");

  // What an older release left: its own record version and bytes, plus one hand edit.
  const ageInstall = async () => {
    const record = JSON.parse(installed);
    record.version = "0.1.1";
    record.managedFiles[hosted] = sha256("Old hosted skill bytes.\n");
    await writeFile(path.join(work, hosted), "Old hosted skill bytes.\n");
    await writeFile(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  };
  await writeFile(path.join(work, edited), "A person's own edit.\n");
  const refreshed = `Refreshed TimDS skills under ${work} from 0.1.1 to ${version} (your edits are kept).`;

  const suggested = `TimDS skills under ${work} are from 0.1.1; this is ${version}. Run timds skills install there to refresh them (your edits are kept).`;
  const lines = (text, line) => text.split("\n").filter((entry) => entry === line).length;

  // Plain output: the command's lines on stdout, one refresh line on stderr.
  await ageInstall();
  const plain = await run(agentList);
  assert.equal(plain.code, 0, plain.stderr);
  assert.match(plain.stdout, /This design system has no agents\./);
  assert.doesNotMatch(plain.stdout, /TimDS skills/);
  assert.equal(lines(plain.stderr, refreshed), 1, plain.stderr);
  assert.equal(await readFile(path.join(work, hosted), "utf8"), shipped);
  assert.equal(await readFile(path.join(work, edited), "utf8"), "A person's own edit.\n");
  assert.equal(JSON.parse(await readFile(recordPath, "utf8")).version, version);

  // Current skills: nothing more to say.
  const current = await run(agentList);
  assert.equal(current.code, 0, current.stderr);
  assert.doesNotMatch(current.stdout + current.stderr, /TimDS skills/);

  // --json: stdout stays the host's JSON; the line goes to stderr.
  await ageInstall();
  const json = await run([...agentList, "--json"]);
  assert.equal(json.code, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).agents, []);
  assert.equal(lines(json.stderr, refreshed), 1, json.stderr);
  assert.equal(await readFile(path.join(work, hosted), "utf8"), shipped);

  // A command that prints JSON without --json keeps stdout parseable too.
  await ageInstall();
  const fleet = await run(["agent", "fleet", "--portal-url", portal]);
  assert.equal(fleet.code, 0, fleet.stderr);
  assert.deepEqual(JSON.parse(fleet.stdout).agents, []);
  assert.equal(lines(fleet.stderr, refreshed), 1, fleet.stderr);

  // Opted out: nothing is written and the rerun is only suggested.
  await ageInstall();
  const before = await readFile(recordPath, "utf8");
  const off = await run(agentList, { TIMDS_SKILLS_REFRESH: "Off" });
  assert.equal(off.code, 0, off.stderr);
  assert.equal(lines(off.stderr, suggested), 1, off.stderr);
  assert.equal(await readFile(recordPath, "utf8"), before);
  assert.equal(await readFile(path.join(work, hosted), "utf8"), "Old hosted skill bytes.\n");

  // Help is not a hosted command.
  const help = await run(["agent", "--help"]);
  assert.equal(help.code, 0, help.stderr);
  assert.doesNotMatch(help.stdout + help.stderr, /TimDS skills/);
  assert.equal(await readFile(recordPath, "utf8"), before);

  // A recorded system name that would break out of the skill's quoted command: no refresh.
  const unsafe = JSON.parse(before);
  unsafe.systems[0].systemName = 'Example "core"\nrm -rf';
  await writeFile(recordPath, `${JSON.stringify(unsafe, null, 2)}\n`);
  const named = await run(agentList);
  assert.equal(named.code, 0, named.stderr);
  assert.equal(lines(named.stderr, suggested), 1, named.stderr);
  assert.equal(JSON.parse(await readFile(recordPath, "utf8")).version, "0.1.1");
  assert.equal(await readFile(path.join(work, hosted), "utf8"), "Old hosted skill bytes.\n");

  // A skill directory that links out of the folder: nothing is written there or here.
  await ageInstall();
  const outside = path.join(directory, "outside");
  await mkdir(outside);
  await rm(path.join(work, ".cursor", "skills"), { recursive: true, force: true });
  await symlink(outside, path.join(work, ".cursor", "skills"));
  const linkedBefore = await readFile(recordPath, "utf8");
  const linked = await run(agentList);
  assert.equal(linked.code, 0, linked.stderr);
  assert.match(linked.stdout, /This design system has no agents\./);
  assert.equal(lines(linked.stderr, suggested), 1, linked.stderr);
  assert.deepEqual(await readdir(outside), []);
  assert.equal(await readFile(recordPath, "utf8"), linkedBefore);
  assert.equal(await readFile(path.join(work, hosted), "utf8"), "Old hosted skill bytes.\n");
});
