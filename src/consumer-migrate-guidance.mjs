// Only refresh instructions the scaffold recorded and the owner left intact.
// Resolve paths from the package's known templates, never from record keys.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { consumerDefaultBranch, consumerSkillFiles } from "./consumer-init.mjs";
import { EMDASH_TEMPLATES_ROOT } from "./consumer-scaffold.mjs";
import { agentsSection, renderWorkspaceSection, WORKSPACE_AGENTS_MARKER, WORKSPACE_TEMPLATE_DIRECTORY } from "./consumer-scaffold-workspace.mjs";

const sha = (content) => createHash("sha256").update(content).digest("hex");

export async function migrationGuidance({ repoRoot, designSystemRoot, record, manifest, designId, regular, system }) {
  const writes = [], warnings = [];
  const prefix = designSystemRoot === repoRoot ? "" : "design-system/";
  const siteFolder = prefix + "site";
  const installation = await regular(designSystemRoot, ".timds/installation.json").catch(() => null);
  const binary = installation && JSON.parse(await fs.readFile(installation, "utf8")).mode === "binary";
  const siteCheck = `${binary ? "timds-cli" : "npm run timds --"} consumer check --root ${siteFolder}`;

  async function refresh(file, hashes, key, content, marker) {
    const expected = hashes?.[key];
    const skip = (reason) => warnings.push(`${file} ${reason}. Update the page guidance manually.`);
    if (!expected) return skip("has no recorded scaffold hash");
    const source = await regular(repoRoot, file).catch(() => null);
    if (!source) return skip("is missing or linked");
    const bytes = await fs.readFile(source);
    const text = bytes.toString("utf8");
    if (!bytes.equals(Buffer.from(text))) return skip("is not UTF-8");
    let before = text;
    if (marker) {
      const start = `<!-- ${marker} -->`, end = `<!-- /${marker} -->`;
      before = agentsSection(text, marker);
      if (!before?.includes(end) || text.indexOf(start) !== text.lastIndexOf(start) || text.indexOf(end) !== text.lastIndexOf(end)) {
        return skip("has no unique marked Website section");
      }
    }
    if (sha(before) !== expected) return skip("has customized guidance");
    if (before === content) return;
    writes.push({ path: file, content: marker ? text.replace(before, () => content) : content });
    hashes[key] = sha(content);
  }

  const defaultBranch = await consumerDefaultBranch(repoRoot);
  const skills = await consumerSkillFiles(manifest, { siteFolder, defaultBranch, ...(binary ? { mode: "binary" } : {}) });
  for (const { path: file, content } of skills) await refresh(file, record.workspaceFiles, file, content);

  const agents = prefix + "AGENTS.md";
  const section = record.workspaceSections?.[agents];
  const rendered = await renderWorkspaceSection({ repoRoot, designSystemRoot, templatesRoot: EMDASH_TEMPLATES_ROOT, designId, siteCheck });
  await refresh(agents, section?.marker === WORKSPACE_AGENTS_MARKER ? section : null, "sha256", rendered, WORKSPACE_AGENTS_MARKER);

  for (const file of ["AGENTS.md", "DESIGN_SYSTEM.md"]) {
    const template = await fs.readFile(path.join(EMDASH_TEMPLATES_ROOT, WORKSPACE_TEMPLATE_DIRECTORY, file), "utf8");
    const content = template
      .replaceAll("__SYSTEM_ID__", () => system.systemId)
      .replaceAll("__SYSTEM_NAME__", () => String(system.name || system.systemId).replace(/\s+/g, " "))
      .replaceAll("__DESIGN_ID__", () => designId)
      .replaceAll("__SITE_CHECK__", () => siteCheck);
    await refresh(`${siteFolder}/${file}`, record.files, file, content);
  }
  return { writes, warnings };
}
