import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const origin = "https://site.example.com";
const reader = "src/integrations/design-system.mjs";
const source = "src/designs/website";
const target = "site/src/website";

// Only the two historical file lookup shapes. Keep these inputs independent
// of a Git checkout, past package installations and the current renderer.
function legacyReader(template) {
  return `import path from "node:path";
export function renderWorkspaceDesign(systemRoot, designId, relative) {
  const directory = path.join(systemRoot, "src", "designs", designId);
  return { file: path.join(directory, "pages", relative), source: \`src/designs/\${designId}/pages/\${relative}\` };
}
` + (template === 3 ? `export function watch(systemRoot, siteRoot, design) {
  const designDirectory = path.join(systemRoot, "src", "designs", design);
  return designDirectory;
}` : `function divisionStyles(systemRoot, { design }, input) {
  const directory = \`src/designs/\${design}\`;
  return path.join(systemRoot, directory, "layout.html");
}
export function styles(systemRoot, division, main) {
  const styles = divisionStyles(systemRoot, division, null);
  return styles;
}
export const watch = siteRoot => path.join(siteRoot, "src");`);
}

async function snapshot(root) {
  const files = {};
  for (const entry of await fs.readdir(root, { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isDirectory()) files[path.relative(root, file)] = sha(entry.isSymbolicLink() ? await fs.readlink(file) : await fs.readFile(file));
  }
  return files;
}

for (const template of [3, 14]) test(`consumer migrate-site moves template ${template} HTML once and preserves authored files`, async (t) => {
  const repo = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "timds-migrate-site-")));
  t.after(() => fs.rm(repo, { recursive: true, force: true }));
  const embedded = template === 3;
  const root = embedded ? path.join(repo, "design-system") : repo;
  const read = (file) => fs.readFile(path.join(root, file), "utf8");
  const json = async (file) => JSON.parse(await read(file));
  const write = (file, value) => fs.writeFile(path.join(root, file), typeof value === "string" ? value : JSON.stringify(value));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: repo, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout;
  };
  run("init", ...(embedded ? [] : ["--standalone"]), "--name", "Example", "--system-id", "timds-example/site");
  run("consumer", "scaffold", "emdash", "--workspace", "--skip-install");
  await fs.mkdir(path.join(root, "src/designs"), { recursive: true });
  await fs.rename(path.join(root, target), path.join(root, source));
  await write(source + "/pages/contact.sent.html", "<h1>Sent</h1>");
  await write(source + "/pages/about.html", "<h1>Our team</h1>");
  const design = await json(source + "/design.json");
  design.journeys = [{ id: "contact", title: "Contact", steps: [{ title: "Send", screens: [{ page: "/contact" }, { page: "/contact", state: "sent" }] }] }];
  await write(source + "/design.json", design);
  const original = legacyReader(template);
  const record = await json("site/.timds/emdash.json");
  record.template = template;
  for (const file of Object.keys(record.files)) if (file.startsWith("src/website/")) delete record.files[file];
  record.files[reader] = sha(original);
  const instructions = await read("site/AGENTS.md");
  await write("site/AGENTS.md", "Legacy page instructions");
  record.files["AGENTS.md"] = sha(await read("site/AGENTS.md"));
  await write("site/DESIGN_SYSTEM.md", "Owner instructions");
  await write("site/.timds/emdash.json", record);
  const manifest = await json("site/timds.consumer.json");
  manifest.apps.site.designSurface = manifest.apps.site.designSurface.filter((entry) => entry !== "src/website/**");
  manifest.apps.site.preview.designs = { "/about": "website:/about" };
  if (!embedded) {
    await fs.mkdir(path.join(root, "src/designs/exhibit/pages"), { recursive: true });
    await write("src/designs/exhibit/design.json", { title: "Separate product" });
    await write("src/designs/exhibit/pages/index.html", '<link rel="stylesheet" href="/styles/system.css"><h1>Exhibit</h1><a href="/designs/website/about/">Team</a>');
    manifest.apps.site.preview.designs["/"] = "exhibit:/";
  }
  await write("site/timds.consumer.json", manifest);
  const page = "src/pages/index.html";
  const guide = await read(page) + '<a href="/designs/website/about/?a=1&amp;b=2#team">Team</a><a href="/designs/">Site</a><code>/designs/website/about</code>';
  await write(page, guide);
  const migrate = ["consumer", "migrate-site"];
  const args = [...migrate, "--site-url", origin];
  const refuse = async (...command) => {
    const before = await snapshot(repo);
    const result = spawnSync(process.execPath, [cli, ...command, "--apply"], { cwd: repo, encoding: "utf8" });
    assert.equal(result.status, 1, result.stdout || result.stderr);
    assert.deepEqual(await snapshot(repo), before);
  };
  if (!embedded) {
    await write("site/" + reader, original.replace("path.join(systemRoot,", "path.resolve(systemRoot,"));
    await refuse(...args);
  }
  await write("site/" + reader, original + (embedded ? "" : "\nexport const custom = true;"));
  await refuse(...migrate);
  if (!embedded) {
    await fs.mkdir(path.join(root, target));
    await write(target + "/layout.html", "Existing layout");
    await refuse(...args);
    await fs.rm(path.join(root, target), { recursive: true });
    await write(page, guide + '<a href="/designs/website/contact/sent.html">State</a>');
    await refuse(...args);
    await write(page, guide);
  }
  const before = await snapshot(repo);
  const pages = await snapshot(path.join(root, source));
  assert.ok(run(...args).includes(target));
  assert.deepEqual(await snapshot(repo), before);
  run(...args, "--apply");
  await assert.rejects(fs.stat(path.join(root, source)), { code: "ENOENT" });
  assert.deepEqual(await snapshot(path.join(root, target)), pages);
  const changed = guide.replace("/designs/website/about/", origin + "/about/");
  assert.equal(await read(page), embedded ? changed.replace('href="/designs/"', 'href="' + origin + '/"') : changed);
  assert.equal(await read("site/AGENTS.md"), instructions);
  assert.equal(await read("site/DESIGN_SYSTEM.md"), "Owner instructions");
  const app = (await json("site/timds.consumer.json")).apps.site;
  assert.ok(app.designSurface.includes("src/website/**"));
  assert.deepEqual(app.preview.designs, embedded ? undefined : { "/": "exhibit:/" });
  const migrated = await json("site/.timds/emdash.json");
  assert.equal(migrated.website, "src/website");
  assert.equal(migrated.template, template);
  const integration = await import(pathToFileURL(path.join(root, "site", reader)));
  const about = integration.renderWorkspaceDesign(root, "website", "about.html");
  assert.equal(await fs.readFile(about.file, "utf8"), "<h1>Our team</h1>");
  assert.equal(about.source, target + "/pages/about.html");
  if (embedded) assert.equal(integration.watch(root, path.join(root, "site"), "website"), path.join(root, target));
  else {
    assert.equal(integration.custom, true);
    assert.ok((await read("src/designs/exhibit/pages/index.html")).includes(`href="${origin}/about/"`));
    assert.equal(integration.styles(root, { design: "website" }, { design: { id: "website" } }), path.join(root, target, "layout.html"));
  }
  const after = await snapshot(repo);
  for (const file of ["package-lock.json", "sections.json", "seed/seed.json", "src/forms/contact.ts"]) {
    const name = path.relative(repo, path.join(root, "site", file));
    assert.ok(before[name]);
    assert.equal(after[name], before[name]);
  }
  run(...args, "--apply");
  assert.deepEqual(await snapshot(repo), after);
  run("check");
  run("consumer", "check", "--root", path.join(root, "site"), "--no-fix");
});
