// Worker-compatible concept reads. The caller supplies the MCP registration,
// schema implementation, and an authorized resolver for one exact release.
export const CONCEPT_USAGE = "Take colors, fonts and media from the system. Read a concept to learn the direction and its reasons, or because the task is about that concept.";

export function systemStamp(resolved) {
  const layer = resolved.layer;
  return {
    id: layer.system?.id ?? null,
    name: layer.system?.name ?? null,
    version: layer.system?.version ?? null,
    // An unversioned publication is identified by its stamp, not a label.
    ...(!layer.system?.version && layer.provenance?.sourceCommit ? { sourceCommit: layer.provenance.sourceCommit } : {}),
    ...(!layer.system?.version && typeof layer.provenance?.contentDigest === "string" ? { contentDigest: layer.provenance.contentDigest } : {}),
    published: resolved.published ?? null,
    pinned: resolved.pinned ?? null,
    ...(layer.stale ? { stale: true } : {}),
    source: layer.source?.kind ?? null,
    ...(layer.source?.kind === "draft" ? { draft: layer.source.draft, revision: layer.source.revision } : {}),
  };
}

// URLs in a release document can be artifact-root paths or expanded with the
// publication base. A resolver only receives decoded paths within its release.
function conceptArtifactPath(url, bases) {
  if (typeof url !== "string") throw new Error("Missing concept artifact URL");
  const base = bases.find(value => value && url.startsWith(value.replace(/\/+$/, "") + "/"));
  const relative = base ? url.slice(base.replace(/\/+$/, "").length) : url;
  if (!relative.startsWith("/") || /[?#]/.test(relative)) throw new Error("Invalid concept artifact URL");
  return relative.slice(1).split("/").map(segment => {
    const part = decodeURIComponent(segment);
    if (!part || part === "." || part === ".." || /[\\/%?#\u0000-\u001f]/.test(part)) throw new Error("Invalid concept artifact path");
    return part;
  }).join("/");
}

export function registerConceptReadTools({ tool, z, systemFor }) {
  const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
  tool("list_concepts", {
    title: "List brand concepts",
    annotations: READ_ONLY,
    description: `List brand proposals with their id, title, reason, status and page. ${CONCEPT_USAGE}`,
  }, async args => {
    const resolved = await systemFor(args, ["concepts"]);
    const document = resolved.layer.concepts;
    const concepts = (document?.concepts ?? []).map(({ id, title, summary, status, url }) => ({ id, title, summary, status, url }));
    return { system: systemStamp(resolved), base: document?.base ?? null, approved: document?.approved ?? null, total: concepts.length, concepts };
  });

  tool("read_concept", {
    title: "Read a brand concept",
    annotations: READ_ONLY,
    description: `Read a proposal and its ordered pieces. Name an HTML piece by its file to read the mockup source. ${CONCEPT_USAGE}`,
    inputSchema: {
      concept: z.string().min(1).describe("Concept id from list_concepts"),
      piece: z.string().min(1).optional().describe("The file name of an HTML piece"),
    },
  }, async args => {
    const resolved = await systemFor(args, ["concepts"]);
    const document = resolved.layer.concepts;
    let concept = document?.concepts.find(entry => entry.id === args.concept);
    if (!concept) throw Object.assign(new Error(`No concept ${JSON.stringify(args.concept)}; list_concepts shows the directory`), { statusCode: 404 });
    const read = resolved.layer.readConceptFile;
    // Use only files inside the selected concept of this release. A catalog
    // never grants access to another local file or another remote origin.
    let directory;
    const bases = [document.base, resolved.layer.source?.base];
    // A schema 1 index embeds the whole proposal. When its detail document or
    // an HTML piece is missing, unreadable or from another publication, that
    // copy answers, as it did before detail documents existed.
    const embedded = Array.isArray(concept.pieces) ? concept : null;
    if (concept.documentUrl && read) {
      try {
        const index = conceptArtifactPath(document.url, bases);
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(concept.id) || index.split("/").at(-1) !== "concepts.json") throw new Error("Invalid concept index");
        const folder = index.slice(0, -"concepts.json".length) + "concepts/" + concept.id + "/";
        if (conceptArtifactPath(concept.documentUrl, bases) !== folder + "concept.json") throw new Error("Invalid concept document URL");
        const detail = JSON.parse(await read(folder + "concept.json"));
        if (detail.id !== concept.id || detail.digest !== concept.digest || !Array.isArray(detail.pieces)) throw new Error("Concept document differs from the release index");
        concept = detail;
        directory = folder;
      } catch (error) {
        if (!embedded) throw error;
      }
    }
    if (!Array.isArray(concept.pieces)) throw new Error("This catalog requires a per-concept document reader");
    const header = { system: systemStamp(resolved), base: document.base ?? null };
    if (args.piece) {
      const piece = concept.pieces.find(entry => entry.file === args.piece);
      if (directory && piece?.file && /\.html$/i.test(piece.file)) {
        const relative = directory + "pieces/" + piece.file;
        try {
          if (conceptArtifactPath(piece.url, bases) !== relative) throw new Error("Invalid HTML piece URL");
          return { ...header, concept: concept.id, file: piece.file, url: piece.url, html: await read(relative) };
        } catch (error) {
          const html = embedded?.pieces.find(entry => entry.file === piece.file)?.html;
          if (typeof html !== "string") throw error;
          return { ...header, concept: concept.id, file: piece.file, url: piece.url, html };
        }
      }
      if (typeof piece?.html !== "string") throw Object.assign(new Error(`No HTML piece ${JSON.stringify(args.piece)} in concept ${concept.id}`), { statusCode: 404 });
      return { ...header, concept: concept.id, file: piece.file, url: piece.url, html: piece.html };
    }
    return { ...header, concept: { ...concept, pieces: concept.pieces.map(({ html, ...metadata }) => metadata) } };
  });
}
