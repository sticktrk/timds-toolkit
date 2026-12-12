# Brand concepts

A concept proposes a brand direction and records the pieces that show it. The system's tokens define its colors and type. Take colors, fonts and media from the system. Read a concept to learn the direction and its reasons, or because the task is about that concept.

## Author a direction

Put one proposal in `src/concepts/<id>/`. Use lowercase ASCII letters and digits with single hyphens between words. Keep that id through revisions and never reuse a published id. Both starters include a small `sample` direction you can edit or remove. Existing systems can run `timds concepts init` to add the sample. Use `timds concepts add ./field-notes --id field-notes` to import a manifest, its validated pieces and their local dependencies. Other files stay in the input folder.

A minimal `concept.json` for a folder containing a `mark.svg` reads:

```json
{
  "schemaVersion": 1,
  "title": "Trail markers",
  "summary": "An alpine trail marker anchors a field journal.",
  "pieces": [{ "kind": "logo", "file": "mark.svg", "alt": "Three ridges above a pine line" }]
}
```

Each concept has a title, summary and at least one ordered piece. Set `status` to `proposed` (the default), `approved` or `archived`. A system can have one approved concept at a time. The optional `decided` field gives the decision date as `YYYY-MM-DD`. A revision keeps its id. A new direction gets a new id. Hiding archives a concept. Everyone who can read a release can still see its archived concepts. Run `timds concepts list` to see every id, title, status, piece count and size. The size counts rendered pieces, their local dependencies and each referenced catalog image once. Run `timds concepts hide ID` to archive a proposal and record today’s decision date. The command refuses the approved direction. Restore a hidden direction to `proposed` before approving it. A system supports 200 concepts and warns from 100.

The optional `created` date uses `YYYY-MM-DD`. The optional `origin` records `by` (generator, agent or designer), and can include `from` (the id of an earlier direction) and a short `note`.

Optional fields record the proposal's foundations:

- `colors.roles` maps brand-kit role names to six-digit hex colors. `colors.palette` lists swatches as `{ "name": "Pine", "hex": "#25372E" }`.
- `fonts` names display, body and optional label faces with a family and weight. `voice` is an array of short phrases.
- Each piece has a `kind` and exactly one of `file` (a local path) or `media` (a catalog key), with optional `alt`, `caption`, `label`, `side`, `ground` or `height`. Give images alt text that describes the piece.

The supported kinds are website, logo, card, social, photo, merch, pattern and other. Keep HTML, CSS, SVG and WOFF2 assets in the concept folder. Existing local PNG, JPEG and WebP pieces also work. For new raster pieces, put published PNG, JPEG or WebP records in the key map at `media/concepts.json`. Running `timds assets add FILE --key concepts.ridge.photo --publish` writes the record there in either layout: a key in the `concepts` group goes to that file whether the system keeps grouped `media/` files or a single `media.json`, and a record already in it stays there. With grouped files, a nested group under `media/concepts/` holds concept media too. Concept media never enters the consumer bundle, `brand.json` or the brand essentials in `llms.txt`, and a key or asset id may appear in only one media file. For example, a piece can use `{"kind":"photo","media":"concepts.ridge.photo","alt":"A trail along the ridge"}`. A mockup can use `<img src="{{media:concepts.ridge.photo}}" alt="A ridge">` or `url("{{media:concepts.ridge.photo}}")` in CSS. These tokens resolve to the catalog URL during the build. Use immutable media addresses when a different image replaces an earlier one. All other file references stay inside the concept folder. Mockups run in script-free sandboxed frames.

A concept accepts up to 60 pieces, up to 512 KiB per HTML mockup and 8 MiB per local image. Each built direction publishes a `concepts/<id>/concept.json` document with the concept fields and the URL, byte length and SHA-256 of each piece. A media-backed piece's `url` is the catalog's absolute https URL. Every other piece URL is a path from the artifact root, such as `/concepts/<id>/pieces/<file>`, which a published reader resolves against the publication base. The catalog's `documentUrl` names it. Its `digest` covers the source manifest, pieces and referenced assets, so readers can compare a direction across releases. Readers should use the detail document and fetch any HTML they need from the piece URL. The schema 2 index contains the id, title, summary, status, dates, lead piece, page and document addresses, and digest. It must fit 11,997,952 bytes before publication, leaving 2,048 bytes for the publication base. Older schema 1 indexes embed HTML and may predate the separate concept document.

## Review and reference

Open `/concepts/` in the preview. The directory puts the approved direction first, orders proposals by creation date with the newest first, and folds archived directions under Hidden. Each direction has a permanent page at `/concepts/<id>/` with anchors for the kinds it contains. Every status, including archived, is published with the artifact. Keep private working material out of a public release.

Use `{{concept:field-notes}}` in a page to show a card. `{{concepts}}` lists visible cards, `{{concepts:approved}}` selects a status, `{{concepts:archived}}` lists hidden cards, and `{{count:concepts}}` renders the number of concepts, hidden ones included, as the index counts them. When every concept is hidden, `{{concepts}}` says there are no visible concepts. Run `timds check` to validate sources, build the section, and refresh its Markdown mirrors and `concepts.json`. Unknown optional manifest keys produce a warning so later readers can extend schema version 1. A versioned system with any concepts and no approved direction also gets a warning, even when all are archived.

Code imports the shared reader, normalizer and vocabulary from `@dtconcepts/timds/concepts`. MCP clients use `list_concepts` and `read_concept`. A structure offshoot starts without its parent's proposals, and parent feed and starter sync leave the child's concepts alone. Consumer bundles omit concept sources and previews.
