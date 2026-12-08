import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readConcept, readConceptMedia } from "./concepts.mjs";
import { publishExtractedIndex } from "./artifact.mjs";
import { checkWorkspace, extractWorkspace, initializeRepository, loadWorkspace } from "./core.mjs";
import { addMediaFile } from "./media.mjs";

const sampleConcept = fileURLToPath(new URL("../templates/starter/src/concepts/sample", import.meta.url));

// A custom (non-starter) workspace that already passes check, given the stock sample concept.
async function adoptSample(t, { entry = "index.html", machine, bundle, sample = true, before = async () => {} } = {}) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "timds-concept-adoption-")));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  const system = path.join(root, "design-system");
  const entryDirectory = path.posix.dirname(entry);
  const prefix = entryDirectory === "." ? "" : "/" + entryDirectory;
  await fs.mkdir(path.join(system, "dist", ...entry.split("/"), ".."), { recursive: true });
  await fs.mkdir(path.join(system, "dist", ...prefix.split("/").filter(Boolean), "assets"), { recursive: true });
  await fs.writeFile(path.join(system, "timds.json"), JSON.stringify({
    artifact: { entry }, name: "Adopting System", schemaVersion: 2, systemId: "test/adopting", version: "1.0.0", workspace: {},
    ...(machine === undefined ? {} : { machine }),
    ...(bundle === undefined ? {} : { bundle }),
  }));
  await fs.writeFile(path.join(system, "tokens.json"), "{}");
  await fs.writeFile(path.join(system, "dist", ...entry.split("/")), `<link rel="stylesheet" href="${prefix}/assets/site.css"><main>Ready</main>`);
  await fs.writeFile(path.join(system, "dist", ...prefix.split("/").filter(Boolean), "assets", "site.css"), "body{color:#123}\n");
  await before(system);
  await checkWorkspace(root, { skipBuild: true });
  if (sample) await fs.cp(sampleConcept, path.join(system, "src/concepts/sample"), { recursive: true });
  return { root, system, prefix };
}

const localReferences = html => [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1]).filter(value => !/^(?:[a-z]+:|#)/i.test(value));

test("checking a concept publishes its pieces without changing the system's brand", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-concept-check-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  await initializeRepository(root, { standalone: true });
  const read = relative => fs.readFile(path.join(root, relative), "utf8");
  const manifestPath = path.join(root, "src/concepts/sample/concept.json");
  const sample = JSON.parse(await fs.readFile(manifestPath));
  const domainFiles = () => Promise.all(["brand.json", "tokens.json"].map(file => read("dist/" + file)));
  await checkWorkspace(root);
  const before = await domainFiles();
  const published = JSON.parse(await read("dist/concepts.json"));
  const [concept] = published.concepts;
  assert.equal(concept.id, "sample");
  assert.equal(published.approved, null);
  assert.equal(published.schemaVersion, 2);
  assert.equal(concept.pieces, undefined);
  const piece = JSON.parse(await read("dist" + concept.documentUrl)).pieces[0];
  const bytes = await fs.readFile(path.join(root, "dist", piece.url));
  assert.equal(bytes.length, piece.bytes);
  assert.match(piece.sha256, /^[a-f0-9]{64}$/);
  assert.match(await read("dist/concepts/sample/index.html"), /<iframe[^>]*sandbox/);
  assert.match(await read("dist/concepts/sample/index.md"), /Field notes/);
  assert.match(await read("dist/llms.txt"), /Brand concepts: \/concepts\.json/);

  // A repeated check handles an edited proposal and the removal of its entire section.
  await fs.writeFile(manifestPath, JSON.stringify({ ...sample, status: "approved", decided: "2026-11-25" }));
  await checkWorkspace(root);
  assert.equal(JSON.parse(await read("dist/index.json")).concepts.approved, "sample");
  await fs.rm(path.join(root, "src/concepts"), { recursive: true });
  await checkWorkspace(root);
  assert.deepEqual(await domainFiles(), before);
  await assert.rejects(read("dist/concepts/sample/index.html"), { code: "ENOENT" });
});

test("the check command identifies the concept containing an invalid piece", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-invalid-concept-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  await initializeRepository(root, { standalone: true });
  const manifest = path.join(root, "src/concepts/sample/concept.json");
  const sample = JSON.parse(await fs.readFile(manifest));
  await fs.writeFile(manifest, JSON.stringify({ ...sample, pieces: [{ kind: "website", file: "missing.html" }] }));
  const cli = fileURLToPath(new URL("../bin/timds.mjs", import.meta.url));
  assert.throws(() => execFileSync(process.execPath, [cli, "check", "--root", root], { stdio: "pipe" }),
    err => /src\/concepts\/sample.*missing\.html/.test(String(err.stderr)));
});

test("a system with machine output disabled adopts concepts without links to files it does not emit", async t => {
  const { root, system } = await adoptSample(t, { machine: false });
  await checkWorkspace(root, { skipBuild: true });
  for (const page of ["concepts/index.html", "concepts/sample/index.html"]) {
    assert.doesNotMatch(await fs.readFile(path.join(system, "dist", page), "utf8"), /llms(?:-full)?\.txt/, page);
  }
});

test("concept pages link back to a configured entry that is not an index", async t => {
  const { root, system } = await adoptSample(t, { entry: "guide/brand.html" });
  await checkWorkspace(root, { skipBuild: true });
  for (const page of ["guide/concepts/index.html", "guide/concepts/sample/index.html"]) {
    const html = await fs.readFile(path.join(system, "dist", page), "utf8");
    const header = html.match(/<header class="td-directory-bar">(.*?)<\/header>/s)[1];
    const targets = [...header.matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1], `https://example.test/${page}`).pathname);
    assert.deepEqual(targets, ["/guide/brand.html", "/guide/brand.html"], page);
  }
});

test("published concept pages and mirrors navigate within a path-prefixed artifact", async t => {
  const { root, system } = await adoptSample(t, { entry: "design-system/index.html" });
  await checkWorkspace(root, { skipBuild: true });
  const publicBase = "https://cdn.example.com/clients/c/design-systems/s/artifact";
  const uploaded = new Map();
  const fetchImpl = async (url, init = {}) => {
    if (String(url).endsWith("/api/operator/design-system-artifacts/uploads")) {
      const { files } = JSON.parse(init.body);
      return Response.json({ publicBase, uploads: files.map(file => ({ method: "single", path: file.path, url: `https://upload.example.com/${file.path}` })) });
    }
    if (String(url).startsWith("https://upload.example.com/")) {
      uploaded.set(String(url).slice("https://upload.example.com/".length), Buffer.from(init.body).toString("utf8"));
      return new Response(null, { status: 200 });
    }
    return new Response("missing", { status: 404 });
  };
  const workspace = { designSystemRoot: system, manifest: { artifact: { entry: "design-system/index.html" }, media: { portalUrl: "https://portal.example.com" }, systemId: "test/adopting", version: "1.0.0" }, parentRecord: null };
  await publishExtractedIndex(workspace, { fetchImpl, sourceCommit: "a".repeat(40), token: "timds_test_token" });
  const follow = (page, references) => references.map(reference => {
    const resolved = new URL(reference, `${publicBase}/${page}`).href;
    assert.ok(resolved.startsWith(publicBase + "/"), `${page} -> ${reference} leaves the artifact (${resolved})`);
    return resolved.slice(publicBase.length + 1);
  });
  // Every page, piece and stylesheet a published concept page loads or links within its section was published.
  for (const page of ["design-system/concepts/index.html", "design-system/concepts/sample/index.html"]) {
    assert.ok(uploaded.has(page), page);
    for (const key of follow(page, localReferences(uploaded.get(page)))) {
      if (key === "design-system/index.html") continue; // the viewer entry, served with the artifact rather than by this publication
      const file = key.endsWith("/") ? key + "index.html" : key;
      assert.ok(uploaded.has(decodeURIComponent(file)), `${page} links ${key}, which was not published`);
    }
  }
  const mirror = "design-system/concepts/sample/index.md";
  const links = [...uploaded.get(mirror).matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
  assert.ok(links.length);
  for (const key of follow(mirror, links)) assert.ok(uploaded.has(decodeURIComponent(key)), `${mirror} links ${key}, which was not published`);
});

test("a system without concepts keeps its own concepts route in the artifact and the machine layer", async t => {
  const own = "<main><h1>Our concepts</h1><section><h2>Sketches</h2><p>How we sketch.</p></section></main>";
  const ownCatalog = '{"sketches":["one"]}\n';
  const { root, system } = await adoptSample(t, { sample: false, bundle: { include: ["dist/concepts/index.html", "dist/concepts.json"] }, before: async system => {
    await fs.mkdir(path.join(system, "dist/concepts"), { recursive: true });
    await fs.writeFile(path.join(system, "dist/concepts/index.html"), own);
    await fs.writeFile(path.join(system, "dist/concepts.json"), ownCatalog);
  } });
  const result = await checkWorkspace(root, { skipBuild: true });
  assert.equal(await fs.readFile(path.join(system, "dist/concepts/index.html"), "utf8"), own);
  assert.equal(await fs.readFile(path.join(system, "dist/concepts.json"), "utf8"), ownCatalog);
  assert.deepEqual(result.bundle.document.files.map(file => file.path).sort(), ["dist/concepts.json", "dist/concepts/index.html"]);
  assert.ok(JSON.parse(await fs.readFile(path.join(system, "dist/index.json"), "utf8")).pages.some(page => page.id === "concepts"));
  assert.match(await fs.readFile(path.join(system, "dist/llms.txt"), "utf8"), /Our concepts/);
});

test("a starter view labelled Concepts is flagged only while the viewer shows a Concepts tab", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "timds-concept-label-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", "-b", "main", root]);
  await initializeRepository(root, { standalone: true });
  const sitePath = path.join(root, "src/site.json");
  const site = JSON.parse(await fs.readFile(sitePath, "utf8"));
  site.views[1].label = "Concepts";
  await fs.writeFile(sitePath, JSON.stringify(site, null, 2));
  const twoTabs = result => result.machine.warnings.filter(warning => /two "Concepts" tabs/.test(warning));
  assert.equal(twoTabs(await checkWorkspace(root)).length, 1);
  await fs.rm(path.join(root, "src/concepts"), { recursive: true });
  assert.deepEqual(twoTabs(await checkWorkspace(root)), []);
});

test("extracting a changed workspace writes the detail and HTML referenced by the index", async t => {
  const { root, system } = await adoptSample(t);
  const workspace = await loadWorkspace(root);
  const detailPath = path.join(system, "dist/concepts/sample/concept.json");
  const piecePath = path.join(system, "src/concepts/sample/journal.html");
  await checkWorkspace(root, { skipBuild: true });
  const old = JSON.parse(await fs.readFile(detailPath));
  await fs.appendFile(piecePath, "\n<!-- revision two -->");
  await extractWorkspace(workspace, { write: false });
  assert.equal(JSON.parse(await fs.readFile(detailPath)).digest, old.digest);
  await extractWorkspace(workspace);
  const index = JSON.parse(await fs.readFile(path.join(system, "dist/concepts.json")));
  const detail = JSON.parse(await fs.readFile(detailPath));
  assert.notEqual(index.concepts[0].digest, old.digest);
  assert.equal(detail.digest, index.concepts[0].digest);
  const piece = detail.pieces.find(candidate => candidate.file === "journal.html");
  assert.match(await fs.readFile(path.join(system, "dist", piece.url), "utf8"), /revision two/);
});

test("concepts with more than 12 MB of mockups publish a compact index", async t => {
  const { root, system } = await adoptSample(t, { sample: false });
  const filler = "<p>" + "x".repeat(480_000) + "</p>";
  for (const id of ["heavy-a", "heavy-b"]) {
    const folder = path.join(system, "src/concepts", id);
    await fs.mkdir(folder, { recursive: true });
    const pieces = [];
    for (let i = 0; i < 13; i += 1) {
      await fs.writeFile(path.join(folder, `page-${i}.html`), filler);
      pieces.push({ kind: "website", file: `page-${i}.html` });
    }
    await fs.writeFile(path.join(folder, "concept.json"), JSON.stringify({ schemaVersion: 1, title: id, summary: "Heavy.", pieces }));
  }
  await checkWorkspace(root, { skipBuild: true });
  const index = await fs.readFile(path.join(system, "dist/concepts.json"), "utf8");
  assert.ok(index.length < 10000);
  assert.equal(JSON.parse(index).schemaVersion, 2);
  for (const id of ["heavy-a", "heavy-b"]) {
    const detail = JSON.parse(await fs.readFile(path.join(system, "dist/concepts", id, "concept.json")));
    assert.equal(detail.pieces.length, 13);
    assert.equal(detail.pieces[0].html, undefined);
  }
});

test("checking refuses an oversized schema 2 index even when its piece files are small", async t => {
  const { root, system } = await adoptSample(t, { sample: false });
  const summary = "x".repeat(480_000);
  for (let i = 0; i < 25; i++) {
    const id = `direction-${i}`;
    const dir = path.join(system, "src/concepts", id);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "page.html"), "<p>Sample</p>");
    await fs.writeFile(path.join(dir, "concept.json"), JSON.stringify({
      schemaVersion: 1, title: id, summary, pieces: [{ kind: "website", file: "page.html" }],
    }));
  }
  await assert.rejects(checkWorkspace(root, { skipBuild: true }), error => {
    assert.match(error.message, /concepts\.json would be \d{2},\d{3},\d{3} bytes, over its 11,997,952-byte limit/);
    assert.match(error.message, /Largest entries: direction-\d+ \(480,\d{3} bytes\)/);
    assert.match(error.message, /Shorten the titles and summaries/);
    return true;
  });
});

test("a single-file system publishes concept media beside media.json and validates that file", async t => {
  const { root, system } = await adoptSample(t);
  await fs.writeFile(path.join(root, "ridge.webp"), "ridge image bytes");
  const options = { key: "concepts.sample.ridge", publish: true, portalUrl: "https://portal.example.test", token: "test-token",
    fetchImpl: async (url, init) => Response.json({ asset: { id: "ridge1234", publicUrl: `https://assets.example.test/${JSON.parse(init.body).sha256}/ridge.webp` }, reused: true }) };
  await addMediaFile(await loadWorkspace(root, { editing: true }), "ridge.webp", options);
  const held = JSON.parse(await fs.readFile(path.join(system, "media/concepts.json"), "utf8"));
  const published = held[options.key];
  assert.match(published.publicUrl, /^https:\/\/assets\.example\.test\//);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(system, "media.json"), "utf8")).assets, []);
  const file = path.join(system, "src/concepts/sample/concept.json");
  const manifest = JSON.parse(await fs.readFile(file, "utf8"));
  manifest.pieces.unshift({ kind: "photo", media: options.key, alt: "A ridge" });
  await fs.writeFile(file, JSON.stringify(manifest));
  await checkWorkspace(root, { skipBuild: true });
  assert.equal(JSON.parse(await fs.readFile(path.join(system, "dist/concepts/sample/concept.json"), "utf8")).pieces[0].url, published.publicUrl);
  await fs.writeFile(path.join(system, "media/concepts.json"), JSON.stringify({ [options.key]: { ...published, path: 5 } }));
  await assert.rejects(checkWorkspace(root, { skipBuild: true }), /media\/concepts\.json concepts\.sample\.ridge\.path must name an exact file/);
  await fs.writeFile(path.join(system, "media/concepts.json"), JSON.stringify(held));
  await fs.writeFile(path.join(system, "media.json"), JSON.stringify({ schemaVersion: 2, assets: [published] }));
  await assert.rejects(checkWorkspace(root, { skipBuild: true }), /media\/concepts\.json repeats media key concepts\.sample\.ridge from media\.json/);
});

test("concept text cannot add sections or links to llms.txt and the Markdown mirror", async t => {
  const { root, system } = await adoptSample(t);
  const manifestPath = path.join(system, "src/concepts/sample/concept.json");
  const sample = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  sample.title = "Field notes\n\n## Injected section\n\n- [Fake](https://evil.example/)";
  sample.summary = "Summary\n# Heading";
  sample.voice = ["plain](https://evil.example/)"];
  sample.pieces[0].alt = "Journal](https://evil.example/x.html) [more";
  await fs.writeFile(manifestPath, JSON.stringify(sample));
  await checkWorkspace(root, { skipBuild: true });
  for (const file of ["llms.txt", "concepts/sample/index.md"]) {
    const text = await fs.readFile(path.join(system, "dist", file), "utf8");
    assert.doesNotMatch(text, /^#+ (?:Injected section|Heading)/m, file);
    assert.doesNotMatch(text, /^- \[Fake\]/m, file);
    assert.doesNotMatch(text, /(?<!\\)\]\(https:\/\/evil/, file);
  }
});

test("plain files beside the concept directories are ignored, and misnamed directories refused", async t => {
  const { root, system } = await adoptSample(t);
  await fs.writeFile(path.join(system, "src/concepts/README.md"), "# Our concepts\n");
  await fs.writeFile(path.join(system, "src/concepts/notes.txt"), "notes\n");
  await checkWorkspace(root, { skipBuild: true });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(system, "dist/concepts.json"), "utf8")).concepts.map(concept => concept.id), ["sample"]);
  await fs.cp(sampleConcept, path.join(system, "src/concepts/Bad_Name"), { recursive: true });
  await assert.rejects(checkWorkspace(root, { skipBuild: true }), /src\/concepts\/Bad_Name/);
});

test("checking a media-backed proposal resolves its pieces and leaves brand deliverables intact", async t => {
  const asset = { key: "concepts.sample.ridge", id: "ridge1234", filename: "ridge.webp", title: "Ridge", contentType: "image/webp", bytes: 13, sha256: "a".repeat(64), publicUrl: "https://media.example.com/ridge.webp" };
  const backdrop = { ...asset, key: "concepts.sample.backdrop", id: "backdrop1", filename: "sky.webp", bytes: 37, publicUrl: "https://media.example.com/sky.webp" };
  const brandPhoto = { ...asset, key: "brand.ridge", id: "brand5678", title: "Brand photo" };
  const { root, system } = await adoptSample(t, { bundle: { include: ["tokens.json", "media.json", "media/**", "src/assets/**"] }, before: async system => {
    for (const directory of [".timds", "tokens", "media", "src/assets"]) await fs.mkdir(path.join(system, directory), { recursive: true });
    await fs.writeFile(path.join(system, ".timds/contract-layout.json"), JSON.stringify({ schemaVersion: 1 }));
    await fs.writeFile(path.join(system, "tokens/basic.json"), "{}");
    await fs.writeFile(path.join(system, "media/brand.json"), JSON.stringify({ [brandPhoto.key]: brandPhoto }));
    await fs.writeFile(path.join(system, "src/assets/ridge.webp"), "A separately bundled local image");
    await fs.writeFile(path.join(system, "dist/index.html"), `<main><h1>Media</h1><section><h2>Brand photos</h2><img data-timds-role="photo" alt="Ridge" src="${brandPhoto.publicUrl}"></section></main>`);
  } });
  const dist = file => fs.readFile(path.join(system, "dist", file), "utf8");
  const brand = () => Promise.all(["tokens.json", "brand.json", "bundle.json", "bundle/media.json", "bundle/src/assets/ridge.webp"].map(dist));
  await checkWorkspace(root, { skipBuild: true });
  const before = await brand();
  assert.equal(JSON.parse(await dist("brand.json")).imagery[0].media.key, brandPhoto.key);
  const folder = path.join(system, "src/concepts/sample");
  const file = path.join(folder, "concept.json");
  const manifest = JSON.parse(await fs.readFile(file));
  await fs.writeFile(path.join(system, "media/concepts.json"), JSON.stringify({ [asset.key]: asset, [backdrop.key]: backdrop }));
  // A nested concepts.* group is concept media as well.
  const nested = { ...asset, key: "concepts.extra.sky", id: "extra1234", publicUrl: "https://media.example.com/extra.webp?v=1&copy=2" };
  await fs.mkdir(path.join(system, "media/concepts"));
  await fs.writeFile(path.join(system, "media/concepts/extra.json"), JSON.stringify({ [nested.key]: nested }));
  manifest.pieces = [{ kind: "photo", media: asset.key, alt: "A ridge" }, { kind: "website", file: "page.html" }];
  await fs.writeFile(file, JSON.stringify(manifest));
  await fs.writeFile(path.join(folder, "page.html"), '<link rel="stylesheet" href="page.css"><img alt="A ridge" src="{{media:concepts.sample.ridge}}"><img alt="Sky" src="{{media:concepts.extra.sky}}">');
  await fs.writeFile(path.join(folder, "page.css"), '.ridge{background-image:url("{{media:concepts.sample.backdrop}}")}');
  await checkWorkspace(root, { skipBuild: true });
  const detail = JSON.parse(await dist("concepts/sample/concept.json"));
  assert.equal(detail.pieces[0].url, asset.publicUrl);
  assert.equal(detail.pieces[0].sha256, asset.sha256);
  assert.equal(detail.pieces[1].html, undefined);
  assert.equal(JSON.parse(await dist("concepts.json")).concepts[0].digest, detail.digest);
  assert.match(await dist("concepts/sample/pieces/page.css"), /https:\/\/media\.example\.com\/sky\.webp/);
  assert.match(await dist("concepts/sample/pieces/page.html"), /https:\/\/media\.example\.com\/ridge\.webp/);
  // An attribute decodes character references: its URL keeps & literal only as &amp;.
  assert.match(await dist("concepts/sample/pieces/page.html"), /extra\.webp\?v=1&amp;copy=2"/);
  assert.deepEqual(await brand(), before);
  const [listed] = JSON.parse(execFileSync(process.execPath, [
    fileURLToPath(new URL("../bin/timds.mjs", import.meta.url)), "concepts", "list", "--json", "--root", root,
  ]));
  const html = await dist("concepts/sample/pieces/page.html"), css = await dist("concepts/sample/pieces/page.css");
  assert.equal(listed.bytes, Buffer.byteLength(html + css) + asset.bytes + backdrop.bytes + nested.bytes);
  const source = await readConcept(folder, { media: await readConceptMedia(system) });
  assert.equal(source.digest, detail.digest);
  assert.match(source.files.get("page.html").toString(), /\{\{media:/);
  await fs.appendFile(path.join(folder, "page.css"), ".ridge { display: block }");
  await checkWorkspace(root, { skipBuild: true });
  assert.notEqual(JSON.parse(await dist("concepts.json")).concepts[0].digest, detail.digest);
  manifest.pieces[0].file = "ridge.webp";
  await fs.writeFile(file, JSON.stringify(manifest));
  await assert.rejects(checkWorkspace(root, { skipBuild: true }), /pieces\[0\].*exactly one/);
});
