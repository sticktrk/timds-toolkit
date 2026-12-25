# EmDash site

This folder is an EmDash site inside the workspace of the TimDS Design
System `__SYSTEM_ID__`. Read `DESIGN_SYSTEM.md` before editing. The site owns
its HTML and reads the system's stylesheets and tokens directly.

- Edit ordinary pages in `src/website/pages/`, the shared shell in
  `src/website/layout.html` and page titles in `src/website/design.json`.
  Native Astro pages, division fragments and article templates also live
  here in the site. Keep a single implementation of each route. Document
  reusable rules on the system's guidance pages so agents creating PDFs
  or other collateral can use them without reading the site.

- Content (articles, topics, media) goes through EmDash: the admin, the REST
  API or the MCP server, never a commit. The writer's contract is
  `docs/content-api.md`. Where the site supports `body_html`, valid HTML
  renders with its original bytes. Missing, blank or rejected HTML uses
  the Portable Text body. Read `docs/article-presentation.md` when present
  for article regions, structured metadata, related guides and video.
  Moving pages leaves the site's original content profile and fields intact.
- `sections.json` declares the collections and their address prefixes;
  version 2 permits nested prefixes while ordinary parent and sibling
  pages stay public. Public HTML pages or
  native Astro routes cannot occupy collection namespaces. Mark additional
  design samples with `{ "title": "Sample title", "site": "reference" }`
  in `src/website/design.json` under `pages`. See `DESIGN_SYSTEM.md`.
  Public-file collisions and route/public symlinks are also refused. Only
  declaration version 2 is supported. Invalid section JSON keeps the last
  validated dev inventory; a route conflict returns 503 until corrected.
  `section-schema.json` declares their shared fields and features. After
  editing either, run `npm run sections:sync` here and the consumer check.
  A live database also needs new collections created; a seed is applied only
  during setup. Hosted deployment never changes an existing collection's schema.
- A style the site needs that the system lacks is added to the system in the
  same change: `__SITE_CHECK__`, run from the repository root, finds
  it and says what to add. Never change an existing token's value or an
  existing class's rules.
- A form in `src/website/` that posts (`<form method="post">`) is rendered
  disabled, with a line saying it is not connected yet, until the site has a
  handler for the address it posts to: a module in `src/forms/` named for
  that address (`src/forms/contact.ts` for `/contact`) that exports a `POST`
  function.
  `DESIGN_SYSTEM.md`, "Forms", has the steps. Never add a handler that
  pretends to deliver what it does not. For a marked `POST /contact` form
  use a stable `data-timds-contact-id`. Register private text answers in
  `src/lib/contact/config.ts` under `answersByForm` and check the selected
  delivery mode before launch. Follow `docs/emdash-handover.md`.
- The `timds-consume-design-system` and `timds-update-design-system` skills
  in the repository root's `.agents/skills/` walk through a design change
  and the article routes the system does not style yet.
- The site is its own package: run npm in this folder, not at the workspace
  root. For a standalone deployment, read `docs/emdash-handover.md`.


Optional `divisions.json` mounts owner-authored HTML fragments in
`src/divisions/` with a layout in `src/layouts/` and a selected reference
design. Put division navigation in that layout and expose both its default
and `head` slots. Associate collections by slug while keeping their native
URL patterns and shared schema in the sections files. A layout receives
`context.base` and `context.prefix` for mounted links. Keep styling in the
selected design rather than importing an additional Design System.
That rule also applies to components and stylesheets the layout imports.
Use literal relative local imports; the check, build and dev read the same
dependency graph without executing it. Shared article components must work
with every collection context and the main topic views; their literals are
never automatically rewritten against a single context. Scoped Astro styles
can provide self-contained family navigation without importing system CSS.

## If you use TimDS Cloud

Keep shared design and styling changes in the Design System, site behavior
and routes in `site/`, and article content in EmDash. Run the following
TimDS commands from the Design System workspace.

- Open the local `/site/` route during `timds dev`. After `timds update`,
  open the hosted Site preview from `timds status`. If it returns 503,
  `timds diagnostics` shows the site state and dev output.
- Review the site in the live session before submitting. The submission
  Preview contains the Design System and excludes the site.
- After publication, follow the published commit with the command printed
  by `timds publish`, or use `timds publish --wait-site` to wait inline.
  `timds site show --wait` follows the requested commit to `ready` or
  reports a failure, including build output when available.
  Report deployment complete when the expected commit is `ready`.
