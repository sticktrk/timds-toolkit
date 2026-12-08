// Assemble the brand kit from what extract already derived.
//
// A consumer that wants to produce something on-brand needs one answer to
// "what does this system look like": the role colors and fonts (from the
// derived tokens) and the logos and imagery the pages present. Pages already
// show every logo variant and hero photograph; a `data-timds-role` annotation
// on that markup is all it takes for the same asset to reach the kit, so the
// kit is generated from the page a designer already maintains and never kept
// by hand.
//
//   <img src="/logo-white.svg" alt="White logo"
//        data-timds-role="logo primary" data-timds-variant="white"
//        data-timds-lockup="horizontal" data-timds-on="dark">
//
// The annotation may sit on the media element or any wrapper above it, so a
// figure, a grid cell, or the image itself all work. `logo` fills `logos`;
// any other role (`photo`, `illustration`, `graphic`, `icon`, `pattern`, …)
// fills `imagery` under that role. Flags after the role — `primary` today —
// mark the variant a consumer should reach for first.
//
// Guidance groups (voice, compliance, …) point at page blocks the same way
// the video authoring contract already does, and carry each block's Markdown
// so the kit answers "how does this brand speak" on its own.
//
// A font role is only usable outside the browser when the face can be
// obtained, so each `font.*` role also carries the family's `@font-face`
// files the stylesheets declare and the external stylesheets (a font
// service) the pages load for it. A role with neither is reported: the
// pages render it, but nobody making a business card can.

import { attr } from "./html.mjs";
import { isSystemFontFamily, primaryFontFamily } from "./tokens.mjs";

export const BRAND_KIT_SCHEMA_VERSION = 1;

/**
 * Guidance groups: the named sets of page blocks a consumer reads before
 * producing anything — how the brand speaks, what it may not claim. By
 * convention `voice` is the `brand/voice` page and `compliance` is every
 * page named `compliance`; `timds.json brand.guidance` overrides or adds a
 * group with explicit `page` or `page#block` references, which `check`
 * verifies against the extracted index so a citation never dangles.
 */
export const GUIDANCE_CONVENTIONS = Object.freeze({
  voice: (page) => page.id === "brand/voice",
  compliance: (page) => page.id === "compliance" || page.id.endsWith("/compliance"),
});
const GROUP_NAME = /^[a-z][a-z0-9-]*$/;
const BLOCK_REFERENCE = /^[a-z0-9][a-z0-9/._-]*(?:#[a-z0-9][a-z0-9._-]*)?$/i;

const ROLE_TOKEN = /^[a-z][a-z0-9-]*$/;
const ANNOTATION_ATTRIBUTES = ["variant", "lockup", "on", "tags"];

/** Parse the `data-timds-*` annotation on one element, or null when it has no role. */
export function parseAnnotation(node) {
  const raw = String(attr(node, "data-timds-role") ?? "").trim().toLowerCase();
  if (!raw) return null;
  const [role, ...flags] = raw.split(/\s+/);
  if (!ROLE_TOKEN.test(role)) return null;
  const annotation = { role };
  if (flags.includes("primary")) annotation.primary = true;
  for (const name of ANNOTATION_ATTRIBUTES) {
    const value = String(attr(node, `data-timds-${name}`) ?? "").trim().toLowerCase();
    if (!value) continue;
    annotation[name] = name === "tags" ? value.split(",").map((tag) => tag.trim()).filter(Boolean) : value;
  }
  return annotation;
}

/**
 * The annotation that applies to a media element: its own, else the nearest
 * annotated ancestor's. `parents` maps each node to its parent within the
 * block, so lookup stops at the block boundary.
 */
export function annotationFor(node, parents) {
  for (let current = node; current; current = parents.get(current)) {
    const annotation = parseAnnotation(current);
    if (annotation) return annotation;
  }
  return null;
}

const FILE_FORMATS = Object.freeze({ ".svg": "svg", ".png": "png", ".jpg": "jpg", ".jpeg": "jpg", ".webp": "webp", ".gif": "gif", ".avif": "avif", ".pdf": "pdf", ".mp4": "mp4", ".webm": "webm", ".mp3": "mp3" });

/** The file format a media URL implies (`svg`, `png`, …), or null when the extension says nothing. */
export function mediaFormat(url) {
  const clean = String(url ?? "").split(/[?#]/, 1)[0].toLowerCase();
  return FILE_FORMATS[clean.slice(clean.lastIndexOf("."))] ?? null;
}

const familyKey = (family) => String(family ?? "").trim().toLowerCase();

/** Whether an external stylesheet URL (a font service) loads the family: `family=Cormorant+Garamond` or an encoded form. */
function stylesheetServesFamily(url, family) {
  try {
    const parsed = new URL(url, "https://fonts.invalid");
    const needle = familyKey(family);
    const families = parsed.searchParams.getAll("family").flatMap((value) => value.split("|"));
    if (families.some((value) => familyKey(value.split(":", 1)[0]) === needle)) return true;
    const slug = needle.replace(/\s+/g, "-");
    return decodeURIComponent(parsed.pathname).toLowerCase().split("/").some((part) => part.replace(/\.css$/, "") === slug);
  } catch {
    return false;
  }
}

/**
 * Where a consumer obtains each font role's family: the `@font-face` files
 * the loaded stylesheets declare for it, and the external stylesheets the
 * pages load that serve it. Google Fonts also gets its specimen page, the
 * place a person downloads the family by hand. Conventional system stacks
 * are marked `system` and may use a platform fallback.
 */
export function resolveFontSources(roles, { faces = [], stylesheets = [] } = {}) {
  const resolved = {};
  const unsourced = [];
  for (const [role, entry] of Object.entries(roles ?? {})) {
    if (entry.kind !== "font-family") continue;
    const family = primaryFontFamily(entry.value);
    if (!family) {
      resolved[role] = { system: true };
      continue;
    }
    const files = faces
      .filter((face) => familyKey(face.family) === familyKey(family))
      .flatMap((face) => face.sources.map((source) => ({ url: source.url, ...(source.format ? { format: source.format } : {}), weight: face.weight, style: face.style })));
    const external = stylesheets.filter((url) => stylesheetServesFamily(url, family));
    const google = external.find((url) => /fonts\.googleapis\.com/i.test(url));
    const system = !files.length && !external.length && isSystemFontFamily(family);
    resolved[role] = {
      family,
      ...(files.length ? { files } : {}),
      ...(external.length ? { stylesheets: external } : {}),
      ...(google ? { specimen: `https://fonts.google.com/specimen/${family.trim().replace(/\s+/g, "+")}` } : {}),
      ...(system ? { system: true } : {}),
    };
    if (!files.length && !external.length && !system) unsourced.push({ role, family });
  }
  return { resolved, unsourced };
}

/* ── readability audit ──────────────────────────────────────────────────── */

const HEX_COLOR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FIXED_LENGTH = /^(\d+|\d*\.\d+)(px|rem|em)$/i;
/** The conventional type scale, largest step first. */
const TYPE_SCALE = Object.freeze(["--type-display", "--type-title", "--type-lead", "--type-body"]);

/** A hex color's sRGB channels in 0..1, or null for any other notation. */
function hexChannels(value) {
  const match = HEX_COLOR.exec(String(value ?? "").trim());
  if (!match) return null;
  const hex = match[1].length <= 4 ? [...match[1]].map((digit) => digit + digit).join("") : match[1];
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
}

/** WCAG relative luminance of sRGB channels. */
function luminance([red, green, blue]) {
  const linear = (channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** The WCAG contrast ratio of two hex colors (1 to 21), or null when either is not a hex color. */
export function contrastRatio(left, right) {
  const first = hexChannels(left);
  const second = hexChannels(right);
  if (!first || !second) return null;
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

/** A fixed length in CSS pixels (rem and em at the 16px root), or null for a fluid or unitless value. */
function pixels(value) {
  const match = FIXED_LENGTH.exec(String(value ?? "").trim());
  return match ? parseFloat(match[1]) * (match[2].toLowerCase() === "px" ? 1 : 16) : null;
}

/**
 * Readability warnings on the resolved roles and the conventional type scale.
 * A value a crawl fills can be faithful to its source and still unusable as
 * a system: an accent that is the text color, an accent that vanishes on the
 * background, a lede larger than the display step. Only plain hex colors and
 * fixed px/rem/em lengths are judged; a color function or a fluid scale
 * passes without comment. The starter viewer keeps its own chrome readable
 * whatever the values (`src/styles/viewer.css`); these name what every
 * consumer reads.
 */
export function auditBrandValues({ roles = {}, tokens = [] } = {}) {
  const warnings = [];
  const value = (role) => roles[role]?.value;
  const accent = value("color.accent");
  const text = value("color.text");
  const background = value("color.background");
  const againstText = contrastRatio(accent, text);
  if (againstText !== null && againstText < 1.5) {
    warnings.push(`color.accent (${accent}) is almost color.text (${text}): actions, links and highlights read as body text; pick an accent a reader can tell from the text`);
  }
  const onBackground = contrastRatio(accent, background);
  if (onBackground !== null && onBackground < 3) {
    warnings.push(`color.accent (${accent}) has ${onBackground.toFixed(1)}:1 contrast on color.background (${background}): below 3:1 an action or a highlight is hard to see`);
  }
  const scale = new Map();
  for (const token of tokens) if (token.base && TYPE_SCALE.includes(token.name)) scale.set(token.name, token.resolved);
  if (TYPE_SCALE.every((name) => scale.has(name))) {
    const sizes = TYPE_SCALE.map((name) => pixels(scale.get(name)));
    if (sizes.every((size) => size !== null) && sizes.some((size, index) => index > 0 && size > sizes[index - 1])) {
      warnings.push(`type scale is out of order (${TYPE_SCALE.map((name) => `${name} ${scale.get(name)}`).join(", ")}): display is the largest step and body the smallest; the viewer keeps its own headings and lede in order, but every consumer reads these values as the system's scale`);
    }
  }
  return warnings;
}

/**
 * The brand kit: role colors and fonts plus every annotated logo and image,
 * each with its media record and the page block that presents it. An asset
 * shown on several pages appears once, under the first annotation found in
 * page order; a `primary` flag anywhere promotes it. `fonts` is what the
 * stylesheet harvest found: the `@font-face` faces and the external
 * stylesheets the pages load, which fill each font role's sources.
 */
export function buildBrandKit({ manifest, manifestSource, tokens, pages, renderBlock, conceptMediaUrls = new Set(), fonts = {} }) {
  const findings = [];
  const nextRawIndex = new Map();
  const resolvedGuidance = resolveGuidance(pages, manifest.brand?.guidance ?? {}, renderBlock, (group, reference, message) => {
    const raw = manifestSource?.value.brand?.guidance?.[group];
    const keys = ["brand", "guidance", group];
    if (Array.isArray(raw)) {
      // Resolution visits references in authored order, after dropping blanks.
      let index = nextRawIndex.get(group) ?? 0;
      while (index < raw.length && String(raw[index] ?? "").trim() !== reference) index++;
      if (index < raw.length) keys.push(index);
      nextRawIndex.set(group, index + 1);
    }
    findings.push({ message, ...manifestSource?.location(...keys) });
  });
  if (resolvedGuidance.errors.length) throw Object.assign(new Error(`timds.json brand.guidance does not match the built pages:\n${resolvedGuidance.errors.map((error) => `- ${error}`).join("\n")}`), { findings });
  const logos = [];
  const imagery = [];
  const byUrl = new Map();
  for (const page of pages) {
    for (const block of page.blocks) {
      for (const asset of block.assets ?? []) {
        if (!asset.brand || conceptMediaUrls.has(asset.media.url)) continue;
        const key = `${asset.brand.role}|${asset.media.url}`;
        const existing = byUrl.get(key);
        if (existing) {
          if (asset.brand.primary) existing.primary = true;
          existing.citations.push(asset.id);
          continue;
        }
        const format = mediaFormat(asset.media?.url);
        const entry = {
          id: asset.id,
          // Caption names keep inline Markdown for the page mirror; the kit wants plain text.
          name: String(asset.name).replace(/\*\*|__|(?<!\\)[*_`]/g, "").trim(),
          ...asset.brand,
          ...(asset.lines?.length ? { notes: asset.lines } : {}),
          // The file format, so a consumer can pick the SVG for print and the PNG for a tool that takes no vectors.
          ...(format ? { format } : {}),
          media: asset.media,
          page: page.id,
          block: block.id,
          citations: [asset.id],
        };
        byUrl.set(key, entry);
        (entry.role === "logo" ? logos : imagery).push(entry);
      }
    }
  }
  // A primary variant sorts first so a consumer that takes the first logo is right by default.
  const byPrimary = (left, right) => Number(Boolean(right.primary)) - Number(Boolean(left.primary));
  logos.sort(byPrimary);
  imagery.sort(byPrimary);

  const warnings = [...resolvedGuidance.warnings];
  if (!logos.length) warnings.push('no asset is annotated data-timds-role="logo"; the brand kit has no logo');

  const roles = {};
  const fontSources = resolveFontSources(tokens.roles ?? {}, fonts);
  for (const [role, entry] of Object.entries(tokens.roles ?? {})) roles[role] = { ...entry, ...(fontSources.resolved[role] ?? {}) };
  for (const { role, family } of fontSources.unsourced) {
    warnings.push(`font role ${role} (${family}) has no source: no loaded stylesheet declares an @font-face for it and no page links an external stylesheet that serves it, so a consumer cannot obtain the font`);
  }
  warnings.push(...auditBrandValues(tokens));

  return {
    kit: {
      schemaVersion: BRAND_KIT_SCHEMA_VERSION,
      system: { id: manifest.systemId, name: manifest.name, version: manifest.version },
      roles,
      ...(tokens.missingRoles?.length ? { missingRoles: tokens.missingRoles } : {}),
      logos,
      imagery,
      guidance: resolvedGuidance.guidance,
    },
    warnings,
  };
}

/** `timds.json brand.guidance`: group name → page or block references, validated. */
export function normalizeBrandGuidance(input, invalid = message => new Error(message)) {
  if (input === undefined || input === null) return {};
  if (!input || Array.isArray(input) || typeof input !== "object") throw invalid("timds.json brand.guidance must be an object of group → block references");
  const guidance = {};
  for (const [group, raw] of Object.entries(input)) {
    if (!GROUP_NAME.test(group)) throw invalid(`timds.json brand.guidance ${group} must be a lowercase name such as voice or compliance`, group);
    const list = Array.isArray(raw) ? raw : [raw];
    const references = [];
    for (const [index, value] of list.entries()) {
      const reference = String(value ?? "").trim();
      if (!reference) continue;
      if (!BLOCK_REFERENCE.test(reference)) throw invalid(`timds.json brand.guidance ${group} reference ${reference} must be page or page#block`, group, ...(Array.isArray(raw) ? [index] : []));
      references.push(reference);
    }
    if (!references.length) throw invalid(`timds.json brand.guidance ${group} must list at least one page or page#block reference`, group);
    guidance[group] = references;
  }
  return guidance;
}

/**
 * Fill every guidance group from the extracted pages: manifest references
 * first, conventions for the rest. A manifest reference that resolves to
 * nothing is an error; an empty conventional `voice` is a warning, since
 * every brand has one somewhere.
 */
export function resolveGuidance(pages, mapping = {}, renderBlock = () => undefined, onError) {
  const byPage = new Map(pages.map((page) => [page.id, page]));
  const entry = (page, block) => ({ id: block.id, page: page.id, title: block.title || "", ...(renderBlock(block) ? { markdown: renderBlock(block) } : {}) });
  const guidance = {};
  const errors = [];
  const warnings = [];
  for (const [group, references] of Object.entries(mapping)) {
    const blocks = [];
    for (const reference of references) {
      const [pageId, anchor] = reference.split("#", 2);
      const page = byPage.get(pageId);
      const fail = message => { errors.push(message); onError?.(group, reference, message); };
      if (!page) {
        fail(`guidance group ${group} references ${reference}, but the artifact has no page ${pageId}`);
        continue;
      }
      const matched = anchor ? page.blocks.filter((block) => block.id === `${pageId}#${anchor}`) : page.blocks;
      if (!matched.length) {
        fail(`guidance group ${group} references ${reference}, but page ${pageId} has no block #${anchor}`);
        continue;
      }
      for (const block of matched) if (!blocks.some((existing) => existing.id === block.id)) blocks.push(entry(page, block));
    }
    guidance[group] = { source: "manifest", blocks };
  }
  for (const [group, matches] of Object.entries(GUIDANCE_CONVENTIONS)) {
    if (guidance[group]) continue;
    const blocks = pages.filter(matches).flatMap((page) => page.blocks.map((block) => entry(page, block)));
    if (blocks.length) guidance[group] = { source: "convention", blocks };
    else if (group === "voice") warnings.push("guidance group voice is empty: no brand/voice page; declare it in timds.json brand.guidance.voice");
  }
  return { guidance, errors, warnings };
}

/** Every media record in a kit — logos, imagery, and each font role's files — for publish-time URL rewriting. */
export function eachBrandKitMedia(kit, visit) {
  for (const entry of [...(kit.logos ?? []), ...(kit.imagery ?? [])]) if (entry?.media) visit(entry.media);
  for (const role of Object.values(kit.roles ?? {})) for (const file of role?.files ?? []) visit(file);
}
