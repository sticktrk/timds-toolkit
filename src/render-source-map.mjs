// Instrument the original templates before composition, so each instance of a
// shared fragment carries its own origin through substitution and route edits.
// parse5 supplies locations only; never serialize the page through the parser.
import { createHash, randomUUID } from "node:crypto";
import { parse, parseFragment } from "parse5";

const sha256 = text => createHash("sha256").update(text, "utf8").digest("hex");
const scalarSlots = new Set(["name", "description", "version", "title", "copy", "media", "count", "page", "nearest", "canvas"]);
// A span would become literal text in raw-text/RCDATA elements or be discarded
// by the HTML parser in select/table content.
const noInline = new Set([
  "script", "style", "iframe", "xmp", "noembed", "noframes", "plaintext", "noscript",
  "textarea", "title", "option", "optgroup", "select", "table", "tr", "tbody", "thead", "tfoot", "colgroup",
]);

function documentTree(html) {
  const parser = /<(!doctype|html|head|body)\b/i.test(html) ? parse : parseFragment;
  return parser(html, { sourceCodeLocationInfo: true });
}

function applyEdits(html, edits) {
  let result = "", cursor = 0;
  for (const { start, end = start, text } of edits.sort((a, b) => a.start - b.start)) {
    result += html.slice(cursor, start) + text;
    cursor = end;
  }
  return result + html.slice(cursor);
}

function attributeOffset(text, startTag) {
  const end = startTag.endOffset - 1;
  const lastAttributeEnd = Math.max(0, ...Object.values(startTag.attrs ?? {}).map(attribute => attribute.endOffset));
  return text[end - 1] === "/" && lastAttributeEnd <= end - 1 ? end - 1 : end;
}

const generated = origin => ({ ...origin, kind: "generated", writable: false });

export class RenderSourceMap {
  result = { version: 1, entries: {} };
  // Private render-pass markers can neither collide with authored markup nor
  // be mistaken for a source ID. They never appear in the returned document.
  marker = "data-timds-map-" + randomUUID();
  origins = [];
  revisions = new WeakMap();

  attribute(origin) {
    return ` ${this.marker}="${this.origins.push(origin) - 1}"`;
  }

  json(document, keys, writable = true) {
    const span = document?.span(...keys);
    if (!span) return;
    if (!this.revisions.has(document)) this.revisions.set(document, sha256(document.text));
    return { ...span, revision: this.revisions.get(document), kind: writable ? "json" : "generated", writable };
  }

  // A single scalar slot uses its element's marker. In mixed phrasing content
  // each occurrence gets its own span. Block slots can emit arbitrary markup;
  // temporary comment pairs mark their region without inserting a container.
  template(path, text, pattern, lookup, { releaseLabel = false } = {}) {
    const revision = sha256(text);
    const html = (start, end) => ({ path, revision, start, end, kind: "html", writable: true });
    const edits = [];
    const markedTags = new Map();
    const slot = (match, base) => lookup?.(match[1], match[2]) ??
      generated(html(base + match.index, base + match.index + match[0].length));
    const visit = node => {
      const loc = node.sourceCodeLocation;
      const children = node.content?.childNodes ?? node.childNodes ?? [];
      let origin = loc?.startTag && html(loc.startOffset, loc.endOffset);
      // A leaf such as an image may display a scalar supplied by an attribute.
      if (origin && !children.length) {
        for (const attribute of node.attrs) {
          const range = loc.attrs?.[attribute.name];
          if (!range) continue;
          const raw = text.slice(range.startOffset, range.endOffset);
          const [match] = raw.matchAll(pattern);
          if (match && attribute.value === match[0]) {
            origin = slot(match, range.startOffset);
            break;
          }
        }
      }
      const texts = node.tagName === "script" || node.tagName === "style" ? [] : children.filter(child => child.nodeName === "#text" && child.sourceCodeLocation);
      for (const child of texts) {
        const { startOffset, endOffset } = child.sourceCodeLocation;
        const raw = text.slice(startOffset, endOffset);
        const matches = [...raw.matchAll(pattern)];
        const releaseSlots = releaseLabel ? matches.filter(match => match[1] === "version") : [];
        const whole = children.length === 1 && matches.length === 1 && raw.trim() === matches[0][0];
        if (origin && children.length === 1 && !matches.length && raw.trim()) origin = html(startOffset, endOffset);
        for (const match of matches) {
          const name = match[1];
          const source = slot(match, startOffset);
          const start = startOffset + match.index, end = start + match[0].length;
          if (whole && origin) origin = source;
          if (scalarSlots.has(name)) {
            if (whole && origin) continue;
            // Leave the unversioned viewer's release-label sentence as one text
            // run for versionSlots. Other sentences and versioned pages can
            // expose each individual scalar.
            const inReleaseSentence = releaseSlots.some(other => {
              const between = raw.slice(Math.min(match.index, other.index), Math.max(match.index, other.index));
              return !/[.!?]\s+/.test(between);
            });
            if (inReleaseSentence || noInline.has(node.tagName) || (node.namespaceURI && node.namespaceURI !== "http://www.w3.org/1999/xhtml")) {
              if (origin) origin = generated(origin);
              continue;
            }
            edits.push({ start, text: `<span${this.attribute(source)}>` }, { start: end, text: "</span>" });
          } else if (!noInline.has(node.tagName) && name !== "content") {
            const id = this.origins.push(source) - 1;
            edits.push({ start, text: `<!--${this.marker}:${id}-->` }, { start: end, text: `<!--/${this.marker}-->` });
          }
        }
      }
      if (origin) {
        // The HTML parser can reconstruct an unclosed formatting element in
        // another paragraph. Both DOM elements then share one source start tag.
        if (markedTags.has(loc.startOffset)) {
          this.origins[markedTags.get(loc.startOffset)] = generated(html(loc.startOffset, loc.startTag.endOffset));
        } else {
          markedTags.set(loc.startOffset, this.origins.length);
          edits.push({ start: attributeOffset(text, loc.startTag), text: this.attribute(origin) });
        }
      }
      for (const child of children) if (child.nodeName !== "#text") visit(child);
    };
    visit(documentTree(text));
    return applyEdits(text, edits);
  }

  // Give each final DOM occurrence an ID independent of text, offsets and
  // revision. Generated descendants always get an explicit read-only origin.
  finish(output, html) {
    const edits = [];
    const scopes = [], stack = [];
    const boundaries = new RegExp(`<!--(\\/?)${this.marker}(?::(\\d+))?-->`, "g");
    for (const match of html.matchAll(boundaries)) {
      if (match[1]) stack.pop();
      else stack.push(this.origins[Number(match[2])]);
      scopes.push({ at: match.index, origin: stack.at(-1) });
      edits.push({ start: match.index, end: match.index + match[0].length, text: "" });
    }
    const scopeAt = offset => {
      let lo = 0, hi = scopes.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (scopes[mid].at <= offset) lo = mid + 1;
        else hi = mid;
      }
      return scopes[lo - 1]?.origin;
    };
    const writtenTags = new Set();
    const visit = (node, position, parent, parentScope) => {
      const loc = node.sourceCodeLocation;
      let origin = parent, scope = parentScope;
      if (loc?.startTag) {
        const attr = node.attrs.find(a => a.name === this.marker);
        scope = scopeAt(loc.startOffset);
        const inherited = scope && scope !== parentScope ? scope : parent ?? scope;
        origin = attr ? this.origins[Number(attr.value)] : inherited && generated(inherited);
        if (!writtenTags.has(loc.startOffset)) {
          writtenTags.add(loc.startOffset);
          const existing = loc.attrs?.["data-timds-source"];
          if (existing) edits.push({ start: existing.startOffset, end: existing.endOffset, text: "" });
          if (origin) {
            const id = sha256(output + "\0" + position).slice(0, 32);
            this.result.entries[id] = { output, ...origin };
            const marker = loc.attrs?.[this.marker];
            if (marker) edits.push({ start: marker.startOffset, end: marker.endOffset, text: `data-timds-source="${id}"` });
            else edits.push({ start: attributeOffset(html, loc.startTag), text: ` data-timds-source="${id}"` });
          }
        }
      }
      let index = 0;
      for (const child of node.content?.childNodes ?? node.childNodes ?? []) {
        if (child.tagName) visit(child, position + "/" + index++ + ":" + child.tagName, origin, scope);
      }
    };
    visit(documentTree(html), "", null);
    // HTML parsing may drop a duplicate body or a misplaced tag inside a
    // select. Remove markers from any such authored bytes left outside the DOM.
    return applyEdits(html, edits).replace(new RegExp(` ${this.marker}="\\d+"`, "g"), "");
  }
}
