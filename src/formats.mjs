// The asset format catalog: every print sheet and screen canvas the system
// produces, as a derived document.
//
// A designer keeps the catalog in `src/formats.json`: groups (`print`,
// `digital`, `social`, …) with a unit, and under each a format with its
// name, size, bleed, safe margin, stock or file note, and the page that
// shows it. The starter's viewer renders those into tables; this module
// validates the same file and writes `formats.json` beside `brand.json`, so
// a person with nothing but the public link can ask for "the business card"
// and get 3.5 × 2 in with 0.125 in bleed, not a page to scrape.
//
// The catalog is optional: a system without `src/formats.json` derives no
// formats document and nothing else changes. A catalog that names a page the
// built artifact lacks is a warning unless src/site.json declares it planned.

import { findingError, readJsonSource } from "./json-source.mjs";

export const FORMATS_SCHEMA_VERSION = 1;
export const FORMATS_SOURCE_FILE = "src/formats.json";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNITS = new Set(["in", "px"]);
const SIDES = Object.freeze({ ui: ["top", "bottom", "left", "right"], keepClear: ["top", "bottom", "left", "right"] });
const TEXT_FIELDS = ["stock", "file", "note"];

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isNumber = (value, minimum) => typeof value === "number" && Number.isFinite(value) && value >= minimum;

/**
 * Validate a catalog object into ordered groups of formats. Throws with the
 * offending path, so a designer fixes the file rather than guessing.
 */
export function normalizeFormatCatalog(input, { where = FORMATS_SOURCE_FILE, source } = {}) {
  const invalid = (message, ...keys) => findingError([{ message, ...source?.location(...keys) }]);
  if (!isObject(input)) throw invalid(`${where} must be an object of format groups`);
  const groups = [];
  const seen = new Map();
  for (const [groupId, entry] of Object.entries(input)) {
    if (groupId.startsWith("$")) continue; // $comment and friends
    if (!SLUG.test(groupId)) throw invalid(`${where} group ${JSON.stringify(groupId)} must be lowercase words joined by hyphens`, groupId);
    if (!isObject(entry)) throw invalid(`${where} group ${groupId} must be an object with a unit and formats`, groupId);
    if (!UNITS.has(entry.unit)) throw invalid(`${where} group ${groupId} needs a unit of "in" (print) or "px" (screen)`, groupId, "unit");
    const declared = isObject(entry.formats) ? Object.entries(entry.formats) : [];
    if (!declared.length) throw invalid(`${where} group ${groupId} must declare at least one format`, groupId, "formats");
    const formats = [];
    for (const [id, format] of declared) {
      const at = `${where} format ${groupId}.${id}`;
      const fieldError = (message, ...keys) => invalid(message, groupId, "formats", id, ...keys);
      if (!SLUG.test(id)) throw fieldError(`${at} must be named with lowercase words joined by hyphens`);
      if (seen.has(id)) throw fieldError(`${where} declares the format ${id} twice (${seen.get(id)} and ${groupId}); ids are shared across groups`);
      if (!isObject(format)) throw fieldError(`${at} must be an object`);
      if (typeof format.name !== "string" || !format.name.trim()) throw fieldError(`${at} needs a name`, "name");
      for (const field of ["width", "height"]) if (!isNumber(format[field], Number.MIN_VALUE)) throw fieldError(`${at} needs a positive number for ${field}`, field);
      if (!isNumber(format.safe, 0)) throw fieldError(`${at} needs a non-negative number for safe`, "safe");
      for (const field of ["bleed", "maxKB"]) if (format[field] !== undefined && !isNumber(format[field], 0)) throw fieldError(`${at} ${field} must be a non-negative number`, field);
      for (const [field, sides] of Object.entries(SIDES)) {
        const value = format[field];
        if (value === undefined) continue;
        if (!isObject(value)) throw fieldError(`${at} ${field} must be an object of ${sides.join(", ")}`, field);
        for (const [side, amount] of Object.entries(value)) {
          if (!sides.includes(side) || !isNumber(amount, 0)) throw fieldError(`${at} ${field}.${side} must be one of ${sides.join(", ")} with a non-negative number`, field, side);
        }
      }
      for (const field of TEXT_FIELDS) if (format[field] !== undefined && typeof format[field] !== "string") throw fieldError(`${at} ${field} must be a string`, field);
      if (typeof format.page !== "string" || !format.page.trim()) throw fieldError(`${at} must name the page that shows it`, "page");
      seen.set(id, groupId);
      formats.push({
        id,
        name: format.name.trim(),
        width: format.width,
        height: format.height,
        unit: entry.unit,
        ...(format.bleed !== undefined ? { bleed: format.bleed } : {}),
        safe: format.safe,
        ...(format.ui ? { ui: { ...format.ui } } : {}),
        ...(format.keepClear ? { keepClear: { ...format.keepClear } } : {}),
        ...(format.maxKB !== undefined ? { maxKB: format.maxKB } : {}),
        ...Object.fromEntries(TEXT_FIELDS.filter((field) => format[field] !== undefined).map((field) => [field, format[field]])),
        page: format.page.trim(),
      });
    }
    groups.push({ id: groupId, unit: entry.unit, formats });
  }
  return groups;
}

/** The catalog a Design System keeps at `src/formats.json`, validated; null when the system has none. */
export async function readFormatCatalog(designSystemRoot, onSource) {
  let source;
  try {
    source = await readJsonSource(designSystemRoot, FORMATS_SOURCE_FILE);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    if (error.findings) {
      // Preserve the format catalog's existing parse-error wording.
      error.message = error.message.replace("is invalid JSON", "is not valid JSON");
      error.findings[0].message = error.message;
    }
    throw error;
  }
  onSource?.(source);
  return normalizeFormatCatalog(source.value, { source });
}

/**
 * The `formats.json` document for a catalog, stamped with the system version.
 * Each format carries the URL of the page that shows it when the extracted
 * index has that page; known planned pages are marked without a link, and
 * `warnings` names unbuilt pages that have not been declared planned.
 */
export function formatsDocument(groups, manifest, { pages = [], plannedPages = [], basePrefix = "", source, warningFindings } = {}) {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const planned = new Set(plannedPages);
  const warnings = [];
  const resolved = groups.map((group) => ({
    ...group,
    formats: group.formats.map((format) => {
      const page = byId.get(format.page);
      if (!page && !planned.has(format.page)) {
        const message = `format ${format.id} (${format.name}) names the page ${format.page}, which the built artifact does not contain; it is listed without a page link`;
        warnings.push(message);
        warningFindings?.push({ message, ...source?.location(group.id, "formats", format.id, "page") });
      }
      return { ...format, ...(page ? { pageUrl: page.markdownUrl ?? `${page.url.replace(/\/+$/, "")}/index.md` } : planned.has(format.page) ? { planned: true } : {}) };
    }),
  }));
  const count = resolved.reduce((sum, group) => sum + group.formats.length, 0);
  return {
    document: {
      schemaVersion: FORMATS_SCHEMA_VERSION,
      system: { id: manifest.systemId, name: manifest.name, version: manifest.version },
      url: `${basePrefix}/formats.json`,
      groupCount: resolved.length,
      count,
      groups: resolved,
    },
    warnings,
  };
}

/** `3.5 × 2 in` or `1080 × 1920 px`, the way a person says a size. */
export function describeFormatSize(format) {
  return `${format.width} × ${format.height} ${format.unit}`;
}
