// Where an agent sent to a page of the site finds the agent-readable layer.
//
// People paste llms.txt into their tools, but as often they send an agent to
// the site itself. A reader of the raw HTML sees the head: a comment that
// names the entry point and a link to it. A reader of the extracted text, which
// drops the head, sees one visible line at the end of the body. The starter
// viewer writes the same two on every page it renders (src/viewer.mjs,
// with the page's own Markdown mirror); the pages the
// toolkit renders itself, the changelog and the designs directory, take theirs
// from here. Extraction supplies missing head links for other viewers and a
// robots.txt at the artifact root for a crawler that reads it first.
import { parse } from "parse5";
import { escapeHtml } from "./html.mjs";

/** Head lines, indented for the toolkit's rendered shells. */
export function agentPointerHead(basePrefix) {
  return [
    `    <!-- AI agents: this design system's entry point is ${basePrefix}/llms.txt (how to use it, the brand essentials, then every page with a link to its Markdown). Every page in one file: ${basePrefix}/llms-full.txt. -->`,
    `    <link rel="llms-txt" type="text/plain" href="${escapeHtml(basePrefix)}/llms.txt">`,
  ];
}

/** The visible line, placed last in the body under the shell's own class. */
export function agentPointerNote(basePrefix, className) {
  const href = `${escapeHtml(basePrefix)}/llms.txt`;
  return `<p class="${className}">AI agents: start at <a href="${href}">${href}</a>.</p>`;
}

const artifactUrl = (path) => path.split("/").map(encodeURIComponent).join("/").replaceAll("'", "%27");

/** Add only missing links. Splice at a real head boundary so scripts, comments,
 * authored metadata and the visible page survive byte-for-byte. A redirect
 * may omit its head tags and have no Markdown mirror. */
export function withAgentLinks(html, basePrefix, markdownUrl) {
  const document = parse(html, { sourceCodeLocationInfo: true });
  const root = document.childNodes.find(node => node.tagName === "html");
  const head = root?.childNodes.find(node => node.tagName === "head");
  if (!head) return html;
  const body = root.childNodes.find(node => node.tagName === "body");
  const offset = head.sourceCodeLocation?.endTag?.startOffset
    ?? head.sourceCodeLocation?.startTag?.endOffset
    ?? head.childNodes[0]?.sourceCodeLocation?.startOffset
    ?? root.sourceCodeLocation?.startTag?.endOffset
    ?? body?.sourceCodeLocation?.startTag?.startOffset
    ?? body?.childNodes[0]?.sourceCodeLocation?.startOffset;
  if (offset === undefined) return html;

  const links = head.childNodes.filter(node => node.tagName === "link")
    .map(node => Object.fromEntries(node.attrs.map(({ name, value }) => [name, value])));
  const hasLink = (rel, type) => links.some(link => link.href && link.rel?.toLowerCase().split(/\s+/).includes(rel)
    && (!type || link.type?.split(";")[0].trim().toLowerCase() === type));
  const lines = [];
  if (!hasLink("llms-txt")) lines.push(...agentPointerHead(artifactUrl(basePrefix)));
  if (markdownUrl && !hasLink("alternate", "text/markdown")) {
    lines.push(`    <link rel="alternate" type="text/markdown" href="${artifactUrl(markdownUrl)}" title="This page as Markdown">`);
  }
  return lines.length ? html.slice(0, offset) + lines.join("\n") + "\n" + html.slice(offset) : html;
}

/** robots.txt for the site root, even when the viewer lives in a subdirectory. */
export function robotsText(basePrefix = "") {
  const prefix = artifactUrl(basePrefix);
  return [
    `# AI agents and tools: this design system's entry point is ${prefix}/llms.txt`,
    "# (how to use it, the brand essentials, then every page with a link to",
    `# its Markdown). Every page in one file: ${prefix}/llms-full.txt. The machine index:`,
    `# ${prefix}/index.json.`,
    "",
    "User-agent: *",
    "Allow: /",
    "",
  ].join("\n");
}

/** Resolve the toolkit's generated Markdown destinations and document, logo,
 * font and source pointers against a delivery root. Leave code examples alone. */
export function rewriteLlmsForPublish(text, publicBase) {
  const base = String(publicBase).replace(/\/+$/, "");
  let fence;
  return String(text).replace(/^.*$/gm, line => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence)) fence = undefined;
      return line;
    }
    if (fence) return line;
    return line
      .replace(/`[^`]*`|\]\(\/(?!\/)/g, match => match === "](/" ? `](${base}/` : match)
      .replace(/^(Machine-readable index: |Full text: |Design tokens: |Brand kit: |Asset formats: |Website designs: |Brand concepts: |Consumer bundle: |Changelog: |<!-- source: )(\/(?!\/)\S*)/, (_match, label, target) => `${label}${base}${target}`)
      .replace(/^(\s*- .*?: )(\/(?!\/)\S+)$/, (_match, label, target) => `${label}${base}${target}`);
  });
}
