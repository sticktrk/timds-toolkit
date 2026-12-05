import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { brandKitFoundationTokens } from "./brand-kit.mjs";
import { CONCEPTS_DIRECTORY_MARKER, MAX_CONCEPTS_DOCUMENT_BYTES, checkConceptPath, isGeneratedConceptsDirectory, readConceptAssets, readConceptFile } from "./concept-assets.mjs";
import { readManifestLike, toolkitPage } from "./designs.mjs";
import { normalizeMachineConfig } from "./extract.mjs";
import { escapeHtml, markdownInline } from "./html.mjs";
import { findingError, parseJsonSource } from "./json-source.mjs";
import { stylesheetReferences } from "./tokens.mjs";

export const CONCEPT_KINDS = Object.freeze(["website", "logo", "card", "social", "photo", "merch", "pattern", "other"]);
export const CONCEPT_STATUSES = Object.freeze(["proposed", "approved", "archived"]);
export { CONCEPT_USAGE } from "./concept-read-tools.mjs";
import { CONCEPT_USAGE } from "./concept-read-tools.mjs";
const kinds = { website: "Website", logo: "Logos", card: "Cards", social: "Social", photo: "Photography", merch: "Merchandise", pattern: "Patterns", other: "Other pieces" };
const image = /\.(svg|png|jpe?g|webp)$/i;
const hex = /^#[a-f\d]{6}$/i;
const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const encoded = file => file.split("/").map(encodeURIComponent).join("/");
const own = (object, key) => Object.hasOwn(object, key);

export function normalizeConcept(raw, { id, warnings = [], source, warningFindings = [] } = {}) {
  const label = `src/concepts/${id ?? "<id>"}/concept.json`;
  const describe = keys => label + keys.map(key => typeof key === "number" ? `[${key}]` : `.${key}`).join("");
  const fail = (keys, reason) => {
    const message = `${describe(keys)} ${reason}`;
    return source ? findingError([{ message, ...source.location(...keys) }]) : new Error(message);
  };
  const warn = (keys, message) => {
    warnings.push(message);
    if (source) warningFindings.push({ message, ...source.location(...keys) });
  };
  const text = (value, keys) => {
    if (typeof value !== "string" || !value.trim()) throw fail(keys, "must be nonempty text");
    return value.trim();
  };
  const shape = (value, allowed, keys) => {
    if (typeof value !== "object" || !value || Array.isArray(value)) throw fail(keys, "must be an object");
    for (const key of Object.keys(value)) if (!allowed.includes(key)) warn([...keys, key], `${describe(keys)}: ignored unknown key ${key}`);
  };
  const swatch = (value, keys) => {
    if (typeof value !== "string" || !hex.test(value)) throw fail(keys, "must be #RRGGBB");
    return value;
  };
  if (id !== undefined && !idPattern.test(id)) throw new Error(`${label}: expected a lowercase, hyphenated concept id`);
  shape(raw, ["schemaVersion", "title", "summary", "status", "decided", "colors", "fonts", "voice", "pieces"], []);
  if (raw.schemaVersion !== 1) throw fail(["schemaVersion"], "must be 1");
  const status = own(raw, "status") ? raw.status : "proposed";
  if (!CONCEPT_STATUSES.includes(status)) throw fail(["status"], `must be one of ${CONCEPT_STATUSES.join(", ")}`);
  const concept = { schemaVersion: 1, ...(id === undefined ? {} : { id }), title: text(raw.title, ["title"]), summary: text(raw.summary, ["summary"]), status };
  if (own(raw, "decided")) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.decided) || !Number.isFinite(Date.parse(raw.decided)) || new Date(raw.decided).toISOString().slice(0, 10) !== raw.decided) throw fail(["decided"], "must be a date in YYYY-MM-DD form");
    concept.decided = raw.decided;
  }
  if (own(raw, "colors")) {
    const colors = raw.colors;
    shape(colors, ["roles", "palette"], ["colors"]);
    concept.colors = {};
    if (own(colors, "roles")) {
      const roles = Object.keys(brandKitFoundationTokens.color);
      shape(colors.roles, roles, ["colors", "roles"]);
      concept.colors.roles = Object.fromEntries(roles.filter(key => own(colors.roles, key)).map(key => [key, swatch(colors.roles[key], ["colors", "roles", key])]));
    }
    if (own(colors, "palette")) {
      if (!Array.isArray(colors.palette)) throw fail(["colors", "palette"], "must be a list");
      concept.colors.palette = colors.palette.map((entry, i) => {
        const field = ["colors", "palette", i];
        shape(entry, ["name", "hex"], field);
        return { name: text(entry.name, [...field, "name"]), hex: swatch(entry.hex, [...field, "hex"]) };
      });
    }
  }
  if (own(raw, "fonts")) {
    shape(raw.fonts, ["display", "body", "label"], ["fonts"]);
    concept.fonts = {};
    for (const role of ["display", "body", "label"]) {
      if (role === "label" && !own(raw.fonts, role)) continue;
      const field = ["fonts", role];
      const font = raw.fonts[role];
      shape(font, ["family", "weight"], field);
      if (!Number.isInteger(Number(font.weight)) || Number(font.weight) < 1 || Number(font.weight) > 1000 || !["string", "number"].includes(typeof font.weight)) throw fail([...field, "weight"], "must be a font weight from 1 to 1000");
      concept.fonts[role] = { family: text(font.family, [...field, "family"]), weight: Number(font.weight) };
    }
  }
  if (own(raw, "voice")) {
    if (!Array.isArray(raw.voice)) throw fail(["voice"], "must be a list of words");
    concept.voice = raw.voice.map((item, i) => text(item, ["voice", i]));
  }
  if (!Array.isArray(raw.pieces) || !raw.pieces.length || raw.pieces.length > 60) throw fail(["pieces"], "must contain 1 to 60 pieces");
  concept.pieces = raw.pieces.map((entry, i) => {
    const field = ["pieces", i];
    const captions = ["alt", "ground", "side", "caption", "label"];
    shape(entry, ["kind", "file", "height", ...captions], field);
    if (!CONCEPT_KINDS.includes(entry.kind)) throw fail([...field, "kind"], `must be one of ${CONCEPT_KINDS.join(", ")}`);
    try { checkConceptPath(entry.file); } catch (caught) { throw fail([...field, "file"], `(${entry.file}): ${caught.message}`); }
    const piece = { kind: entry.kind, file: entry.file };
    for (const key of captions) if (own(entry, key)) piece[key] = text(entry[key], [...field, key]);
    if (own(entry, "height")) {
      if (!Number.isSafeInteger(entry.height) || entry.height < 1) throw fail([...field, "height"], "must be a positive integer");
      piece.height = entry.height;
    }
    if (image.test(piece.file) && !piece.alt) warn([...field, "file"], `${describe(field)}: ${piece.file} has no alt text`);
    return piece;
  });
  return concept;
}

export async function readConcept(directory, { id = path.basename(path.resolve(directory)), onApproved } = {}) {
  const label = `src/concepts/${id}`;
  let bytes;
  try {
    if (!(await fs.lstat(directory)).isDirectory()) throw new Error("expected a directory, not a link");
    bytes = await readConceptFile(directory, "concept.json", 512 * 1024);
  } catch (caught) { throw new Error(`${label}/concept.json: ${caught.message}`); }
  const source = parseJsonSource(bytes.toString("utf8"), `${label}/concept.json`);
  const warnings = [], warningFindings = [];
  const concept = normalizeConcept(source.value, { id, warnings, warningFindings, source });
  const files = await readConceptAssets(directory, concept.pieces, label, source.location);
  if (concept.status === "approved") onApproved?.(() => source.location("status"));
  return { concept, warnings, warningFindings, files };
}

async function optionalStat(file) {
  return fs.lstat(file).catch(error => { if (error.code === "ENOENT") return null; throw error; });
}

export async function readConceptCatalog(designSystemRoot) {
  const source = path.join(designSystemRoot, "src", "concepts");
  const stat = await optionalStat(source);
  const result = { exists: Boolean(stat), concepts: [], warnings: [], warningFindings: [], files: new Map() };
  if (!stat) return result;
  if (!stat.isDirectory() || !(await fs.lstat(path.dirname(source))).isDirectory()) throw new Error("src/concepts must be a directory without symbolic links");
  const entries = await fs.readdir(source, { withFileTypes: true });
  const approvedSources = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    // Plain files (a README, notes) may sit beside the concepts, as beside designs.
    if (entry.isFile()) continue;
    if (!entry.isDirectory()) throw new Error(`src/concepts/${entry.name}: expected a concept directory`);
    const { concept, warnings, warningFindings, files } = await readConcept(path.join(source, entry.name), { onApproved: locate => approvedSources.push(locate) });
    result.concepts.push(concept);
    result.files.set(concept.id, files);
    result.warnings.push(...warnings);
    result.warningFindings.push(...warningFindings);
  }
  const approved = result.concepts.filter(entry => entry.status === "approved");
  if (approved.length > 1) {
    const message = `src/concepts: multiple approved concepts: ${approved.map(entry => entry.id).join(", ")}`;
    throw findingError(approvedSources.map(locate => ({ message, ...locate() })));
  }
  result.concepts.sort((a, b) => Number(b.status === "approved") - Number(a.status === "approved"));
  return result;
}

// `root` is the entry directory as a link prefix: site-absolute ("" or
// "/guide") in concepts.json and the viewer's guidance cards, and
// document-relative (".." or "../..") in the section's own pages, which are
// published under a path-prefixed CDN and must not leave it.
function conceptUrl(concept, root) { return `${root}/concepts/${concept.id}/`; }
function pieceUrl(concept, piece, root) { return `${conceptUrl(concept, root)}pieces/${encoded(piece.file)}`; }

function piecePreview(concept, piece, root, lead = false) {
  const url = escapeHtml(pieceUrl(concept, piece, root));
  const label = escapeHtml(piece.alt || piece.label || piece.file);
  if (/\.html$/i.test(piece.file)) return `<iframe title="${label}" src="${url}" sandbox="" referrerpolicy="no-referrer" loading="lazy" height="${lead ? 220 : piece.height ?? 600}" style="width:100%;border:0"></iframe>`;
  if (image.test(piece.file)) return `<img src="${url}" alt="${label}" loading="lazy" style="max-width:100%;height:auto">`;
  return `<a href="${url}" download>${label}</a>`;
}

function swatches(concept) {
  const entries = (concept.colors?.palette?.length ? concept.colors.palette : Object.entries(concept.colors?.roles ?? {}).map(([name, hex]) => ({ name, hex })));
  return entries.map(({ name, hex }) => `<span><span aria-hidden="true" style="display:inline-block;width:1em;height:1em;background:${hex}"></span> ${escapeHtml(name)} ${hex}</span>`).join(" · ");
}

export function conceptCard(concept, root = "") {
  return `<article class="td-directory-section" data-concept-card><h3><a href="${conceptUrl(concept, root)}">${escapeHtml(concept.title)}</a></h3><p>${escapeHtml(concept.status)} · ${escapeHtml(concept.summary)}</p>${piecePreview(concept, concept.pieces[0], root, true)}<p>${swatches(concept)}</p></article>`;
}

function conceptDetail(concept, root) {
  const sections = [];
  for (const kind of CONCEPT_KINDS) {
    const pieces = concept.pieces.filter(piece => piece.kind === kind);
    if (!pieces.length) continue;
    const figures = pieces.map(piece => {
      const caption = [piece.label, piece.side, piece.ground, piece.caption].filter(Boolean).map(escapeHtml).join(" · ");
      return `<figure>${piecePreview(concept, piece, root)}${caption ? `<figcaption>${caption}</figcaption>` : ""}</figure>`;
    });
    sections.push(`<section id="${kind}" class="td-directory-section"><h2>${kinds[kind]}</h2>${figures.join("\n")}</section>`);
  }
  const palette = swatches(concept);
  if (palette) sections.push(`<section id="palette"><h2>Palette</h2><p>${palette}</p></section>`);
  if (concept.fonts) sections.push(`<section id="type"><h2>Type</h2><dl>${Object.entries(concept.fonts).map(([role, font]) => `<dt>${role}</dt><dd>${escapeHtml(font.family)} (${font.weight})</dd>`).join("")}</dl></section>`);
  if (concept.voice?.length) sections.push(`<section id="voice"><h2>Voice</h2><p>${concept.voice.map(escapeHtml).join(", ")}</p></section>`);
  return [`<p><a href="${root}/concepts/">All concepts</a></p><h1>${escapeHtml(concept.title)}</h1><p>${concept.status}${concept.decided ? " · " + concept.decided : ""}</p><p>${escapeHtml(concept.summary)}</p>`, ...sections].join("\n");
}

// Keep the reader pure with respect to dist. A generator (or extract with
// write disabled) can derive the document without invoking a workspace build.
async function prepareSection(root, suppliedManifest) {
  const manifest = await readManifestLike(root, suppliedManifest);
  const entry = manifest.artifact?.entry || "index.html";
  if (typeof entry !== "string" || entry.includes("\\") || entry.split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("artifact.entry must be a relative artifact file");
  }
  const base = path.posix.dirname(entry);
  const basePrefix = base === "." ? "" : "/" + base;
  // Pages link llms.txt only when the build writes it.
  const machine = normalizeMachineConfig(manifest.machine ?? undefined).enabled;
  const catalog = await readConceptCatalog(root);
  if (!catalog.exists) {
    const record = path.join(root, ".timds/starter.json");
    const starter = await fs.readFile(record, "utf8").then(JSON.parse).catch(error => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (starter?.starter !== "brand-kit") return { document: null, warnings: [], warningFindings: [], base, basePrefix, machine };
  }
  const concepts = catalog.concepts.map(concept => {
    const files = catalog.files.get(concept.id);
    const url = conceptUrl(concept, basePrefix);
    const pieces = concept.pieces.map(piece => {
      const bytes = files.get(piece.file);
      return {
        ...piece, url: pieceUrl(concept, piece, basePrefix), bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        ...(/\.html$/i.test(piece.file) ? { html: bytes.toString("utf8") } : {}),
      };
    });
    return { ...concept, url, markdownUrl: url + "index.md", pieces };
  });
  const approved = concepts.find(concept => concept.status === "approved")?.id ?? null;
  if (concepts.length && !approved && manifest.version) catalog.warnings.push("src/concepts: this version has concepts but no approved direction");
  const document = {
    schemaVersion: 1, system: { id: manifest.systemId, name: manifest.name, version: manifest.version },
    url: basePrefix + "/concepts.json", base: null, usage: CONCEPT_USAGE, count: concepts.length, approved, concepts,
  };
  checkCatalogSize(document);
  return { document, warnings: catalog.warnings, warningFindings: catalog.warningFindings, base, basePrefix, entry, machine, files: catalog.files };
}

const grouped = value => value.toLocaleString("en-US");

// Measured as extract writes the file, so check refuses what validation and
// publication would refuse later, naming the concepts that fill it.
function checkCatalogSize(document) {
  const size = Buffer.byteLength(`${JSON.stringify(document, null, 2)}\n`);
  if (size <= MAX_CONCEPTS_DOCUMENT_BYTES) return;
  const embedded = document.concepts
    .map(concept => ({ id: concept.id, bytes: concept.pieces.reduce((sum, piece) => sum + (piece.html === undefined ? 0 : Buffer.byteLength(JSON.stringify(piece.html))), 0) }))
    .filter(entry => entry.bytes)
    .sort((a, b) => b.bytes - a.bytes || a.id.localeCompare(b.id, "en"));
  throw new Error([
    `src/concepts: concepts.json would be ${grouped(size)} bytes, over its ${grouped(MAX_CONCEPTS_DOCUMENT_BYTES)}-byte limit. It embeds every HTML piece:`,
    ...embedded.map(entry => `- ${entry.id}: ${grouped(entry.bytes)} bytes of embedded HTML`),
    "Use fewer or smaller HTML pieces: show a page as an image, or remove a direction you no longer need (archived directions are still published).",
  ].join("\n"));
}

function markdownMirror(concept) {
  const palette = [
    ...Object.entries(concept.colors?.roles ?? {}).map(([name, hex]) => ({ name, hex })),
    ...(concept.colors?.palette ?? []),
  ];
  // Concept text may come from a generator fed by customer input: every
  // field stays on its line and cannot add Markdown structure or links.
  const md = markdownInline;
  return [
    `# ${md(concept.title)}`, "", md(concept.summary), "",
    `Status: ${concept.status}${concept.decided ? " · " + concept.decided : ""}`, "", CONCEPT_USAGE, "",
    // Relative to the mirror at concepts/<id>/index.md, so the links hold under any published prefix.
    ...concept.pieces.map(piece => `- ${kinds[piece.kind]}: [${md(piece.alt ?? piece.label ?? piece.file)}](pieces/${encoded(piece.file)})`),
    "", ...palette.map(({name, hex}) => `- ${md(name)}: ${hex}`),
    ...Object.entries(concept.fonts ?? {}).map(([role, font]) => `- ${role}: ${md(font.family)} (${font.weight})`),
    ...(concept.voice?.length ? [`Voice: ${concept.voice.map(md).join(", ")}`] : []),
  ].join("\n").trimEnd() + "\n";
}

const directoryMarker = CONCEPTS_DIRECTORY_MARKER;

// `stylesheets` are artifact-relative paths; each page links them relative to itself.
async function writeSection(directory, section, stylesheets) {
  const { document, base, machine } = section;
  // A page in concepts/ (the directory) or concepts/<id>/ (a direction).
  const page = (title, id, body) => {
    const pageDirectory = path.posix.join(base, "concepts", ...(id ? [id] : []));
    const root = id ? "../.." : "..";
    // The configured entry is a file (guide/brand.html), not always its directory's index.
    const home = escapeHtml(`${root}/${encoded(path.posix.basename(section.entry))}`);
    return toolkitPage({
      title: escapeHtml(title + " · " + document.system.name), basePrefix: root, agentPointers: machine,
      stylesheets: stylesheets.map(({ file, suffix }) => path.posix.relative(pageDirectory, file) + suffix),
      directoryStylesheet: `${root}/concepts/_directory.css`, bodyClass: "timds-design-directory",
      body: [
        `<header class="td-directory-bar"><a class="td-directory-brand" href="${home}">${escapeHtml(document.system.name)}</a><a class="td-directory-back" href="${home}">Back to design system</a></header>`,
        `<main class="td-directory-main">${body}</main>`,
      ],
    });
  };
  const cards = document.concepts.map(entry => conceptCard(entry, "..")).join("\n");
  const empty = "<p>No concepts yet. Run <code>timds concepts add PATH</code> to add a direction.</p>";
  await fs.writeFile(path.join(directory, "index.html"), page("Concepts", null, directoryMarker + "<h1>Concepts</h1>" + (cards || empty)));
  await fs.copyFile(new URL("../templates/designs-directory.css", import.meta.url), path.join(directory, "_directory.css"));
  for (const concept of document.concepts) {
    const folder = path.join(directory, concept.id);
    for (const [file, bytes] of section.files.get(concept.id)) {
      const output = path.join(folder, "pieces", file);
      await fs.mkdir(path.dirname(output), { recursive: true });
      await fs.writeFile(output, bytes);
    }
    await fs.writeFile(path.join(folder, "index.html"), page(concept.title, concept.id, conceptDetail(concept, "../..")));
    await fs.writeFile(path.join(folder, "index.md"), markdownMirror(concept));
  }
}

export async function buildConcepts(root, { manifest = null } = {}) {
  const section = await prepareSection(root, manifest);
  const { document, warnings, warningFindings, base } = section;
  let parent = root;
  for (const part of ["dist", ...base.split("/").filter(part => part !== ".")]) {
    parent = path.join(parent, part);
    const stat = await optionalStat(parent);
    if (stat && !stat.isDirectory()) throw new Error(parent + " must be a real directory");
  }
  const directory = path.join(parent, "concepts");
  const existing = await optionalStat(directory);
  const generated = existing?.isDirectory() && await isGeneratedConceptsDirectory(directory);
  // A system without concepts keeps its own concepts/ output; only a section
  // TimDS rendered earlier is removed.
  if (!document) {
    if (generated) await fs.rm(directory, { recursive: true });
    return { document, warnings, ...(warningFindings.length ? { warningFindings } : {}) };
  }
  if (existing && !generated) throw new Error(directory + " is reserved for concepts and already contains workspace output");
  const entryHtml = await fs.readFile(path.join(root, "dist", section.entry), "utf8").catch(error => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const stylesheets = stylesheetReferences(entryHtml).links.map(href => {
    const [, target, suffix] = href.match(/^([^?#]*)(.*)$/s);
    return { file: path.posix.normalize(target.startsWith("/") ? target.slice(1) : path.posix.join(base, target)), suffix };
  });
  await fs.mkdir(parent, { recursive: true });
  const stage = await fs.mkdtemp(path.join(parent, ".timds-concepts-"));
  try {
    await writeSection(stage, section, stylesheets);
    if (existing) await fs.rm(directory, { recursive: true });
    await fs.rename(stage, directory);
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
  return { document, warnings, ...(warningFindings.length ? { warningFindings } : {}) };
}

export async function readConceptsDocument(root, manifest = null) {
  const { document, warnings, warningFindings } = await prepareSection(root, manifest);
  return { document, warnings, ...(warningFindings.length ? { warningFindings } : {}) };
}
