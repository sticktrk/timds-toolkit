import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
const toolkit = JSON.parse(await fs.readFile(new URL("../package.json", import.meta.url), "utf8"));

test("upgrade --version checks the original Git tree before regenerating media.json", async t => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "timds-selection-"));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  const write = (file, value) => fs.writeFile(path.join(cwd, file), JSON.stringify(value, null, 2) + "\n");
  const read = async file => JSON.parse(await fs.readFile(path.join(cwd, file), "utf8"));
  const run = (status, ...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, encoding: "utf8",
      env: { ...process.env, npm_config_offline: "true", npm_config_cache: path.join(cwd, ".git/npm-cache") },
    });
    assert.equal(result.status, status, result.stderr);
    return result.stdout;
  };

  git("init", "-q", "-b", "main");
  run(0, "init", "--standalone", "--system-id", "example/system");
  const { devDependencies } = await read("package.json");
  await write("package-lock.json", { lockfileVersion: 3, packages: {
    "": { devDependencies }, [`node_modules/${toolkit.name}`]: { version: toolkit.version },
  } });
  const assets = ["one", "two"].map((key, i) => ({
    key, id: `asset_${key}`, kind: "image", title: key, filename: `${key}.png`, contentType: "image/png",
    publicUrl: `https://assets.example.test/${key}.png`, bytes: 3, sha256: String(i).repeat(64),
  }));
  await write("media/assets.json", Object.fromEntries(assets.map(asset => [asset.key, asset])));
  await write("media.json", { schemaVersion: 2, assets: [...assets].reverse() });
  git("add", "--all");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "Reorder the generated view");

  // An empty offline cache stops selection at npm view, after the Git check and before installation.
  const select = () => JSON.parse(run(1, "upgrade", "--version", toolkit.version, "--json")).error;
  assert.match(select().message, /npm view/);
  assert.equal(git("status", "--porcelain"), "");

  const draft = 'draft "one".md';
  await fs.writeFile(path.join(cwd, "tokens.json"), "unfinished");
  git("mv", "CLAUDE.md", "moved guide.md");
  await fs.appendFile(path.join(cwd, "README.md"), "\nLocal edit\n");
  await fs.writeFile(path.join(cwd, draft), "Draft");
  const dirty = select();
  assert.equal(dirty.code, "dirty_worktree");
  assert.deepEqual(dirty.paths.sort(), ["CLAUDE.md", "README.md", draft, "moved guide.md", "tokens.json"]);
  assert.equal(await fs.readFile(path.join(cwd, "tokens.json"), "utf8"), "unfinished");
  assert.equal(git("diff", "--name-only"), "README.md\ntokens.json\n");

  // The selected CLI's plain upgrade performs the actual synchronization.
  run(0, "upgrade");
  assert.deepEqual((await read("media.json")).assets, assets);
});
