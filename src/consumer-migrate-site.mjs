// Move one selected legacy website, preserving its existing runtime and database.
// Only toolkit code reads the site. Never import a workspace's Astro configuration.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { applyWritesWithRollback, EMDASH_RECORD_PATH } from "./consumer-scaffold.mjs";
import { resolveWorkspaceRoot, selectWorkspaceDesign, readWorkspaceSectionDeclaration } from "./consumer-scaffold-workspace.mjs";
import { validateConsumerManifest } from "./consumer.mjs";
import { migrationGuidance } from "./consumer-migrate-guidance.mjs";
import { htmlTags, renderWorkspaceDesign } from "../templates/emdash/site-workspace/src/integrations/design-system.mjs";
import { readSectionRouteFiles } from "../templates/emdash/site-workspace/src/integrations/section-routes.mjs";
import { readDivisionComposition } from "../templates/emdash/site-workspace/src/integrations/composition.mjs";

const HELP = `Usage: timds consumer migrate-site [--root PATH] [--site-url HTTPS_ORIGIN] [--apply]

Plan moving a workspace site's selected design into site/src/website/.
Run at the Design System root. Supply the public site origin to retarget
guidance links to public pages. Review external consumers and the plan first.
Only --apply writes files. No dependency, database or deployment changes.`;
const RENDERER = "src/integrations/design-system.mjs";
const WEBSITE = "src/website";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const stat = (file) => fs.lstat(file).catch((error) => {
  if (error.code !== "ENOENT") throw error;
  return null;
});

async function regular(root, relative, directory = false) {
  let file = root;
  const parts = relative.split("/");
  for (const [index, part] of parts.entries()) {
    if (!part || part === "." || part === ".." || /[\\\0]/.test(part)) throw new Error("Invalid workspace path.");
    file = path.join(file, part);
    const info = await stat(file);
    if (directory || index < parts.length - 1 ? !info?.isDirectory() : !info?.isFile() || info.nlink !== 1) {
      throw new Error(`Expected a regular ${directory ? "directory" : "file"} at ${relative} without links.`);
    }
  }
  return file;
}

async function filesIn(root, relative) {
  const files = [];
  for (const entry of await fs.readdir(await regular(root, relative, true), { withFileTypes: true })) {
    const file = `${relative}/${entry.name}`;
    if (entry.isDirectory()) files.push(...await filesIn(root, file));
    else if (entry.isFile()) files.push(file);
    else throw new Error(`Resolve the link or special file at ${file} before migrating.`);
  }
  return files;
}

// Older templates have different handling of forms, sections, discovery and
// tracking. Redirect their existing file reads in place. Refuse an unfamiliar
// lookup, including a commented-out or duplicated reader.
async function redirectReader(text, template) {
  const { default: ts } = await import("typescript");
  const parse = (source) => {
    const file = ts.createSourceFile(RENDERER, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    if (file.parseDiagnostics.length) throw new Error(`Could not parse ${RENDERER}.`);
    return file;
  };
  const source = parse(text);
  const edits = [];
  const incompatible = () => { throw new Error(`Unrecognized website reader in ${RENDERER}. Review its page, layout and division lookups manually.`); };
  const replace = (before, after) => {
    const start = text.indexOf(before);
    if (start < 0 || text.indexOf(before, start + 1) !== -1) incompatible();
    edits.push({ start, end: start + before.length, after });
  };
  const reader = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "renderWorkspaceDesign");
  const original = 'const directory = path.join(systemRoot, "src", "designs", designId);';
  if (!reader?.body?.statements.some((node) => node.getText(source) === original)) incompatible();
  replace(original, 'const directory = path.join(systemRoot, "site", "src", "website");');
  replace('source: `src/designs/${designId}/pages/${relative}`', 'source: `site/src/website/pages/${relative}`');
  if (template === 3) {
    replace('const designDirectory = path.join(systemRoot, "src", "designs", design);', 'const designDirectory = path.join(siteRoot, "src", "website");');
  } else {
    replace('function divisionStyles(systemRoot, { design },', 'function divisionStyles(systemRoot, { design, mainDesign },');
    replace('const directory = `src/designs/${design}`;', 'const directory = design === mainDesign ? "site/src/website" : `src/designs/${design}`;');
    replace("const styles = divisionStyles(systemRoot, division", "const styles = divisionStyles(systemRoot, { ...division, mainDesign: main.design.id }");
    if (!text.includes('path.join(siteRoot, "src")')) {
      replace('const watchedDirectories = [systemDesigns,', 'const watchedDirectories = [path.join(siteRoot, "src/website"), systemDesigns,');
    }
  }
  for (const { start, end, after } of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, start) + after + text.slice(end);
  text = text.replace("src/designs/${designId}/design.json", "site/src/website/design.json");
  parse(text);
  return text;
}

// Rewrite only real anchors to routes the site serves. Leave scripts, example
// markup, unrelated designs, fragments and query strings alone.
async function guidanceLinks(root, id, routes, origin, last, designFiles) {
  const writes = [], unresolved = [];
  const guidance = await stat(path.join(root, "src/pages")) ? await filesIn(root, "src/pages") : [];
  for (const file of [...guidance, ...designFiles]) {
    if (!file.endsWith(".html")) continue;
    const before = await fs.readFile(await regular(root, file), "utf8");
    let content = before;
    for (const tag of htmlTags(before).reverse()) {
      if (tag.type !== "start" || tag.name !== "a") continue;
      const href = tag.attributes.find(({ name }) => name === "href");
      if (!href) continue;
      const [address] = href.value.split(/[?#]/, 1);
      const prefix = `/designs/${id}`;
      const directory = last && /^\/designs\/?$/.test(address);
      if (!directory && address !== prefix && !address.startsWith(prefix + "/")) continue;
      const suffix = directory ? "/" : address.slice(prefix.length) || "/";
      if (!origin || !routes.has(suffix.replace(/\/+$/, "") || "/")) { unresolved.push(file); continue; }
      content = content.slice(0, href.valueStart) + origin + suffix + content.slice(href.valueStart + address.length);
    }
    if (before !== content) writes.push({ path: file, content });
  }
  return { writes, unresolved: [...new Set(unresolved)] };
}

function pageOutput(root, options) {
  const { pages, shell } = renderWorkspaceDesign(root, options);
  return { pages: pages.map(({ source, ...page }) => page), shell };
}

export async function runSiteMigration(args, { output }) {
  const { values } = parseArgs({ args, options: {
    root: { type: "string" }, "site-url": { type: "string" }, apply: { type: "boolean" }, help: { type: "boolean", short: "h" },
  } });
  if (values.help) return output(HELP);
  const origin = values["site-url"];
  if (origin !== undefined && (!origin.startsWith("https://") || new URL(origin).origin !== origin)) {
    throw new Error("Use the site's exact HTTPS origin with --site-url, without a path or trailing slash.");
  }
  const workspace = await resolveWorkspaceRoot(values.root);
  if (!workspace) throw new Error("Run migrate-site in a Design System workspace.");
  const { repoRoot, designSystemRoot: root, layout } = workspace;
  if (layout === "embedded" && root !== path.join(repoRoot, "design-system")) throw new Error("The embedded Design System directory cannot be a link.");
  const siteRoot = await regular(root, "site", true);
  const read = async (file) => fs.readFile(await regular(siteRoot, file), "utf8");
  const record = JSON.parse(await read(EMDASH_RECORD_PATH));
  const manifest = JSON.parse(await read("timds.consumer.json"));
  const system = JSON.parse(await fs.readFile(await regular(root, "timds.json"), "utf8"));
  const { designSystem } = validateConsumerManifest(manifest);
  if (record.mode !== "workspace" || !designSystem.workspace || designSystem.systemId !== system.systemId || manifest.apps.site?.cwd !== ".") {
    throw new Error("Expected a workspace EmDash site for this Design System.");
  }
  if (!Number.isInteger(record.template) || record.template < 3 || record.template > 15) throw new Error("Review this unsupported site template manually.");
  await regular(siteRoot, "src", true);
  await regular(siteRoot, "astro.config.mjs");
  await regular(siteRoot, "sections.json");
  if (record.template === 15 || record.website === WEBSITE) {
    const selected = await selectWorkspaceDesign({ siteRoot, designSystemRoot: root });
    if (!selected.entry.local) throw new Error("Incomplete site migration.");
    return output("This site already reads src/website/. Nothing changed.");
  }
  const target = path.join(siteRoot, WEBSITE);
  if (record.website !== undefined || await stat(target)) throw new Error("The site already declares or contains a website. Reconcile it before migrating.");
  const { sections, schemaVersion: sectionsContract } = await readWorkspaceSectionDeclaration(siteRoot);
  const designs = await regular(root, "src/designs", true);
  const allFiles = await filesIn(root, "src/designs");
  const { id, selectedBy } = await selectWorkspaceDesign({ siteRoot, designSystemRoot: root, sections });
  if (selectedBy !== "astro.config.mjs") throw new Error("Expected an explicit website selection in astro.config.mjs.");
  const from = `src/designs/${id}`;
  const source = await regular(root, from, true);
  const files = allFiles.filter((file) => file.startsWith(from + "/"));
  const renderer = await read(RENDERER);
  const redirected = await redirectReader(renderer, record.template);
  const warnings = [];
  if (record.files?.[RENDERER] !== sha(renderer)) {
    warnings.push("Customized renderer. Only the recognized website paths and style lookup will change. Review the diff.");
  } else record.files[RENDERER] = sha(redirected);
  const options = { design: id, sections, sectionsContract, ...readSectionRouteFiles(siteRoot) };
  const before = pageOutput(root, options);
  const routes = new Set(before.pages.map(({ route }) => route).filter((route) => route !== "/404"));
  // A reference can share its public address with a division's own page.
  const composition = readDivisionComposition(siteRoot, sections);
  for (const route of composition?.pages.keys() ?? []) routes.add(route);
  for (const section of sections) routes.add(section.prefix.slice(0, -1));
  const last = !(await fs.readdir(designs, { withFileTypes: true })).some((entry) => entry.isDirectory() && entry.name !== id);
  const links = await guidanceLinks(root, id, routes, origin, last, allFiles.filter((file) => !file.startsWith(from + "/")));
  record.website = WEBSITE;
  const app = manifest.apps.site;
  if (!app.designSurface.includes("src/website/**")) app.designSurface.push("src/website/**");
  for (const { preview } of Object.values(manifest.apps)) {
    if (!preview.designs) continue;
    for (const [route, pair] of Object.entries(preview.designs)) if (pair.startsWith(id + ":")) delete preview.designs[route];
    if (!Object.keys(preview.designs).length) delete preview.designs;
  }
  validateConsumerManifest(manifest);
  const notes = await migrationGuidance({ repoRoot, designSystemRoot: root, record, manifest, designId: id, regular, system });
  const prefix = layout === "embedded" ? "design-system/" : "";
  const writes = [
    ...notes.writes,
    ...links.writes.map((item) => ({ ...item, path: prefix + item.path })),
    { path: prefix + "site/" + RENDERER, content: redirected },
    { path: prefix + "site/timds.consumer.json", content: json(manifest) },
    { path: prefix + "site/" + EMDASH_RECORD_PATH, content: json(record) },
  ];
  output(`Move ${from}/ to site/${WEBSITE}/ (${files.length} files, ${before.pages.length} rendered pages including any 404).`);
  output(`Keep template ${record.template} and its dependencies, sections, form handlers and CMS content.`);
  for (const { path: file } of writes) output(`  Update ${file}`);
  for (const warning of [...warnings, ...notes.warnings]) output(`Review: ${warning}`);
  output("Check other products, sibling sites and bookmarks that depend on this design before publishing.");
  output("Review existing AGENTS.md and Use pages for any remaining instructions about the old source.");
  if (links.unresolved.length) {
    const message = `Resolve design links in ${links.unresolved.join(", ")}${origin ? " that have no public route" : " or supply --site-url for public routes"}.`;
    if (values.apply) throw new Error(message);
    output(message);
  }
  if (!values.apply) return output("Plan only. Rerun with --apply after review.");
  if (await stat(target)) throw new Error("Destination changed during migration.");
  await fs.rename(source, target);
  try {
    const after = pageOutput(root, { ...options, siteRoot });
    if (json(before) !== json(after)) throw new Error("Page or layout output changed during migration.");
    await applyWritesWithRollback(repoRoot, writes);
  } catch (error) {
    await fs.rename(target, source);
    throw error;
  }
  // An empty designs directory produces different output than a fresh checkout.
  if (last) await fs.rmdir(designs).catch((error) => {
    if (error.code !== "ENOTEMPTY") output("Review the empty src/designs directory before checking the system.");
  });
  output("Moved the website and verified rendered pages and layout. Review the diff and check both builds before publishing.");
}
