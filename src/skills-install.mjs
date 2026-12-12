// `timds skills install`: put the toolkit's bundled agent skills where the
// designer's agent reads them.
//
// Designers contribute to a Design System through Studio and this CLI, with
// an AI agent running the CLI on their behalf. The agent learns the workflow
// from skills, so this command copies the designer skills out of the
// installed package into the agent skill directories of the current folder
// (`.agents/skills/`, `.claude/skills/`, `.cursor/skills/`) or, with
// `--global`, of the home folder. With `--portal-url` and `--system-id` it
// also renders the hosted skill (`skills/timds-hosted-design-system`) for that
// system, filling the same placeholders the host fills when Studio serves the
// skill (`hostedSkillPlaceholders`); without them the system-independent
// skills are installed and the output says so. The consumer skills belong to
// `timds consumer init` and are never installed here.
//
// Every written file's sha256 is recorded in `.timds/skills.json` beside the
// destinations (or `$XDG_CONFIG_HOME/timds/skills.json`, default
// `~/.config/timds/skills.json`, for `--global`), the way consumer init
// records its managed files, so a rerun at `@latest` refreshes files nobody
// edited, keeps a person's edits (reported, replaced only with `--force`),
// re-renders the hosted skills recorded here, and removes files a newer
// release no longer ships when they are unmodified. A destination that is a
// link to another destination (a repository's `.claude/skills ->
// ../.agents/skills`) is written once.
//
// Boundary: this command never runs inside a Design System or consumer
// repository, whose skills `timds init`/`upgrade` manage by their own record,
// nor inside a hosted session workspace, where the files would be submitted
// with the system. It writes only under the skill directories and the record.

import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { terminalText } from "./hosted-site.mjs";
import { hostedCliCommand, isBinaryRuntime } from "./executable.mjs";
import { renderBinaryInstructions } from "./binary-installation.mjs";
import { runtimeIdentity } from "./runtime.mjs";
import { installableSkillNames } from "./skill-names.mjs";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The agent skill directories, relative to the folder (or home) they are installed under. */
export const SKILL_DIRECTORIES = Object.freeze([".agents/skills", ".claude/skills", ".cursor/skills"]);
/** The system-independent designer skills `skills install` copies as they ship. */
export const INSTALLABLE_SKILL_NAMES = installableSkillNames;
/** The template folder of the hosted skill, rendered per system under `hostedSkillName`. */
export const HOSTED_SKILL_TEMPLATE = "timds-hosted-design-system";
/** The placeholders the hosted skill template may carry; the host's fill and this one supply exactly these. */
export const hostedSkillPlaceholders = Object.freeze(["__SKILL_NAME__", "__SYSTEM_NAME__", "__SYSTEM_ID__", "__HOST_ORIGIN__", "__STUDIO_URL__"]);
export const SKILLS_RECORD_FILE = ".timds/skills.json";
export const SKILLS_HELP = "Usage: timds skills install [--root PATH | --global] [--portal-url URL --system-id ID [--system-name NAME] [--studio-url URL]] [--force]";

const sha256 = (content) => createHash("sha256").update(content).digest("hex");

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function exists(filePath) {
  try {
    await fs.lstat(filePath);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function writeFile(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, "utf8");
}

/** `0.1.9` is older than `0.1.10`: compare release numbers, not strings. */
function olderRelease(installed, current) {
  const a = installed.split(".").map(Number), b = current.split(".").map(Number);
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index] < b[index];
  }
  return false;
}

const releaseVersion = value => typeof value === "string" && /^\d+\.\d+\.\d+$/u.test(value) && value.split(".").every(part => Number.isSafeInteger(Number(part)));
const RECORD_LIMIT = 1024 * 1024;

// An explicitly configured XDG directory can be outside home. Its timds/
// subtree is the record boundary in that case; the skills still live in home.
function recordBoundary({ base, file, global }) {
  return global && !within(base, file) ? path.dirname(path.dirname(file)) : base;
}

/** The first record owns the scope, including when that record cannot safely be read. */
async function staleSkillsRecord({ root, homeDirectory, env, version }) {
  const candidates = [];
  for (let directory = path.resolve(root); ; directory = path.dirname(directory)) {
    candidates.push({ base: directory, file: path.join(directory, SKILLS_RECORD_FILE), global: false });
    if (path.dirname(directory) === directory) break;
  }
  candidates.push({ base: path.resolve(homeDirectory), file: globalSkillsRecordPath({ homeDirectory, env }), global: true });
  for (const candidate of candidates) {
    try {
      if (!await exists(candidate.file)) continue;
      const { record } = await readBoundedRecord(candidate);
      if (!releaseVersion(record.version)) return candidate;
      return olderRelease(record.version, version) ? { ...candidate, version: record.version } : null;
    } catch {
      return candidate;
    }
  }
  return null;
}

async function openRegularFile(file) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error(`${file} must be a regular file`);
    return { handle, stat };
  } catch (error) {
    await handle.close();
    throw error;
  }
}

async function confinedRecordPath(candidate) {
  const boundary = recordBoundary(candidate);
  const realBase = await fs.realpath(boundary);
  const real = await assertConfined(realBase, candidate.file);
  if (real !== path.resolve(realBase, path.relative(boundary, candidate.file))) throw new Error("The skills record directory is redirected");
  return real;
}

async function readBoundedRecord(candidate) {
  const target = await confinedRecordPath(candidate);
  const { handle, stat } = await openRegularFile(target);
  try {
    if (stat.size > RECORD_LIMIT) throw new Error("Skills record exceeds 1 MiB");
    const buffer = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size) throw new Error("Skills record changed while reading");
    return { record: parseRecord(buffer.toString("utf8", 0, offset), target), target, digest: sha256(buffer.subarray(0, offset)) };
  } finally {
    await handle.close();
  }
}

const displayBase = base => terminalText(base).replace(/[\t\n\u2028\u2029]/gu, " ");
function suggestion(stale, version) {
  const reason = stale.version ? `are from ${stale.version}; this is ${version}` : "could not be read safely";
  return `TimDS skills under ${displayBase(stale.base)} ${reason}. Run ${isBinaryRuntime() ? "timds-cli" : "timds"} skills install${stale.global ? " --global" : ""} there to refresh them (your edits are kept).`;
}

/**
 * One line when the nearest skills record (this folder, then its ancestors,
 * then the home folder's global record) was written by an older release than
 * the one running; null when it is current or there is none.
 */
export async function staleSkillsNotice({ root = process.cwd(), homeDirectory = os.homedir(), env = process.env, version = runtimeIdentity.version } = {}) {
  const stale = await staleSkillsRecord({ root, homeDirectory, env, version });
  return stale ? suggestion(stale, version) : null;
}

/** `TIMDS_SKILLS_REFRESH=off` (or `0`, `false`) keeps hosted commands from rewriting installed skills. */
export function skillsRefreshDisabled(env = process.env) {
  return ["off", "0", "false"].includes(String(env.TIMDS_SKILLS_REFRESH ?? "").trim().toLowerCase());
}

/**
 * Hosted CLI commands call this after their own work so installed skills do
 * not fall behind the CLI, which always runs at @latest. When the nearest
 * record is older than the running release it reruns the install for that
 * record's base and scope (no new system, no --force: recorded systems are
 * re-rendered and a person's edits are kept) and returns one line saying so.
 * The install runs confined (see `installSkills`): the record may come from a
 * folder someone else authored, so it never writes or removes through a link
 * out of the base, never runs inside or below a Design System, consumer or
 * session folder, and refuses recorded systems whose text is unsafe to render.
 * Opted out, or when the refresh fails or refuses for any reason, nothing more
 * is written and the line is the rerun suggestion instead. Null
 * when the skills are current or there are none. Never throws.
 */
export async function refreshStaleSkills({ root = process.cwd(), homeDirectory = os.homedir(), env = process.env, version = runtimeIdentity.version } = {}) {
  const stale = await staleSkillsRecord({ root, homeDirectory, env, version }).catch(() => null);
  if (!stale) return null;
  if (!stale.version || skillsRefreshDisabled(env)) return suggestion(stale, version);
  try {
    const result = await installSkills(stale.global ? { global: true, homeDirectory: stale.base, env, confined: true } : { root: stale.base, homeDirectory, env, confined: true });
    if (!result) return null;
    return `Refreshed TimDS skills under ${displayBase(stale.base)} from ${stale.version} to ${result.installation.version} (your edits are kept).`;
  } catch {
    return suggestion(stale, version);
  }
}

/** The record file for `--global`, beside the credentials file. */
export function globalSkillsRecordPath({ homeDirectory = os.homedir(), env = process.env } = {}) {
  const configRoot = String(env.XDG_CONFIG_HOME || "").trim() ? path.resolve(env.XDG_CONFIG_HOME) : path.join(homeDirectory, ".config");
  return path.join(configRoot, "timds", "skills.json");
}

/** `example/core` becomes the skill folder `timds-core`, the name the host gives the same skill. */
export function hostedSkillName(systemId) {
  const folder = String(systemId || "").split("/").pop().replace(/[^a-z0-9-]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return `timds-${folder || "design-system"}`;
}

function hostOrigin(portalUrl) {
  let url;
  try {
    url = new URL(String(portalUrl));
  } catch {
    throw new Error(`--portal-url ${portalUrl} is not a valid URL`);
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("--portal-url must use HTTP or HTTPS");
  return url.origin;
}

function validateSystemId(systemId) {
  const value = String(systemId || "").trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]{1,159}$/.test(value)) throw new Error(`--system-id ${systemId} must be a Design System id such as client/core`);
  return value;
}

/** Normalize one hosted system the skill is rendered for; Studio defaults to the host's `/studio/`. */
export function hostedSkillSystem({ portalUrl, systemId, systemName = null, studioUrl = null }) {
  const origin = hostOrigin(portalUrl);
  const id = validateSystemId(systemId);
  const studio = studioUrl ? new URL(String(studioUrl)).href : new URL("/studio/", `${origin}/`).href;
  // This value also appears in folded YAML and a Markdown heading.
  const name = String(systemName || "").replace(/[\s\u0000-\u001f\u007f-\u009f]+/gu, " ").trim();
  return { portalUrl: origin, systemId: id, systemName: name || id, studioUrl: studio, skill: hostedSkillName(id) };
}

/** Every file under `skills/<name>` in the package as `{ relative, content }`, sorted. */
async function bundledSkillFiles(name, { binary = isBinaryRuntime() } = {}) {
  const skillRoot = path.join(packageRoot, "skills", name);
  const files = [];
  async function walk(directory) {
    for (const entry of (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(absolute);
      else if (entry.isFile()) files.push({ relative: path.relative(skillRoot, absolute).split(path.sep).join("/"), content: await fs.readFile(absolute, "utf8") });
    }
  }
  await walk(skillRoot);
  return binary ? files.map(file => ({...file, content: renderBinaryInstructions(file.content)})) : files;
}

/**
 * The hosted skill's files rendered for one system: `[{ relative, content }]`
 * under the folder `system.skill`. Refuses a template placeholder this fill
 * does not know, so the template and the host's fill stay in step.
 */
export async function renderHostedSkillFiles(system, options) {
  const resolved = hostedSkillSystem(system);
  const values = {
    __SKILL_NAME__: resolved.skill,
    __SYSTEM_NAME__: resolved.systemName,
    __SYSTEM_ID__: resolved.systemId,
    __HOST_ORIGIN__: resolved.portalUrl,
    __STUDIO_URL__: resolved.studioUrl,
  };
  return (await bundledSkillFiles(HOSTED_SKILL_TEMPLATE, options)).map((file) => ({
    relative: file.relative,
    // Escape double-quoted shell arguments without changing the name in prose or YAML.
    content: file.content.replace(/(--[a-z-]+ ")?(__[A-Z_]+__)/g, (_, argument, placeholder) => {
      if (!(placeholder in values)) throw new Error(`Unfilled hosted skill placeholder ${placeholder} in skills/${HOSTED_SKILL_TEMPLATE}/${file.relative}`);
      return argument ? argument + values[placeholder].replace(/["$`\\]/g, "\\$&") : values[placeholder];
    }),
  }));
}

/** Every skill folder to install, as `{ skill, files }`: the shipped designer skills, then one hosted skill per system. */
export async function installableSkills(systems = []) {
  const skills = [];
  for (const name of INSTALLABLE_SKILL_NAMES) skills.push({ skill: name, files: await bundledSkillFiles(name) });
  for (const system of systems) {
    if (INSTALLABLE_SKILL_NAMES.includes(system.skill)) throw new Error(`Hosted skill ${system.skill} collides with a bundled toolkit skill`);
    skills.push({ skill: system.skill, files: await renderHostedSkillFiles(system) });
  }
  return skills;
}

/**
 * The skill directories under `base` with duplicates folded: a directory that
 * already resolves to another listed one (a link) is reported, not written.
 */
async function resolveDestinations(base) {
  const destinations = [];
  const seen = new Map();
  for (const relative of SKILL_DIRECTORIES) {
    const absolute = path.join(base, ...relative.split("/"));
    let real = absolute;
    try {
      real = await fs.realpath(absolute);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const duplicateOf = seen.get(real);
    if (duplicateOf) destinations.push({ relative, absolute, linkedTo: duplicateOf });
    else {
      seen.set(real, relative);
      destinations.push({ relative, absolute });
    }
  }
  return destinations;
}

/** Refuse the folders whose skills another TimDS record owns, or that a session would submit. */
async function refuseManagedFolder(base) {
  const cli = isBinaryRuntime() ? "timds-cli" : "timds";
  const command = `${cli} skills install`;
  if (await exists(path.join(base, ".timds", "session.json")) || await exists(path.join(base, ".timds", "start.json"))) {
    throw new Error(`${base} is a hosted TimDS session workspace; skills installed here would be submitted with the design system.\nRun ${command} from the folder your agent works in (for example --root ..), or with --global.`);
  }
  if (await exists(path.join(base, "timds.json")) || await exists(path.join(base, "design-system", "timds.json")) || await exists(path.join(base, ".timds", "installation.json"))) {
    throw new Error(`${base} is a TimDS Design System repository; its skills are installed by ${cli} init and refreshed by ${cli} upgrade.\nRun ${command} from another folder, or with --global.`);
  }
  if (await exists(path.join(base, "timds.consumer.json"))) {
    throw new Error(`${base} is a TimDS consumer repository; its skills are installed by ${cli} consumer init and refreshed by ${cli} upgrade.\nRun ${command} from another folder, or with --global.`);
  }
}

/** True when `target` is `base` or below it. */
function within(base, target) {
  const relative = path.relative(base, target);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

/** Resolve even a missing path through its existing directories; reject dangling links. */
async function physicalPath(target) {
  try {
    return await fs.realpath(target);
  } catch (error) {
    if (error.code !== "ENOENT" || await exists(target)) throw error;
    return path.join(await physicalPath(path.dirname(target)), path.basename(target));
  }
}

async function assertConfined(realBase, target, { directory = false } = {}) {
  const stat = await fs.lstat(target).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (stat && !(directory ? stat.isDirectory() || stat.isSymbolicLink() : stat.isFile())) throw new Error(`Invalid skill installation path: ${target}`);
  const real = await physicalPath(target);
  if (!within(realBase, real)) throw new Error(`${target} leads outside ${realBase}`);
  if (stat && directory && !(await fs.stat(real)).isDirectory()) throw new Error(`${target} is not a folder`);
  return real;
}

/** Recorded system text that is placed in rendered skills (and inside a quoted shell command) must be plain. */
function assertPlainSystem(system) {
  const unsafe = /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069`$\\]/u;
  if (typeof system.systemId !== "string" || typeof system.portalUrl !== "string" || !system.portalUrl) throw new Error("A recorded system lacks its id or portal");
  if (validateSystemId(system.systemId) !== system.systemId) throw new Error("A recorded system's systemId is unsafe to render");
  // Quotation marks in a display name are escaped in the install command.
  if (system.systemName != null && (typeof system.systemName !== "string" || unsafe.test(system.systemName))) throw new Error("A recorded system's systemName is unsafe to render");
  for (const field of ["portalUrl", "studioUrl"]) {
    if (system[field] == null) continue;
    if (typeof system[field] !== "string") throw new Error(`A recorded system's ${field} is not a URL`);
    const url = new URL(system[field]);
    const rendered = field === "portalUrl" ? url.origin : url.href;
    // These values appear inside double-quoted arguments in the hosted skill.
    if (!["http:", "https:"].includes(url.protocol) || unsafe.test(rendered) || rendered.includes('"')) throw new Error(`A recorded system's ${field} is unsafe to render`);
  }
}

async function readRecord(recordPath) {
  const text = await readText(recordPath);
  return text === null ? null : parseRecord(text, recordPath);
}

function parseRecord(text, recordPath) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`${recordPath} is not valid JSON: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error(`${recordPath} must hold a JSON object`);
  return parsed;
}

function recordedSystems(record) {
  return Array.isArray(record?.systems) ? record.systems.filter((system) => system && typeof system === "object" && system.portalUrl && system.systemId) : [];
}

async function regularFileDigest(target) {
  let file;
  try {
    file = await openRegularFile(target);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const hash = createHash("sha256");
    if (file.stat.size) {
      const stream = file.handle.createReadStream({ autoClose: false, end: file.stat.size - 1 });
      for await (const chunk of stream) hash.update(chunk);
    }
    return hash.digest("hex");
  } finally {
    await file.handle.close();
  }
}

/**
 * Plan every write under `base` for `skills` into `destinations`, against the
 * recorded digests: `unchanged`, `created`, `refreshed` (the file still
 * matches a digest a previous install wrote), `kept` (edited by hand; `force`
 * turns it into `replaced`), and `removed` or `kept` for recorded files this
 * release no longer ships.
 */
async function planWrites(base, destinations, skills, recorded, force, realBase) {
  const active = destinations.filter(entry => !entry.linkedTo);
  const physicalDirectories = new Map();
  if (realBase) {
    const allowed = SKILL_DIRECTORIES.map(directory => path.join(realBase, directory));
    for (const destination of destinations) {
      const real = await assertConfined(realBase, destination.absolute, { directory: true });
      if (!allowed.includes(real)) throw new Error(`${destination.absolute} leads outside the skill directories`);
      physicalDirectories.set(destination.relative, real);
    }
  }
  // Every folder a confined run stages in: the parents of the managed files.
  const stagingParents = new Set();
  async function inspect(destination, relative) {
    const target = path.join(base, relative);
    if (!realBase) {
      const current = await readText(target);
      return { target, digest: current === null ? null : sha256(current) };
    }
    const expected = path.join(physicalDirectories.get(destination.relative), relative.slice(destination.relative.length + 1));
    if (await assertConfined(realBase, target) !== expected) throw new Error(`${relative} leads outside its skill folder`);
    stagingParents.add(path.dirname(expected));
    return { target: expected, digest: await regularFileDigest(expected) };
  }
  const changes = [];
  const statuses = [];
  const plannedNames = new Set();
  const pathKey = relative => relative.normalize("NFC").toLowerCase();
  for (const destination of active) {
    for (const { skill, files } of skills) {
      for (const file of files) {
        const relative = `${destination.relative}/${skill}/${file.relative}`;
        plannedNames.add(pathKey(relative));
        const existing = await inspect(destination, relative);
        const current = existing.digest;
        if (current === sha256(file.content)) {
          statuses.push({ path: relative, status: "unchanged" });
          continue;
        }
        if (current !== null && current !== recorded[relative]) {
          if (!force) {
            statuses.push({ path: relative, status: "kept" });
            continue;
          }
          statuses.push({ path: relative, status: "replaced" });
        } else statuses.push({ path: relative, status: current === null ? "created" : "refreshed" });
        changes.push({ ...existing, content: file.content });
      }
    }
  }
  for (const [relative, digest] of Object.entries(recorded)) {
    // A formerly independent directory may now alias another active one.
    // Its old records must never remove files through that alias.
    const destination = active.find(entry => relative.startsWith(`${entry.relative}/`));
    if (!destination || plannedNames.has(pathKey(relative))) continue;
    const components = relative.slice(destination.relative.length + 1).split("/");
    if (relative.includes("\\") || components.some(part => !part || part === "." || part === "..")) continue;
    if (realBase && !skills.some(skill => skill.skill === components[0])) continue;
    const existing = await inspect(destination, relative);
    const current = existing.digest;
    if (current === null) continue;
    const remove = force || current === digest;
    if (remove) changes.push(existing);
    statuses.push({ path: relative, status: remove ? "removed" : "kept" });
  }
  return { changes, statuses, stagingParents };
}

const STAGING_PREFIX = ".timds-skills-";

/**
 * A staging folder carries its installation's marker only while its contents
 * can be discarded. Once a live file may have changed, the original in its
 * staging folder may be the only recovery copy.
 */
async function removeAbandonedStaging(directories, marker, assertHeld) {
  for (const directory of directories) {
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^\.timds-skills-[A-Za-z0-9]{6}$/u.test(entry.name)) continue;
      const leftover = path.join(directory, entry.name);
      try {
        if (await physicalPath(leftover) !== leftover) continue;
        const staged = await fs.readdir(leftover, { withFileTypes: true });
        if (!staged.some(file => file.name === marker) ||
          staged.some(file => !file.isFile() || ![marker, "new", "original"].includes(file.name))) continue;
        assertHeld();
        for (const file of staged) {
          if (file.name !== marker) await fs.unlink(path.join(leftover, file.name));
        }
        await fs.unlink(path.join(leftover, marker));
        await fs.rmdir(leftover);
      } catch {
        // Left in place.
      }
    }
  }
}

/**
 * Stage changes on each destination filesystem. Renaming over an existing file
 * preserves any hard-linked copy elsewhere. Publish the record last and restore
 * earlier files if a later rename or removal fails.
 */
async function applyConfinedChanges(changes, marker, assertHeld) {
  const staged = [], applied = [], createdDirectories = new Set();
  const keepBackups = new Set();
  async function verifyTarget(change, digest) {
    assertHeld();
    if (await physicalPath(change.target) !== change.target || await regularFileDigest(change.target) !== digest) {
      throw new Error(`Skill installation path changed: ${change.target}`);
    }
  }
  try {
    for (const change of changes) {
      await verifyTarget(change, change.digest);
      const parent = path.dirname(change.target);
      const first = await fs.mkdir(parent, { recursive: true });
      if (first) {
        for (let directory = parent; within(first, directory); directory = path.dirname(directory)) createdDirectories.add(directory);
      }
      const temporary = await fs.mkdtemp(path.join(parent, STAGING_PREFIX));
      const entry = { ...change, temporary, incoming: path.join(temporary, "new"), backup: null };
      staged.push(entry);
      await fs.writeFile(path.join(temporary, marker), "", { flag: "wx" });
      const stat = await fs.lstat(entry.target).catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (stat) {
        if (!stat.isFile()) throw new Error(`${entry.target} must be a regular file`);
        entry.backup = path.join(temporary, "original");
        await fs.copyFile(entry.target, entry.backup, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
        if (await regularFileDigest(entry.backup) !== entry.digest) throw new Error(`Skill installation file changed: ${entry.target}`);
      }
      if (entry.content !== undefined) await fs.writeFile(entry.incoming, entry.content, { mode: stat?.mode, flag: "wx" });
    }
    for (const entry of staged) {
      await verifyTarget(entry, entry.digest);
      // Revoke cleanup permission before changing the live file, even if the
      // process stops before it can run rollback or tag a backup.
      await fs.unlink(path.join(entry.temporary, marker));
      if (entry.content === undefined) await fs.unlink(entry.target);
      else await fs.rename(entry.incoming, entry.target);
      applied.push(entry);
    }
  } catch (error) {
    for (const entry of applied.reverse()) {
      try {
        await verifyTarget(entry, entry.content === undefined ? null : sha256(entry.content));
        if (entry.backup) await fs.rename(entry.backup, entry.target);
        else await fs.rm(entry.target, { force: true });
      } catch {
        // Preserve the original and any concurrent edit if rollback cannot safely restore this file.
        keepBackups.add(entry.temporary);
      }
    }
    throw error;
  } finally {
    for (const { temporary } of staged) {
      if (!keepBackups.has(temporary) && await physicalPath(temporary) === temporary) await fs.rm(temporary, { recursive: true, force: true });
    }
    for (const directory of [...createdDirectories].sort((a, b) => b.length - a.length)) {
      if (await physicalPath(directory) !== directory) continue;
      try {
        await fs.rmdir(directory);
      } catch (error) {
        if (!["ENOTEMPTY", "EEXIST", "ENOENT"].includes(error.code)) throw error;
      }
    }
  }
}

// Manual installs have always followed an explicitly linked record, including
// a link to a not-yet-created file in an existing configuration directory.
async function manualRecordPath(file) {
  try {
    return await fs.realpath(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    if (await exists(file)) {
      return manualRecordPath(path.resolve(path.dirname(file), await fs.readlink(file)));
    }
    return path.join(await fs.realpath(path.dirname(file)), path.basename(file));
  }
}

async function writeRecordAtomically(target, content) {
  const stat = await fs.stat(target).catch(error => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const temporary = `${target}.${randomUUID()}.tmp`;
  const handle = await fs.open(temporary, "wx", stat?.mode);
  try {
    try {
      await handle.writeFile(content);
      if (stat) await handle.chmod(stat.mode & 0o777);
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

/**
 * Install the designer skills under `root` (or the home folder with
 * `global`), rendering the hosted skill for `portalUrl` + `systemId` when
 * given and for every system a previous install recorded here. Returns the
 * base, the destinations, the systems, every file's status, and the record.
 */
export async function installSkills({ root = process.cwd(), global = false, force = false, portalUrl = null, systemId = null, systemName = null, studioUrl = null, homeDirectory = os.homedir(), env = process.env, recordPath = null, output = () => {}, confined = false } = {}) {
  if (Boolean(portalUrl) !== Boolean(systemId)) throw new Error(`--portal-url and --system-id go together: both name the hosted design system the skill is rendered for.\n${SKILLS_HELP}`);
  if ((systemName || studioUrl) && !systemId) throw new Error(`--system-name and --studio-url apply with --portal-url and --system-id\n${SKILLS_HELP}`);
  const base = global ? path.resolve(homeDirectory) : path.resolve(root);
  const realBase = confined ? await fs.realpath(base) : null;
  const record = global ? globalSkillsRecordPath({ homeDirectory: base, env }) : path.join(base, SKILLS_RECORD_FILE);
  const recordFile = recordPath ? path.resolve(recordPath) : record;
  const candidate = { base, global, file: recordFile };
  let lockTarget = recordFile;
  if (confined) {
    lockTarget = await confinedRecordPath(candidate);
    const checked = new Set();
    for (let directory of [base, realBase, path.dirname(lockTarget)]) {
      while (!checked.has(directory)) {
        checked.add(directory);
        await refuseManagedFolder(directory);
        directory = path.dirname(directory);
      }
    }
  } else {
    if (!global) await refuseManagedFolder(base);
    await fs.mkdir(path.dirname(recordFile), { recursive: true });
    lockTarget = await manualRecordPath(recordFile);
  }

  // Re-read the record under the same lock for manual and automatic installs:
  // a slow hosted command must not undo a newer install or drop a newly added system.
  const { default: lockfile } = await import("proper-lockfile");
  let compromised = false;
  let release;
  try {
    release = await lockfile.lock(lockTarget, { realpath: false, retries: confined ? 0 : { retries: 5, minTimeout: 100 }, onCompromised: () => { compromised = true; } });
  } catch (error) {
    // Another command is installing or refreshing here right now: an automatic
    // refresh has nothing to add and nothing to say.
    if (confined && error.code === "ELOCKED") return null;
    throw error;
  }
  const assertHeld = () => { if (compromised) throw new Error("The skills installation lock was lost"); };
  try {
    const recordState = confined ? await readBoundedRecord(candidate) : null;
    const previous = confined ? recordState.record : await readRecord(lockTarget);
    if (confined && (!releaseVersion(previous.version) || !olderRelease(previous.version, runtimeIdentity.version))) return null;
    return await installFromRecord({ base, global, force, portalUrl, systemId, systemName, studioUrl, output, realBase, previous, recordFile, lockTarget, recordState, assertHeld });
  } finally {
    if (!compromised) await release();
  }
}

async function installFromRecord({ base, global, force, portalUrl, systemId, systemName, studioUrl, output, realBase, previous, recordFile, lockTarget, recordState, assertHeld }) {
  if (realBase) {
    if (previous.name !== runtimeIdentity.name || previous.schemaVersion !== 1 || previous.scope !== (global ? "global" : "folder") ||
      !Array.isArray(previous.systems) || !previous.managedFiles || typeof previous.managedFiles !== "object" || Array.isArray(previous.managedFiles)) {
      throw new Error("Unrecognized skills record");
    }
    for (const system of previous.systems) {
      if (!system || typeof system !== "object") throw new Error("A recorded system is not an object");
      assertPlainSystem(system);
    }
  }
  const recorded = previous?.managedFiles && typeof previous.managedFiles === "object" ? previous.managedFiles : {};

  // The system named now, then the ones recorded here, each rendered once.
  const systems = [];
  const requested = systemId ? hostedSkillSystem({ portalUrl, systemId, systemName, studioUrl }) : null;
  if (requested) systems.push(requested);
  for (const system of recordedSystems(previous)) {
    if (systems.some((known) => known.skill === hostedSkillName(system.systemId))) continue;
    try {
      systems.push(hostedSkillSystem(system));
    } catch (error) {
      // A record this release cannot read is dropped from the rerender, never a
      // failure; a confined refresh refuses instead, since dropping a system
      // would remove its skill files.
      if (realBase) throw error;
    }
  }

  const destinations = await resolveDestinations(base);
  const skills = await installableSkills(systems);
  const { changes, statuses, stagingParents } = await planWrites(base, destinations, skills, recorded, force, realBase);
  const managedFiles = {};
  for (const destination of destinations.filter((entry) => !entry.linkedTo)) {
    for (const { skill, files } of skills) {
      for (const file of files) managedFiles[`${destination.relative}/${skill}/${file.relative}`] = sha256(file.content);
    }
  }
  const installation = {
    name: runtimeIdentity.name,
    schemaVersion: 1,
    version: runtimeIdentity.version,
    scope: global ? "global" : "folder",
    skillDirectories: destinations.filter((entry) => !entry.linkedTo).map((entry) => entry.relative),
    systems: systems.map(({ portalUrl: host, systemId: id, systemName: name, studioUrl: studio, skill }) => ({ portalUrl: host, systemId: id, systemName: name, studioUrl: studio, skill })),
    managedFiles,
  };
  const recordContent = `${JSON.stringify(installation, null, 2)}\n`;
  assertHeld();
  if (realBase) {
    if (Buffer.byteLength(recordContent) > RECORD_LIMIT) throw new Error("Refreshed skills record would exceed 1 MiB");
    changes.push({ target: recordState.target, digest: recordState.digest, content: recordContent });
    // Local and global records can have the same skill directories but distinct locks.
    const marker = `discardable-${sha256(recordState.target)}`;
    await removeAbandonedStaging([...stagingParents, path.dirname(recordState.target)], marker, assertHeld);
    await applyConfinedChanges(changes, marker, assertHeld);
  } else {
    for (const change of changes) {
      if (change.content === undefined) await fs.rm(change.target, { force: true });
      else await writeFile(change.target, change.content);
    }
    await writeRecordAtomically(lockTarget, recordContent);
  }

  const previousVersion = typeof previous?.version === "string" ? previous.version : null;
  output(`TimDS skills installed under ${base} (toolkit ${previousVersion && previousVersion !== runtimeIdentity.version ? `${previousVersion} -> ` : ""}${runtimeIdentity.version})`);
  for (const destination of destinations) {
    if (destination.linkedTo) {
      output(`  ${destination.relative} is the same folder as ${destination.linkedTo}; written once.`);
      continue;
    }
    const counts = {};
    for (const entry of statuses.filter((status) => status.path.startsWith(`${destination.relative}/`))) counts[entry.status] = (counts[entry.status] || 0) + 1;
    output(`  ${destination.relative}: ${skills.map((entry) => entry.skill).join(", ")} (${Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(", ") || "nothing to do"})`);
  }
  for (const entry of statuses.filter((status) => status.status === "kept")) output(`  kept      ${entry.path} (edited here; rerun with --force to replace it)`);
  for (const entry of statuses.filter((status) => status.status === "removed")) output(`  removed   ${entry.path} (no longer shipped by TimDS)`);
  if (systems.length) {
    for (const system of systems) output(`Hosted skill ${system.skill}: ${system.systemId}${system.systemName !== system.systemId ? ` (${system.systemName})` : ""} at ${system.portalUrl}${system === requested ? "" : " (recorded by an earlier install)"}`);
  } else {
    output("No hosted skill: these are the system-independent skills. Pass --portal-url URL and --system-id ID to add the skill for one hosted design system.");
  }
  output(`Recorded in ${recordFile}. To refresh${global ? "" : " from the installation folder"}, run ${hostedCliCommand()} skills install${global ? " --global" : ""}.`);

  return { base, destinations, systems, files: statuses, installation, recordPath: recordFile };
}
