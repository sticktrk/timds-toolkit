// Select text as a script-free canvas would, then apply its source range
// through the public renderer API and verify the next preview.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";
import { renderSite } from "@dtconcepts/timds/viewer";
import { renderDesigns } from "@dtconcepts/timds/designs";

const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
const fragment = "src/pages/brand/color.html";
const output = "brand/color/index.html";
const design = "src/designs/website/pages/about.html";
const designOutput = "designs/website/about/index.html";

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "timds-canvas-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  execFileSync(process.execPath, [cli, "init", "--standalone", "--root", root, "--system-id", "example/canvas"]);
  await writeFile(path.join(root, fragment), [
    "<!-- 🎨 -->", "<h1>Café au lait</h1>", "<p>{{copy:caption}}</p>",
    "<p>Also {{copy:caption}}</p>", "{{tokens:color}}",
  ].join("\r\n"));
  await writeFile(path.join(root, "src/layout.html"),
    "<!doctype html><html><head><title>{{title}}</title></head><body><!-- 🌍 --><header>Shared shell</header><main>{{content}}</main></body></html>");
  await writeFile(path.join(root, "src/copy.json"), JSON.stringify({ note: "🎨", caption: 'Élan & "joy"' }, null, 2));
  await writeFile(path.join(root, design), "<!-- 🌐 -->\n<h1>À propos</h1>");
  await writeFile(path.join(root, "src/designs/website/layout.html"),
    "<!doctype html><html><head><title>{{title}}</title></head><body><nav>Common design menu</nav><main>{{content}}</main><aside>{{content}}</aside></body></html>");
  return root;
}

// Resolve a text-node selection to its nearest marked DOM ancestor.
function selections(html, sourceMap, value) {
  const found = [];
  function visit(node, owner) {
    if (node.tagName === "head") return;
    const id = node.attrs?.find(attr => attr.name === "data-timds-source")?.value ?? owner;
    if (node.nodeName === "#text" && node.value.trim() === value) {
      assert.ok(sourceMap.entries[id], `no source for ${value}`);
      found.push({ id, ...sourceMap.entries[id] });
    }
    for (const child of node.childNodes ?? []) visit(child, id);
  }
  visit(parse(html));
  return found;
}

async function verifyRange(root, entry, sourcePath, expected, kind, writable) {
  assert.equal(entry.path, sourcePath);
  assert.equal(entry.kind, kind);
  assert.equal(entry.writable, writable);
  const bytes = await readFile(path.join(root, sourcePath));
  assert.equal(entry.revision, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(bytes.toString("utf8").slice(entry.start, entry.end), expected);
}

test("canvas selections resolve to their source revision across text edits and repeated slots", async t => {
  const root = await fixture(t);
  const site = await renderSite(root, { sourceMap: true });
  const select = text => selections(site.files.get(output), site.sourceMap, text);
  const [heading] = select("Café au lait");
  assert.equal(heading.output, output);
  await verifyRange(root, heading, fragment, "Café au lait", "html", true);
  await verifyRange(root, select("Shared shell")[0], "src/layout.html", "Shared shell", "html", true);
  const copies = select('Élan & "joy"');
  assert.equal(copies.length, 2);
  assert.notEqual(copies[0].id, copies[1].id);
  for (const copy of copies) await verifyRange(root, copy, "src/copy.json", JSON.stringify('Élan & "joy"'), "json", true);
  await verifyRange(root, select("#17202a")[0], "tokens/color.json", '"#17202a"', "generated", false);

  const source = await readFile(path.join(root, fragment), "utf8");
  await writeFile(path.join(root, fragment), source.slice(0, heading.start) + "Another café ☕" + source.slice(heading.end));
  const selectedCopy = copies[1];
  const copyPath = path.join(root, selectedCopy.path);
  const json = await readFile(copyPath, "utf8");
  await writeFile(copyPath, json.slice(0, selectedCopy.start) + JSON.stringify("Révisé 🎉") + json.slice(selectedCopy.end));
  const updated = await renderSite(root, { sourceMap: true });
  const [edited] = selections(updated.files.get(output), updated.sourceMap, "Another café ☕");
  assert.equal(edited.id, heading.id);
  assert.notEqual(edited.revision, heading.revision);
  const editedCopies = selections(updated.files.get(output), updated.sourceMap, "Révisé 🎉");
  assert.deepEqual(editedCopies.map(entry => entry.id), copies.map(entry => entry.id));
  assert.notEqual(editedCopies[1].revision, selectedCopy.revision);
  await verifyRange(root, editedCopies[1], selectedCopy.path, JSON.stringify("Révisé 🎉"), "json", true);

  const designs = await renderDesigns({ designSystemRoot: root, sourceMap: true });
  const designHtml = designs.files.get(designOutput);
  const repeated = selections(designHtml, designs.sourceMap, "À propos");
  assert.equal(repeated.length, 2);
  assert.notEqual(repeated[0].id, repeated[1].id);
  for (const entry of repeated) await verifyRange(root, entry, design, "À propos", "html", true);
  await verifyRange(root, selections(designHtml, designs.sourceMap, "Common design menu")[0], "src/designs/website/layout.html", "Common design menu", "html", true);
});

test("timds dev --source-map serves page-specific maps and keeps the publishable HTML clean", async t => {
  const root = await fixture(t);
  const plain = await renderSite(root);
  const plainDesigns = await renderDesigns({ designSystemRoot: root });
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const dev = spawn(process.execPath, [cli, "dev", "--source-map", "--port", String(port)], {
    cwd: root, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => { try { process.kill(-dev.pid, "SIGTERM"); } catch { /* exited */ } });
  const origin = await new Promise((resolve, reject) => {
    let log = "";
    const timer = setTimeout(() => reject(new Error("No dev server address: " + log)), 30_000);
    const receive = chunk => {
      log += chunk;
      const address = /Starter viewer: (http:\/\/127\.0\.0\.1:\d+)/.exec(log);
      if (address) { clearTimeout(timer); resolve(address[1]); }
    };
    dev.stdout.on("data", receive);
    dev.stderr.on("data", receive);
    dev.once("exit", code => { clearTimeout(timer); reject(new Error(`dev exited with ${code}: ${log}`)); });
  });
  for (const [file, rendered, text] of [[output, plain, "Café au lait"], [designOutput, plainDesigns, "À propos"]]) {
    const page = origin + "/" + file.replace(/index\.html$/, "");
    const html = await (await fetch(page)).text();
    const res = await fetch(page + "?timds-source-map");
    assert.equal(res.status, 200);
    const map = await res.json();
    assert.equal(map.version, 1);
    assert.ok(selections(html, map, text).length);
    assert.ok(Object.values(map.entries).every(entry => entry.output === file));
    assert.equal(rendered.sourceMap, undefined);
    const published = await readFile(path.join(root, "dist", file), "utf8");
    assert.doesNotMatch(published, /data-timds-source/);
    assert.equal(published, rendered.files.get(file));
  }

  // A custom build or local tool can replace a generated page while dev runs.
  await writeFile(path.join(root, "dist", output), "<h1>Workspace output</h1>");
  assert.equal(await (await fetch(origin + "/brand/color/")).text(), "<h1>Workspace output</h1>");
  assert.equal((await fetch(origin + "/brand/color/?timds-source-map")).status, 404);
});
