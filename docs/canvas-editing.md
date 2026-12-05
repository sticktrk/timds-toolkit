# Selecting source in a TimDS preview

A canvas editor can request annotated HTML for the starter viewer and for website design pages and states. Both renderers accept a Design System root, such as the standalone checkout or the `design-system/` folder in an embedded checkout.

```js
import { renderSite } from "@dtconcepts/timds/viewer";
import { renderDesigns } from "@dtconcepts/timds/designs";

const site = await renderSite(root, { sourceMap: true });
const designs = await renderDesigns({ designSystemRoot: root, sourceMap: true });
const html = site.files.get("brand/color/index.html");
```

Display the HTML from `files`. For a selection, find the nearest element with `data-timds-source` and look up its attribute value in the **same render result’s** `sourceMap.entries`. For a text node, start with its parent element. `renderDesigns` returns `null` when the workspace has no designs or reserved designs directory. The generated designs directory and journey storyboards have no selectable authored page.

## Reading a range

A version 1 map has the shape `{ version: 1, entries: { [id]: entry } }`. IDs are opaque. Instances of the same slot have distinct IDs, even where they resolve to the same source range. An occurrence retains its ID across text edits that leave its position in the rendered element tree intact. Moving a page or restructuring its elements can change IDs.

| Field | Meaning |
| --- | --- |
| `output` | Artifact-relative HTML filename for this occurrence. |
| `path` | Source filename relative to the Design System root passed to the renderer. |
| `revision` | Lowercase hexadecimal SHA-256 digest of the UTF-8 source file used by this render. |
| `start`, `end` | Zero-based offsets in UTF-16 code units over the decoded file, including its original line endings. The start is inclusive and the end exclusive. JavaScript’s `source.slice(start, end)` returns the exact range. |
| `kind` | `html` identifies authored markup or text, `json` an authored JSON value, and `generated` the source behind computed output. |
| `writable` | Whether an editor can replace this source range directly. A read-only range is a jump target. |

Read the source file and check its digest before applying an edit. If the revision changed, rerender and resolve the ID again. A simple HTML text element points to its raw text, including entity spellings. A structural element can point to the whole tag or subtree. Inspect that range before replacing it. If the browser reconstructs a misnested formatting element, the resulting occurrences share a read-only range for its authored tag. JSON string ranges include the quotes and escapes, so use `JSON.stringify(newValue)` when replacing one. A generated token value cell points into the authored token group (or `tokens.json` on a single-file system). Open that definition to edit the token.

## Using the dev server

Start the stock viewer with `npm run timds -- dev --source-map` or `timds-cli dev --source-map`. Each mapped HTML response carries an HTTP `Link` header with `rel="describedby"`. Resolve its URL against the page URL to fetch the exact JSON map for that response. A server restarted with a different map returns HTTP 409 for the old URL. Reload the page and follow its new link before applying an edit.

```js
const page = await fetch("/brand/color/");
const html = await page.text();
const link = /<([^>]+)>; rel="describedby"/.exec(page.headers.get("link"));
if (!link) throw new Error("This preview has no source map");
const response = await fetch(new URL(link[1], page.url));
if (!response.ok) throw new Error("Reload the preview before editing");
const map = await response.json();
```

For manual inspection, `/brand/color/?timds-source-map` returns the current map for `/brand/color/`. The HTML and JSON responses work without JavaScript. An unmapped page or a page replaced by a workspace build step returns HTTP 404 for a map request.

The stock server builds once at startup. Restart it after editing source to get the next revision, or call the render functions again in an editor that manages its own preview. A custom dev command receives `TIMDS_DEV_SOURCE_MAP=1` when the flag is set. The server keeps the annotated HTML and maps in memory. Normal builds and static artifacts contain the published markup.

## Selecting a CMS field

For a CMS-backed page on an EmDash site, request its signed private preview. The response contains the rendered body and EmDash field references. These identify the collection, canonical entry ID and backing field to read or update through EmDash. [Private preview requests](../templates/emdash/site/docs/content-api.md#read-the-fields-in-a-private-preview)
