// The public records shared by host provisioning, local offshoot operations,
// checking and readers. The parent record is lineage, never an authored edit;
// stock is an explicit designer declaration, never inferred from content.
// The parent record also remembers the hash of every stock file it last wrote
// (`files`), so feed refreshes unmodified stock and keeps a child's grafts;
// those hashes, like the catalog baseline, never leave the repository.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { findingError, parseJsonSource, readJsonSource } from './json-source.mjs';
import { normalizeFormatCatalog } from './formats.mjs';

export const PARENT_RECORD_FILE = '.timds/parent.json';
export const STOCK_RECORD_FILE = '.timds/stock.json';
// Boundary classifiers cover portable aliases; disk readers use canonical names.
export const isLineagePath = value => typeof value === 'string' && value.toLowerCase() === PARENT_RECORD_FILE;
export const isDesignerRecordPath = value => typeof value === 'string' && value.toLowerCase() === STOCK_RECORD_FILE;
export const isPlumbingPath = value => typeof value === 'string' && /^(?:scripts\/[a-z0-9.-]+\.mjs|src\/scripts\/compose\.js|src\/styles\/(?:viewer|canvas)\.css)$/.test(value);
const object = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unknownKey = (value, keys) => Object.keys(value).find(key => !keys.includes(key));
function recordError(source, message, ...keys) {
  return source ? findingError([{ message, ...source.location(...keys) }]) : new Error(message);
}

function validateBaselineSite(site, source) {
  const at = `${PARENT_RECORD_FILE} baseline.site`;
  const invalid = (message, ...keys) => recordError(source, message, 'baseline', 'site', ...keys);
  // This is passive merge data from a published parent, which may use a
  // custom renderer. The stock viewer owns its stricter labels and route
  // grammar; readers must not apply those presentation rules to every parent.
  if (!object(site) || !Array.isArray(site.views)) throw invalid(`${at} must declare a views array`, 'views');
  const views = new Set();
  for (const [viewIndex, view] of site.views.entries()) {
    const viewIssue = (field) => invalid(`${at} has an invalid or duplicate view`, 'views', viewIndex, field);
    if (!object(view) || typeof view.id !== 'string' || !view.id || views.has(view.id)) throw viewIssue('id');
    if (view.label !== undefined && typeof view.label !== 'string') throw viewIssue('label');
    if (!Array.isArray(view.pages)) throw viewIssue('pages');
    views.add(view.id);
    const pages = new Set();
    for (const [pageIndex, page] of view.pages.entries()) {
      const name = page?.slug ?? '';
      const pageIssue = (field) => invalid(`${at} view ${view.id} has an invalid or duplicate page`, 'views', viewIndex, 'pages', pageIndex, field);
      if (!object(page) || typeof name !== 'string' || pages.has(name)) throw pageIssue('slug');
      if (page.title !== undefined && typeof page.title !== 'string') throw pageIssue('title');
      if (page.planned !== undefined && typeof page.planned !== 'boolean') throw pageIssue('planned');
      pages.add(name);
    }
  }
}

/** Validate the version-1 host/local lineage record without rewriting it. */
export function validateParentRecord(value, source) {
  const at = PARENT_RECORD_FILE;
  const invalid = (message, ...keys) => recordError(source, message, ...keys);
  const shape = `${at} must be a schemaVersion 1 parent record`;
  if (!object(value) || value.schemaVersion !== 1) throw invalid(shape, 'schemaVersion');
  const unexpected = unknownKey(value, ['schemaVersion', 'systemId', 'sourceId', 'version', 'commit', 'mode', 'baseline', 'files']);
  if (unexpected !== undefined) throw invalid(shape, unexpected);
  parentLineage(value, source);
  if (Object.hasOwn(value, 'files')) validateStockHashes(value.files, source);
  const baseline = `${at} needs baseline.site and baseline.formats`;
  if (!object(value.baseline)) throw invalid(baseline, 'baseline');
  const extraBaseline = unknownKey(value.baseline, ['site', 'formats']);
  if (extraBaseline !== undefined) throw invalid(baseline, 'baseline', extraBaseline);
  if (!Object.hasOwn(value.baseline, 'formats')) throw invalid(baseline, 'baseline');
  validateBaselineSite(value.baseline.site, source);
  if (value.baseline.formats !== null) normalizeFormatCatalog(value.baseline.formats, {
    where: `${at} baseline.formats`,
    source: source && { location: (...keys) => source.location('baseline', 'formats', ...keys) },
  });
  return value;
}

/** Public ancestry omits the structural baseline, the stock hashes and any host authority. */
export function parentLineage(record, source) {
  if (record === null || record === undefined) return null;
  const at = PARENT_RECORD_FILE;
  if (!object(record)) throw recordError(source, `${at} lineage must be an object`);
  const { systemId, sourceId, version, commit, mode } = record;
  if (typeof systemId !== 'string' || !systemId.trim() || systemId.length > 300 || /[\x00-\x1f\x7f]/.test(systemId)) throw recordError(source, `${at} needs a parent systemId`, 'systemId');
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(sourceId || '')) throw recordError(source, `${at} sourceId must be a UUID`, 'sourceId');
  if (typeof version !== 'string' || !version.trim() || version.length > 100 || /[\x00-\x1f\x7f]/.test(version)) throw recordError(source, `${at} needs a parent version`, 'version');
  if (!/^[a-f0-9]{40}$/.test(commit || '')) throw recordError(source, `${at} commit must be a source commit SHA`, 'commit');
  if (!['full', 'structure'].includes(mode)) throw recordError(source, `${at} mode must be full or structure`, 'mode');
  return { systemId, sourceId, version, commit, mode };
}

/** Resolve an existing regular file, refusing links in its root or ancestors.
 * Optional reads return null when a target or an ancestor does not exist. */
export async function regularPath(root, relative, { optional = false } = {}) {
  if (typeof relative !== 'string' || !relative || /[\x00-\x1f\x7f\\]/.test(relative) || path.posix.isAbsolute(relative) || /^[a-z]:/i.test(relative) || relative.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('A regular file path must be relative without traversal');
  let current = root;
  const parts = relative.split('/');
  for (const [index, part] of ['', ...parts].entries()) {
    if (part) current = path.join(current, part);
    let info;
    try { info = await fs.lstat(current); }
    catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
    if (info.isSymbolicLink() || (index === parts.length ? !info.isFile() : !info.isDirectory())) throw new Error(`${relative} must be an existing regular file without symbolic links`);
  }
  return current;
}

async function readRecord(root, relative) {
  const file = await regularPath(root, relative, { optional: true });
  if (!file) return undefined;
  return parseJsonSource(await fs.readFile(file, 'utf8'), relative);
}

export async function readParentRecord(root) {
  const source = await readRecord(root, PARENT_RECORD_FILE);
  return source ? validateParentRecord(source.value, source) : null;
}

/**
 * The exact source files `.timds/stock.json` may name, as a designer reads
 * them. The pattern below is the same list; the MCP editing guide and the
 * refusal message both read this constant so they cannot drift from it.
 */
export const STOCK_RECORD_PATH_KINDS = Object.freeze(['src/pages/**/*.html', 'src/styles/**/*.css', 'src/layout.html', 'src/copy.json']);
const STOCK_RECORD_PATH = /^src\/(?:pages\/.+\.html|styles\/.+\.css|layout\.html|copy\.json)$/;
const exactStockPath = file => typeof file === 'string' && STOCK_RECORD_PATH.test(file) && !/[\x00-\x1f\x7f\\*?\[\]{}]/.test(file) && !file.split('/').some(part => !part || part === '.' || part === '..');

/** The hashes a parent record keeps for the stock files it last wrote: exact
 * stock paths to lowercase SHA-256 hex. An empty object is a hashed record
 * with nothing declared; an absent one is an older record awaiting adoption. */
function validateStockHashes(files, source) {
  const at = `${PARENT_RECORD_FILE} files`;
  if (!object(files) || Object.keys(files).length > 4000) throw recordError(source, `${at} must map up to 4000 stock paths to SHA-256 hashes`, 'files');
  for (const [file, digest] of Object.entries(files)) {
    if (!exactStockPath(file)) throw recordError(source, `${at} must name exact files matching ${STOCK_RECORD_PATH_KINDS.join(', ')}: ${JSON.stringify(file)}`, 'files', file);
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw recordError(source, `${at} needs a lowercase SHA-256 hash for ${file}`, 'files', file);
  }
}

/** Stock names exact source files. Globs, links and other authored layers are refused. */
export async function validateStockRecord(value, root, source) {
  const at = STOCK_RECORD_FILE;
  const shape = `${at} must contain schemaVersion 1 and up to 4000 paths`;
  if (!object(value) || value.schemaVersion !== 1) throw recordError(source, shape, 'schemaVersion');
  const unexpected = unknownKey(value, ['schemaVersion', 'paths']);
  if (unexpected !== undefined) throw recordError(source, shape, unexpected);
  if (!Array.isArray(value.paths) || value.paths.length > 4000) throw recordError(source, shape, 'paths');
  const seen = new Set();
  for (const [index, file] of value.paths.entries()) {
    const invalid = message => recordError(source, message, 'paths', index);
    if (!exactStockPath(file) || seen.has(file)) throw invalid(`${at} must name unique exact existing files matching ${STOCK_RECORD_PATH_KINDS.join(', ')}`);
    seen.add(file);
    if (root) {
      try { await regularPath(root, file); }
      catch (error) {
        if (error.code === 'ENOENT') throw invalid(`${at} names a missing file: ${file}`);
        if (source) error.findings = [{ message: error.message, ...source.location('paths', index) }];
        throw error;
      }
    }
  }
  return value;
}

export async function readStockRecord(root) {
  const source = await readRecord(root, STOCK_RECORD_FILE);
  return source ? validateStockRecord(source.value, root, source) : null;
}

/** CSS initial is a valid structure placeholder, with an actionable check warning. */
export function unresolvedTokenWarnings(tokens, onWarning) {
  const warnings = [];
  function visit(value, names) {
    if (!object(value)) return;
    if (Object.hasOwn(value, 'value') || Object.hasOwn(value, '$value')) {
      if (String(value.value ?? value.$value).trim().toLowerCase() === 'initial') {
        const message = `Token ${names.join('.')} is unresolved (initial); replace the structure placeholder with a design value`;
        warnings.push(message);
        onWarning?.(message, [...names, value.value == null ? '$value' : 'value']);
      }
      return;
    }
    for (const [name, entry] of Object.entries(value)) visit(entry, [...names, name]);
  }
  visit(tokens, []);
  return warnings;
}

export async function validateOffshootRecords(root, { parentRecord, tokenSources, tokenSource, onWarning } = {}) {
  const parent = parentRecord === undefined ? await readParentRecord(root) : parentRecord;
  const stock = await readStockRecord(root);
  let warnings;
  if (tokenSources?.size) {
    const tokens = Object.fromEntries([...tokenSources].map(([group, source]) => [group, source.value]));
    warnings = unresolvedTokenWarnings(tokens, (message, [group, ...keys]) => {
      onWarning?.({ message, ...tokenSources.get(group).location(...keys) });
    });
  } else {
    const source = tokenSource ?? await readJsonSource(root, 'tokens.json');
    warnings = unresolvedTokenWarnings(source.value, (message, keys) => {
      onWarning?.({ message, ...source.location(...keys) });
    });
  }
  return { parent, stock, warnings };
}
