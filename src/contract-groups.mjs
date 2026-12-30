// Source maps are mergeable by key; the two aggregate files stay byte-shape
// compatible with existing builds and published consumer bundles.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { findingError, readJsonSource } from './json-source.mjs';
import { substituteVars, tokenCssName } from './token-values.mjs';

export const CONTRACT_LAYOUT_FILE = '.timds/contract-layout.json';
const json = value => `${JSON.stringify(value, null, 2)}\n`;
function invalid(message, location) {
  return location ? findingError([{ message, ...location() }]) : new Error(message);
}
const object = (value, label, location) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(`${label} must be a key map`, location);
  return value;
};
const safeGroup = (name, location) => {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || ['__proto__', 'prototype', 'constructor'].includes(name)) throw invalid(`Unsafe contract group: ${name}`, location);
  return name;
};
async function read(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
// Brand concept media is the `concepts` group and every nested `concepts.*`
// group (media/concepts.json, media/concepts/**/*.json). The bundle, extract
// and the concept reader all ask media.mjs's readMediaCatalog, which applies
// this one rule; a single-file system keeps the group in media/concepts.json.
export const isConceptMediaGroup = group => group === 'concepts' || group.startsWith('concepts.');
export async function hasContractGroups(root) {
  try {
    const source = await readJsonSource(root, CONTRACT_LAYOUT_FILE);
    if (source.value?.schemaVersion !== 1) throw invalid('Unsupported contract group layout', () => source.location('schemaVersion'));
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
async function groupFiles(root, type) {
  const result = [];
  async function walk(directory, prefix = '') {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error(`${type}/${prefix}${entry.name} cannot be a symbolic link`);
      if (entry.isDirectory()) await walk(path.join(directory, entry.name), `${prefix}${safeGroup(entry.name)}.`);
      else if (entry.isFile() && entry.name.endsWith('.json')) result.push({ group: safeGroup(`${prefix}${entry.name.slice(0, -5)}`), file: path.join(directory, entry.name) });
      else throw new Error(`Only JSON group files belong under ${type}/: ${entry.name}`);
    }
  }
  await walk(path.join(root, type));
  return result.sort((a, b) => a.group.localeCompare(b.group));
}
// Resolve references only after indexing every token. An edge carries its
// originating field so unknown references and cycles select the value that
// introduced them, even when it lives in a different file from the target.
function validateTokenReferences(records, mediaKeys, { aggregate = false, cssWarningChecks } = {}) {
  const byCss = new Map(), byName = new Map();
  const errors = [], warnings = [];
  const graph = records.map(({ name, token, location }) => {
    const css = tokenCssName(name);
    if (byCss.has(css)) (aggregate ? warnings : errors).push({ message: `Token CSS name collision: ${css}`, ...location() });
    const edges = [...token.value.matchAll(/\{([a-zA-Z0-9_.-]+)\}/g)]
      .map(match => ({ target: match[1], field: 'value' }));
    if (token.$ref) edges.push({ target: String(token.$ref).replace(/^tokens\//, '').replaceAll('/', '.'), field: '$ref' });
    const node = { token, location, edges };
    byCss.set(css, name);
    byName.set(name, node);
    return node;
  });
  for (const { token, location, edges } of graph) {
    if (aggregate && token.value.includes('var(')) {
      // Only the grouped contract resolves CSS variables solely from tokens.
      // A legacy stylesheet can override a variable or supply the primary
      // variable of an otherwise unresolved fallback.
      const unresolved = supplied => {
        const state = { depth: 0, references: new Set(), unresolved: new Set() };
        substituteVars(token.value, css => (byCss.has(css) || supplied?.has(css)) ? 'initial' : undefined, state);
        return state.unresolved;
      };
      for (const css of unresolved()) {
        const warning = { message: `Token value uses ${css}, which is not defined in tokens.json and may be supplied by a stylesheet`, ...location('value') };
        cssWarningChecks?.set(warning, supplied => unresolved(supplied).has(css));
        warnings.push(warning);
      }
    } else if (!aggregate) {
      const cssNames = new Set([...token.value.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)].map(match => match[1]));
      for (const css of cssNames) {
        if (byCss.has(css)) edges.push({ target: byCss.get(css), field: 'value' });
        else errors.push({ message: `Unknown token reference ${css}`, ...location('value') });
      }
    }
    if (token.media && !mediaKeys.has(token.media)) (aggregate ? warnings : errors).push({ message: `Unknown media reference ${token.media}`, ...location('media') });
  }
  const visited = new Set(), pending = new Set();
  function visit(node) {
    const { edges, location } = node;
    pending.add(node);
    for (const { target, field } of edges) {
      const next = byName.get(target);
      if (!next) errors.push({ message: `Unknown token reference ${target}`, ...location(field) });
      else if (pending.has(next)) errors.push({ message: `Cyclic token reference ${target}`, ...location(field) });
      else if (!visited.has(next)) visit(next);
    }
    pending.delete(node);
    visited.add(node);
  }
  for (const node of graph) if (!visited.has(node)) visit(node);
  if (errors.length) {
    const error = findingError(errors);
    if (warnings.length) error.warnings = warnings;
    throw error;
  }
  return warnings;
}

export async function readGroupedMedia(root, mediaLocation, concepts) {
  const assets = [], seenMedia = new Set();
  for (const { group, file } of await groupFiles(root, 'media')) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const source = await readJsonSource(root, relative);
    const concept = isConceptMediaGroup(group);
    if (concept) concepts?.sources.push(relative);
    for (const [key, asset] of Object.entries(object(source.value, relative, source.location))) {
      const location = (...fields) => source.location(key, ...fields);
      object(asset, `Media ${key}`, location);
      if (key !== asset.key || seenMedia.has(key)) throw invalid(`Duplicate or mismatched media key ${key}`, () => location('key'));
      seenMedia.add(key);
      if (concept) concepts?.keys.add(key);
      mediaLocation?.set(assets.length, location);
      assets.push(asset);
    }
  }
  const record = await readJsonSource(root, CONTRACT_LAYOUT_FILE);
  mediaLocation?.set('schemaVersion', () => record.location('mediaSchemaVersion'));
  return { schemaVersion: record.value.mediaSchemaVersion || 2, assets };
}

export async function readContractGroups(root, { mediaLocation, tokenSources } = {}) {
  const tokens = Object.create(null), records = [];
  for (const { group, file } of await groupFiles(root, 'tokens')) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    const source = await readJsonSource(root, relative);
    if (Object.hasOwn(tokens, group)) throw invalid(`Duplicate token group ${group}`, source.location);
    tokens[group] = object(source.value, relative, source.location);
    tokenSources?.set(group, source);
    for (const [key, token] of Object.entries(tokens[group])) {
      const location = (...fields) => source.location(key, ...fields);
      safeGroup(key, location);
      object(token, `Token ${group}.${key}`, location);
      if (typeof token.value !== 'string' || !token.value.trim()) throw invalid(`Token ${group}.${key} needs a string value`, () => location('value'));
      records.push({ name: `${group}.${key}`, token, location });
    }
  }
  if (!Object.keys(tokens).length) throw new Error('tokens/ must contain at least one JSON group');
  const media = await readGroupedMedia(root, mediaLocation);
  validateTokenReferences(records, new Set(media.assets.map(asset => asset.key)));
  return { tokens, media };
}

export async function checkSingleFileTokens(root, mediaCatalog, source, cssWarningChecks) {
  source ??= await readJsonSource(root, 'tokens.json');
  const records = [];
  function collect(entries, parents) {
    for (const [key, entry] of Object.entries(entries)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
      const keys = [...parents, key];
      if (typeof entry.value === 'string') {
        records.push({ name: keys.join('.'), token: entry, location: (...fields) => source.location(...keys, ...fields) });
      } else if (!collect(entry, keys)) {
        return false;
      }
    }
    return true;
  }
  // Single-file systems may have nested groups or an entirely custom schema.
  // Only resolve aliases when the entire map can be indexed as string tokens.
  if (!collect(source.value, [])) return [];
  return validateTokenReferences(records, new Set(mediaCatalog.assets.map(asset => asset.key)), { aggregate: true, cssWarningChecks });
}

export async function syncContractViews(root, options) {
  if (!await hasContractGroups(root)) return null;
  const groups = await readContractGroups(root, options);
  for (const [name, value] of [['tokens.json', groups.tokens], ['media.json', groups.media]]) {
    const target = path.join(root, name);
    if ((await fs.lstat(target).catch(() => null))?.isSymbolicLink()) throw new Error(`${name} cannot be a symbolic link`);
    if (options?.write === false) continue;
    const content = json(value);
    if (await fs.readFile(target, 'utf8').catch(() => null) !== content) await fs.writeFile(target, content);
  }
  return groups;
}
export async function migrateContractGroups(root) {
  if (await hasContractGroups(root)) return { migrated: false, ...(await syncContractViews(root)) };
  const tokens = object(await read(path.join(root, 'tokens.json')), 'tokens.json');
  if (!Object.keys(tokens).length) return { migrated: false, reason: 'No authored token groups to migrate' };
  const media = await read(path.join(root, 'media.json')).catch(error => { if (error.code === 'ENOENT') return { schemaVersion: 2, assets: [] }; throw error; });
  const writes = [];
  for (const [group, entries] of Object.entries(tokens)) writes.push([`tokens/${safeGroup(group)}.json`, json(object(entries, `Token group ${group}`))]);
  const mediaGroups = new Map();
  for (const asset of media.assets || []) {
    const group = safeGroup(String(asset.key).split(/[./]/)[0] || 'assets');
    if (!mediaGroups.has(group)) mediaGroups.set(group, Object.create(null));
    if (Object.hasOwn(mediaGroups.get(group), asset.key)) throw new Error(`Duplicate media key ${asset.key}`);
    mediaGroups.get(group)[asset.key] = asset;
  }
  if (!mediaGroups.size) mediaGroups.set('assets', {});
  for (const [group, entries] of mediaGroups) writes.push([`media/${group}.json`, json(entries)]);
  for (const [relative, content] of writes) {
    const existing = await fs.readFile(path.join(root, relative), 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (existing !== null && existing !== content) throw new Error(`Contract migration would overwrite ${relative}; reconcile that group first`);
  }
  const created = [];
  for (const [relative, content] of writes) { await fs.mkdir(path.dirname(path.join(root, relative)), { recursive: true }); await fs.writeFile(path.join(root, relative), content); created.push(relative); }
  await fs.mkdir(path.join(root, '.timds'), { recursive: true });
  await fs.writeFile(path.join(root, CONTRACT_LAYOUT_FILE), json({ schemaVersion: 1, mediaSchemaVersion: media.schemaVersion || 2, tokens: 'tokens/**/*.json', media: 'media/**/*.json', generated: ['tokens.json', 'media.json'] }));
  created.push(CONTRACT_LAYOUT_FILE);
  // The groups are adopted only when they validate as the contract the
  // aggregate files never checked: a legacy token whose value names a plain
  // custom property, say, would otherwise fail every check from here on and
  // an upgrade with it. The aggregate layout stays, with the reason.
  try {
    return { migrated: true, ...(await syncContractViews(root)) };
  } catch (caught) {
    for (const relative of created.reverse()) await fs.rm(path.join(root, relative), { force: true });
    for (const directory of ['tokens', 'media']) await fs.rmdir(path.join(root, directory)).catch(() => {});
    return { migrated: false, reason: `Contract groups were not adopted: ${caught.message}. tokens.json and media.json stay as they are; make every var(--name) in a token value name a token, then run timds upgrade again.` };
  }
}
export async function writeGroupedMedia(root, catalog) {
  if (!await hasContractGroups(root)) {
    // A single-file system keeps its concept group beside media.json: a record
    // already there stays, and a new key in the concepts group goes there, as
    // grouped files route it. A key media.json already holds stays in it.
    const optional = file => read(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    const file = path.join(root, 'media', 'concepts.json'), held = await optional(file);
    const listed = new Set(((await optional(path.join(root, 'media.json')))?.assets ?? []).map(asset => asset.key));
    const concept = ({ key }) => (held && Object.hasOwn(held, key)) || (!listed.has(key) && String(key).split(/[./]/)[0] === 'concepts');
    const concepts = catalog.assets.filter(concept);
    if (held || concepts.length) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, json(Object.fromEntries(concepts.map(asset => [asset.key, asset]))));
    }
    await fs.writeFile(path.join(root, 'media.json'), json(concepts.length ? { ...catalog, assets: catalog.assets.filter(asset => !concept(asset)) } : catalog));
    return;
  }
  const groups = await groupFiles(root, 'media'), pending = new Map(catalog.assets.map(asset => [asset.key, asset]));
  for (const { file } of groups) {
    const existing = await read(file), next = Object.create(null);
    for (const key of Object.keys(existing)) if (pending.has(key)) { next[key] = pending.get(key); pending.delete(key); }
    await fs.writeFile(file, json(next));
  }
  for (const [key, asset] of pending) {
    const group = safeGroup(String(key).split(/[./]/)[0] || 'assets'), file = path.join(root, 'media', `${group}.json`);
    const current = await read(file).catch(error => { if (error.code === 'ENOENT') return {}; throw error; });
    await fs.writeFile(file, json({ ...current, [key]: asset }));
  }
  await syncContractViews(root);
}
