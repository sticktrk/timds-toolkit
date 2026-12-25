# Design System

This EmDash site lives in `site/` of the workspace of the TimDS Design System
`__SYSTEM_ID__` (__SYSTEM_NAME__). The site owns its HTML. Each build reads
shared styles and assets directly from the system, with no pin or sync.
Review and commit the site and system together.

## How the system reaches the site

- **Pages.** `src/pages/[...page].astro` serves the ordinary HTML pages in
  `src/website/pages/`. Edit `index.html` for `/` and `about.html` or
  `about.default.html` for `/about`. Set titles in `src/website/design.json`.
  Only the default state is served. Named states such as `contact.sent.html`
  remain local references. Keep site pages out of the Design System viewer.
- **Layout.** `src/website/layout.html` wraps page content at `{{content}}`
  and supplies the head, header and footer for article, topic and fallback
  404 routes through `src/layouts/Base.astro`. With full-document pages and
  no layout file, the integration uses the home page or first default page
  with its main content removed.
- **Styles.** `/styles/`, `/scripts/` and `/assets/` are the system's
  `src/` folders of those names, and
  `/tokens.css` compiles the system's tokens by the rule its own build uses.
  The site writes no CSS of its own.
- **Base path.** The workspace's dev server (`timds dev` at the repository
  root) serves this site under `/site`. Links in HTML and article bodies
  get that prefix when the page renders. A deployed site runs at `/`.

`astro.config.mjs` names the main design (`designSystem({ design: "__DESIGN_ID__" })`).
A local division using this name reads stylesheet links from the site's
shell. Another local design or a pinned sibling supplies its own reference
styles. Changing the name never switches the site's HTML source.

`sections.json` version 2 permits nested collection prefixes, such as
`/commercial-division/lease-faq/`. Ordinary parent and sibling pages such as
`/commercial-division/` and `/commercial-division/about/` stay public inside
the same site. A public HTML page or native Astro route inside
a collection namespace or `/topics/` is a conflict: check and build refuse it.
Routes injected by another integration are also checked against the owned
namespaces; only the expected Toolkit route and entrypoint pairs are exempt.
Public files in those namespaces and symlinks in route/public directories are
also refused. Dev remains running during a route conflict and returns 503
until it is corrected. Invalid section JSON instead keeps the last validated
configuration and request inventory.
Any HTML samples at `/articles`, `/articles/example-article`, `/topics` and
`/topics/example-topic` remain references. Mark any additional design
sample under `pages` in `src/website/design.json` with its required title
and `site: "reference"`.

```json
{ "pages": { "/commercial-division/lease-faq": { "title": "Lease FAQ list", "site": "reference" } } }
```

The site excludes these references from public routes. Review actual
pages under `/site/`. Only declaration version 2 and section contract 2
are supported.

## Forms

A form in the site's HTML that posts (`<form method="post">`, such as a contact
form) needs a handler in the site before it can send anything. Until it has
one, the page renders the form disabled: every control carries `disabled`,
the form carries `data-timds-form="not-connected"`, and a line inside it
says it is not connected yet. A POST to the address answers 405, so nothing
is taken in and dropped. Forms that read with GET (a search box) and forms
that post to another origin are left as the design wrote them.

For a contact form, use the shared handler in `src/forms/contact.ts`.
Set `data-timds-contact`, a stable `data-timds-contact-id` and
`action="/contact"` with `method="post"`. The page owns the markup.
Declare custom text fields in `src/lib/contact/config.ts` under
`answersByForm`. See [contact setup](docs/emdash-handover.md#contact-forms-and-browser-tags)
for the fields, delivery modes and database migration.

For other workflows, wire a custom handler as follows.

1. Find the address it posts to: its `action` (`/contact`), or the page's
   own address when it has none.
2. Add a module under `src/forms/` named for that address, which exports
   `POST`: `src/forms/contact.ts` for `/contact`, `src/forms/index.ts` for
   `/`, `src/forms/support/request.ts` (or `support/request/index.ts`) for
   `/support/request`.

   ```ts
   // src/forms/contact.ts: the contact form, POST /contact.
   import type { APIContext } from "astro";

   export async function POST({ request }: APIContext) {
     const form = await request.formData();
     // Deliver form.get("name") and form.get("email") where the site keeps
     // them (a store, or a mail or form service this site is configured for),
     // and answer only once that succeeded.
     return new Response(null, { status: 303, headers: { Location: `${import.meta.env.BASE_URL.replace(/\/$/, "")}/contact` } });
   }
   ```

3. Rebuild, or let `astro dev` reload: the form renders enabled, with no
   change to the design, and the integration's middleware
   (`src/integrations/form-dispatch.mjs`) passes each POST to the address on
   to `POST` with the request's context, before any page: a page the site
   has at the same address (`/articles`) still answers its GET, never the
   POST.

The integration decides which forms have a handler from the files in
`src/forms/` each time it builds the pages, in development and in the build
alike. It parses each module and reads its exports, so `export async
function POST`, `export const POST = ...`, `export { handler as POST }` and
`export { POST } from "./elsewhere"` count, and a comment or a string that
mentions POST does not; `export * from` does not either, so name `POST`.
A module that does not export `POST` handles nothing, and one whose `POST`
is not a function when the request comes answers 405 (the server log names
the module), never the page at that address. Two modules for one
address (`contact.ts` and `contact/index.ts`) are an error. If a duplicate is
saved during dev, the server stays running with its last validated inventory
and public routes return 503 until the duplicate is corrected. Correcting it
restores the handler's precedence over pages at that address.

EmDash turns Astro's cross-origin form check off for the whole site, so a
handler receives POSTs from other origins too. A handler that should accept
only this site's own form compares the request's `Origin` header with the
site's origin itself and answers 403 when they differ.

A form's POSTs are its own (with `method="post"`) and each submit button's
with a `formmethod="post"` or a `formaction` of its own; any of them that
reaches an address of this site with no handler disables the whole form.
Under the workspace's `/site` mount the form's `action` and a button's
`formaction` get the prefix like every other link, quoted or not. A design
page that needs more than a POST handler, such as server data on GET, is
ported into an Astro route by hand instead (see the rules below).

## Which change goes where

| Change | Lives in | How it is made |
| --- | --- | --- |
| Articles, topics, bylines, media | The EmDash database | The admin at `/_emdash/admin`, the REST API, or the MCP server at `/_emdash/api/mcp`, as `docs/content-api.md` describes. No commit. |
| Ordinary page HTML, titles and shared shell | This site's `src/website/` | Edit `pages/`, `design.json` or `layout.html`. |
| Native Astro pages and division fragments | This site | Edit the route or the files named by `divisions.json`. Keep reusable design rules on the system's guidance pages. |
| Colors, fonts, spacing, component styles | The system: its tokens and `src/styles/` | One change to the system; the site picks it up. |
| A style the site needs that the system lacks | Added to the system, in the same change | `__SITE_CHECK__`, from the repository root, finds it: a literal that equals a token is rewritten to the token, and anything else is listed for the agent to add to the system, never to the site. |
| What a posting form does with what it receives | `site/src/forms/` | A module named for the form's address that exports `POST` (see "Forms"). Until it exists the form renders disabled. |
| Article routes, serializer, seed, configuration, dependencies | `site/` | A developer change. |

## Rules

- Keep one source per page. A page that needs server data on GET can use
  a native Astro route with the system's classes. Never mirror site pages
  under the Design System's `src/designs/` or guidance pages.
- Never write a color, font or size literal in `site/`. Name the system's
  tokens with `var(--…)`; a value the system lacks is added to the system.
- The article routes (`src/routes/articles/`, `src/pages/topics/`) render on
  the system's classes: `hero`, `section`, `article-list`, `article-card`,
  `article-meta`, `topic-list`, `prose`, `table-scroll`, `button` and
  `button--secondary`. A route whose classes the system's stylesheets do not
  declare has no port to this system yet; port it with the
  `timds-update-design-system` skill.
- Where supported by the site's `docs/article-presentation.md`, an article
  body may name its blocks by `id` (`answer-box`, `detailed-answer`,
  `clock-to-watch`, `cta` and `disclaimer`). The system styles them inside `prose` by
  those ids; a system whose stylesheet lacks those rules shows them as plain
  text until the rules are added to the system.
- The collection, field and taxonomy slugs in `seed/seed.json` are the
  contract writers target (`docs/content-api.md`). Renaming one breaks them.
- `.timds/emdash.json` records the TimDS template version and a hash of
  every file the scaffold wrote from its templates, so a later template
  update can tell an edited file from a stock one. Edit those files when the
  site needs it; the update then leaves them to you.

## Run it locally

```bash
cd site
npm ci
npm run dev -- --port 4380 --host 127.0.0.1     # http://127.0.0.1:4380
```

Open `/_emdash/api/setup/dev-bypass?redirect=/articles/` once on a fresh
checkout: it loads the sample articles into the local database and signs you
in as a development administrator. The route answers only under `npm run dev`.
`.env.example` lists the variables; local values go in `.dev.vars`.

The workspace dev server routes EmDash admin, API and media requests
through `/_emdash/` while site pages live under `/site`. Open the admin at
`/_emdash/admin`. The server prints the address and the local sign-in link.
If a preview link opens a Design System page, add `/site` to the path or
run the site alone as above.

Deploying is in `docs/emdash-handover.md`.
