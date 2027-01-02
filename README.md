# TimDS Toolkit

`@dtconcepts/timds` is an open-source toolkit for repository-owned Design
Systems: a versioned CLI, the repository contract, templates and a starter
scaffold, a machine-readable derived layer, MCP servers, AI agent skills, and a
contract-driven video engine. Video is part of this package; there is no
companion runtime package for clients to install or copy.

Everything in this README up to [TimDS Cloud](#timds-cloud) works with a local
or Git checkout and no host. TimDS Cloud, the optional hosted service (hosted
editing sessions, Studio review, publication, media storage and hosted MCP),
is described in one section at the end and in
[docs/timds-cloud.md](docs/timds-cloud.md).

Npm client repositories select the bounded `0.1.x` package line in
`devDependencies`. The lockfile records the exact resolved release. The CLI runs
from `node_modules`; client Git repositories do not carry a copied `.timds/cli`
tree. TimDS also installs the managed skills under `.agents/skills/` (the
editing and video procedures and the four designer skills) and
`.timds/installation.json` for fleet/version inspection.

## Standalone executable

The `timds-cli` release download includes its JavaScript runtime and production
dependencies. Stock Design Systems build, check, preview, serve MCP and render
video without separately installing Node, npm, npx or Bun. Native macOS arm64
and Linux x64 releases are gated by clean-machine smoke tests. Custom product
builds keep their declared tools; browser and media operations retain their
listed platform prerequisites.

Follow the [download and installation guide](docs/binary-installation.md) for
checksums, PATH setup, an exact workspace pin, explicit npm adoption, upgrades
and rollback. [Packaging details](docs/binary-packaging.md) cover runtime pins,
cache integrity, platform requirements and signing. Existing npm installations
and package imports keep their current contract.

## Add TimDS to a repository

Bootstrap with `@latest`, or resolve and use one exact release. Once the
repository exists, use its selected toolkit command and commit the exact
lockfile; npm scaffolds retain the bounded `0.1.x` dependency requirement.

Create a preferred standalone Design System repository:

```bash
npx --yes @dtconcepts/timds@latest init --standalone --root /path/to/client-design-system
cd /path/to/client-design-system
git init -b main   # only when the destination is not already a Git repository
npm install
npm run timds -- doctor
npm run timds -- check
git add --all
git commit -m "Initialize TimDS design system"
```

To link a standalone Design System to a product repository that consumes it,
declare the consumer during initialization:

```bash
npx --yes @dtconcepts/timds@latest init --standalone \
  --root /path/to/client-design-system \
  --consumer-repository OWNER/CLIENT-SITE \
  --consumer-branch main \
  --consumer-path design-system
```

Add the Design System to that consumer with a same-host relative URL (for
example `../client-design-system.git`), then configure the Design System
repository secret `TIMDS_CONSUMER_TOKEN` with contents and pull-request access
to the consumer. Every accepted change on `main` becomes a dated release
(`YYYY.MM.DD-N`, the UTC day and the release number that day): TimDS
synchronizes the version, publishes that exact commit, then opens or refreshes
a pull request in the consumer that moves its pin to the release. A consumer
with a published pin (`designSystem.version` in `timds.consumer.json`, the
form `consumer init` writes) is moved through its own toolkit, which fetches
and verifies the published bundle; a consumer that still carries the system
as a git submodule has its gitlink advanced to the exact commit. Neither
depends on a release tag.

Create an embedded root `design-system/` contract in an existing client app:

```bash
npx --yes @dtconcepts/timds@latest init --root /path/to/client-application
cd /path/to/client-application
npm install
npm run timds -- doctor
npm run timds -- check
```

New contracts include authored viewer pages and styles, build/check/dev stubs
that call the package renderer, starter tokens, and a validated initial artifact. They also include
the agent entry points: `AGENTS.md` (the working contract: a start sequence,
a map of the scaffold, how pages reach the machine-readable layer, a first
design pass, and the protected tooling), a `CLAUDE.md` that imports it for
Claude Code, and the managed skills under `.agents/skills/` (linked from
`.claude/skills` so Claude Code lists them as slash commands): the editing
and video procedures, and four designer skills, `design-start`,
`design-media`, `design-ship`, and `design-handoff`, that run the toolkit
for the designer at each moment of the work. An agent can
start designing from `AGENTS.md` alone. The initializer also
adds the appropriate dependency and artifact ignore rules, so after
`npm install` creates the exact lockfile, `git add --all` is safe. Commit
`package.json`, the lockfile, `.agents/skills/`, the Design System contract,
and the TimDS workflow. Do not commit `node_modules`.

The ordinary starter is organized as views (Brand, Web DS, Digital DS, Social
DS, Print DS, Use) declared in `src/site.json`, each a list of authored or
`planned` pages rendered into one shared shell. It opens on the Use view's
own page, a portal landing (`"layout": "landing"`, rendered without the side
navigation). The social, digital and print cards preview each format at
its catalog proportions and open that preset in Compose. They use the
system name until a local logo is available. Optional `headlines` and
`ctas` in `src/copy.json` supply text, one line per sample. Missing lines
use stock copy. Starter sync refreshes the ordinary landing while it is
unmodified and preserves authored landings.
`use/compose` is the composer, promoted as "Start making" in the app bar of
every page, with every entry of `src/formats.json` as a preset. When the host
asks for a human check, the first message in a conversation needs a fresh
check on each attempt. A failed check keeps the draft. Follow-up messages
use the same conversation until the visitor selects **Start over**. Print
presets show the trim dimensions in inches alongside the PNG proof.
`use/install` explains each way to consume the published system. The scaffold also carries
a `CHANGELOG.md`: notes go under `## Unreleased`, a release rolls them under
its dated version, the built system renders the history at `/changelog/`
(linked from the version chip in the app bar) and publishes it as
`changelog.json`. Where `CHANGELOG.md` exists, `submit` requires an
Unreleased note. Git submission skips this check when the only changes
are within the workspace site. Hosted submission still checks it.

`init --starter brand-kit` scaffolds the second starter instead: a
slot-driven brand kit for a website-to-kit parent, with nine channel views
(Brand, Web, Social, Ads, Email, Print, Events, Decks, Use), an authored
Voice page, copy slots in `src/copy.json`, media slots, template formats
rendered in Minimal, Accent, Bold and Photo treatments, and a seeded website
design with general pages, article and topic references, and journeys.
Its slot contract is exported as `@dtconcepts/timds/brand-kit`;
`.timds/starter.json` records the kind. Starter sync keeps its plumbing and
catalogs current; kit pages are seed-only and become authored source after
init, so no upgrade refreshes them. See [the brand kit](docs/brand-kit.md);
it can also generate [Shopify and WordPress themes and a Squarespace style kit](docs/themes.md)
from its slots.

## Designer workflow

The designer directs the agent; the agent runs these commands. For npm
installations, configure repository access and Node.js 20.10 or newer:

```bash
git clone git@github.com:ORG/CLIENT-design-system.git
cd CLIENT-design-system
npm ci
npm run timds -- doctor
npm run timds -- dev
```

`dev` starts the framework authoring server declared in `timds.json`; the
stock starter's server also serves a [workspace site](docs/emdash.md#one-dev-server)
under `/site/` on the same port. Use
`npm run timds -- preview` to inspect the exact static artifact that TimDS will
serve. Make ordinary changes in authored source, tokens, docs, components, and
small optimized assets. Never hand-edit generated `dist/`.

Canvas editors can start the stock viewer with `npm run timds -- dev --source-map`
to resolve selections to revision-checked source ranges in pages, layouts and
JSON files. See [selecting source in a TimDS preview](docs/canvas-editing.md).

Before review:

```bash
npm run timds -- check
npm run timds -- preview
npm run timds -- diff
```

When explicitly asked to submit:

```bash
npm run timds -- submit --message "Describe the design-system change"
```

This validates the artifact, creates or uses a `design-system/<change>` branch,
pushes it, and opens a draft pull request against the default branch. It does
not merge or publish without separate authorization, and it refuses a change
whose `CHANGELOG.md` has no note under `## Unreleased`, unless every change is
inside the system's [workspace site](docs/emdash.md#two-builds-in-one-repository)
(`site/`), which it carries with the system.

## Agent skills

Design System repositories carry managed skills under `.agents/skills/`.
The toolkit links `.claude/skills` when that path is free. The set includes
`timds-edit-design-system` and `timds-create-video`, the
editing and video procedures, and four designer skills, `design-start`,
`design-media`, `design-ship`, and `design-handoff`, that run the toolkit for
the designer at each moment of the work. `init` writes them and `upgrade`
refreshes them; see [Upgrade a client repository](#upgrade-a-client-repository).
A consumer repository carries `timds-consume-design-system` and
`timds-update-design-system`, written by `consumer init` and refreshed by
`upgrade` there. For a workspace site, scaffolding renders those two
skills in the Design System repository with the site's paths and source
checks. Bring them forward with the site templates.

To install skills in a separate agent workspace, run the following command.

```sh
npx --yes @dtconcepts/timds@latest skills install
```

This installs `timds-edit-design-system`, the four designer skills,
`operate-timds-agents` and `timds-publish-unattended` into `.agents/skills/`,
`.claude/skills/` and `.cursor/skills/` and records every written file's digest
in `.timds/skills.json`. `--global` writes those skill directories under the
home folder and records digests in `$XDG_CONFIG_HOME/timds/skills.json`
(default `~/.config/timds/skills.json`). Rerun the same command at `@latest` to refresh:
unmodified files are replaced, files a release no longer ships are removed,
and a file someone edited is kept and reported unless `--force`. The command
refuses to run in a Design System repository, a consumer repository or a
hosted session workspace. Repository skills belong to `init`, `consumer init`
and `upgrade`. See [TimDS Cloud](#timds-cloud) for the hosted skills.

An agent starts with the workspace's `AGENTS.md` and installed skill, then
checks the selected CLI's help before using a command. Use `npm run timds --`
in a local/Git npm repository and `timds-cli` in a binary repository; do not substitute
an independently installed CLI for the repository's selected release.
`--root PATH` selects the workspace explicitly. `--help` lists implemented
commands and flags; `consumer --help` and `video --help` cover those families.
There is no separate man page.

For automation, use `doctor --json` to inspect a Design System and
`consumer check --no-fix --json` to inspect a product. In a workspace site,
ordinary `consumer check` can rewrite eligible literal styles to tokens;
`--no-fix` reports them without rewriting. `starter status --json` reports
the starter floor and pending decisions; `upgrade --json` and `feed --json`
return structured reports with failure codes. Only request `--json` where
the command's help lists it, and check the process exit status as well as the
report. When capturing JSON through npm, use
`npm --silent run timds -- COMMAND --json` to suppress npm's lifecycle banner.
Read the installed skill for the authorized edit surface and delivery
steps; a proposed command in a design document is not an available capability.

`check --json` writes one JSON report to standard output, including on a failed
check. The CLI and `runStructuredCheck` from `@dtconcepts/timds/mcp` share
the report. Its `status` is `passed`, `warnings`, or `failed`. A failed CLI
check exits nonzero. Read `findings` to display a diagnostic or open its source.

```json
{"severity":"error","message":"Unknown token reference --missing","path":"tokens/color.json","line":4}
```

Paths start at the workspace repository root and lines start at one. Grouped
token findings link to their authored group file. Single-file systems link to
`tokens.json`. A CSS variable supplied outside a single-file token map can
produce a warning. Workspace failures and build tools that supply only a message
have no source coordinates. The `errors` and `warnings` arrays retain text
messages for existing readers. The report also includes the tail of the build log.

## Machine-readable artifacts

A design system is read by agents and downstream pipelines as well as by people.
`check` and `extract` derive that view from the built artifact, so no design
system has to maintain a parallel hand-written JSON file:

```bash
npm run timds -- extract
```

Beside the published pages this writes `index.json` (the structured tree, with
assets joined to their media records), `tokens.json` (the design tokens),
`brand.json` (the brand kit), `formats.json` (the asset format catalog, when
the system keeps one), `designs.json` (the website designs, their pages and
journeys), `changelog.json` (the release history, beside the rendered
`/changelog/` page), `bundle.json` (the consumer bundle's digests, when the
manifest declares `bundle.include`), `llms.txt` (the brand essentials and
the page index), and `llms-full.txt` (every page in one file). Each guidance
page has a Markdown mirror beside it. For example, `voice/index.html` maps to
`voice/index.md` and `color.html` maps to `color.md`.
Every record carries a stable id such as `social/shorts#safe-zones/bottom-band`,
so an agent can cite a rule and a reviewer can resolve the citation.

`tokens.json` is read from the stylesheets the built pages actually load —
linked files, their `@import`s, and inline `<style>` blocks — never from
authored source. Every CSS custom property is recorded with the selector and
conditional at-rules it sits under, its `var()` chain resolved (own scope
first, then `:root`), and a coarse kind such as `color`, `font-family`, or
`length`. A theme scope like `[data-theme=dark]` or `.theme-admin` appears as
its own records, so a consumer can ask for the base brand or a specific
theme. Because the values come from the same CSS the pages render with, the
tokens cannot drift from the system; there is no file to keep in sync.

`tokens.json` also fills a small set of **brand roles** so a consumer can ask
for "the accent color" or "the display font" without knowing a system's token
names: `color.background`, `color.panel`, `color.accent`, `color.text`,
`color.muted`, `font.display`, `font.body`, and `font.ui`. Each role is filled
by convention from the `:root` scope — `--color-accent`, `--accent`, or
`--primary` for the accent, `--font-display` or `--font-serif` for the display
face, and so on — and `check` reports any role nothing fills. A system whose
names differ maps the role in `timds.json`; the mapping names the token, never
the value, so the value still comes from the CSS:

```json
"brand": {
  "roles": {
    "color.accent": "--gold-300",
    "font.ui": "--font-sans"
  }
}
```

`check` fails when a mapped token is not declared on `:root` or is not the
role's kind. Additional `color.*` and `font.*` roles may be mapped the same way.

`brand.json` is the **brand kit**: the role colors and fonts above plus every
logo and image the pages present as brand material. Pages already show each
logo variant and hero photograph; a `data-timds-role` annotation on that
markup — on the image, its figure, or any wrapper — is what puts the same
asset in the kit, so the kit is generated from the page a designer already
maintains:

```html
<div data-timds-role="logo primary" data-timds-lockup="horizontal" data-timds-on="light">
  <img src="/design-system/logo-colour.svg" alt="Colour logo">
</div>
<img src="/design-system/logo-white.svg" alt="White logo"
     data-timds-role="logo" data-timds-variant="white" data-timds-on="dark">
<figure data-timds-role="photo" data-timds-tags="hero, family">…</figure>
```

`logo` fills `logos`; any other role — `photo`, `illustration`, `graphic`,
`icon`, `pattern` — fills `imagery` under that role. `variant`, `lockup`, `on`
(the background the variant is for), and `tags` are free lowercase qualifiers,
and the `primary` flag sorts a variant first. An asset shown on several pages
appears once with every citation, and each carries the file `format` its URL
implies (`svg`, `png`, …). `check` warns when no logo is annotated.

A font is only usable outside the browser when the face can be obtained, so
each `font.*` role in the kit also names its `family` and where to get it:
`files`, the `@font-face` sources the loaded stylesheets declare for the
family (published with the logos, by weight and style); `stylesheets`, the
external stylesheets the pages link that serve it (a font service); and for
Google Fonts a `specimen` page to download it by hand. `check` warns about a
font role with none of these unless it is a conventional system stack.
Generic stacks and web-safe families use the device's fonts and may render
with a platform fallback; named platform-specific faces still need a source.

The kit's **guidance groups** are the pages a consumer reads before producing
anything. By convention `voice` is the `brand/voice` page and `compliance` is
every page named `compliance`, each block carried with its Markdown so the kit
answers "how does this brand speak" on its own. `timds.json` overrides a group
or adds one with `page` or `page#block` references, which `check` verifies
against the extracted index:

```json
"brand": {
  "guidance": {
    "voice": ["brand/voice#clear", "social/voice"],
    "shorts": ["social/shorts#authoring"]
  }
}
```

### Asset formats and the public link

A system that keeps an asset format catalog at `src/formats.json` (the
starter does: print sheets in inches, screen canvases in pixels, each tied to
the page that shows it) gets `formats.json` beside `brand.json`, so a consumer
can ask for "the business card" and receive its size, bleed, safe margin, and
stock, not a page to scrape. `check` validates the catalog and warns about a
format whose page is not built unless `src/site.json` explicitly marks it
planned. Planned entries carry `planned: true` without a page link, so the
catalog still gives their production sizes. `@dtconcepts/timds/formats`
exports the reader and the validator.

`llms.txt` is the one URL a person pastes into any AI tool. It opens with how
to use the file, then the brand essentials — every role color as hex, every
font with its family and the files or service that provide it, every logo by
variant with its URL, and every asset format with its size — and only then the
page directory. `llms-full.txt` beside it is every page's Markdown in one
file, for a tool that reads a single URL. Both are rewritten to absolute URLs
on publish, so nothing in them depends on a viewer origin.

People send agents to the site as often as to `llms.txt`, so every page the
starter viewer renders points at it from both places an agent reads: the head
holds a comment naming the entry point, a `<link rel="llms-txt">` to it, and a
`<link rel="alternate" type="text/markdown">` to that page's own mirror; the
body ends with one visible line saying the same, outside `<main>` so the
mirrors stay free of it. The changelog page and the designs directory also
link to `llms.txt`. An authored design is published as written.

For a custom viewer, `check` and `extract` add missing discovery links to the
HTML head of the built entry and guidance pages. They keep existing links and
visible content intact. A redirect with no mirror gets only the `llms.txt`
link. HTML selected for the consumer bundle keeps its original bytes.
The files follow `artifact.entry`. For example, `guide/index.html` puts the
agent directory at `/guide/llms.txt`. TimDS names this path in `/robots.txt`
at the artifact root and keeps an existing `robots.txt` unchanged.

Hosts can use `@dtconcepts/timds/agent-pointers` to add discovery links to
earlier builds. Pass unescaped paths to
`withAgentLinks(html, "/guide", "/guide/color.md")` before rebasing HTML
links for delivery. Use an empty prefix for a root viewer and omit the last
argument when there is no mirror. `rewriteLlmsForPublish(text, publicBase)`
resolves generated links in the agent files against the publication URL
while preserving code examples.


### The blog posting template

A system that publishes articles keeps its blog template at
`src/posting/blog.json` (the starters do): the named blocks of an article in
page order, each block's element and fixed heading, and what each block is
for. The designer owns that layout and a publishing engine owns the content:
it asks its writer for content only and builds the HTML from the file, with
no class. The system's stylesheet styles each block
by its id (`.prose #answer-box`), `{{posting:preview}}` and
`{{posting:blocks}}` show the template on a page with those styles (the
starters' Web → Components page does), and the consumer bundle carries the
file without a `bundle.include` pattern naming it, so a publishing engine and
a website read the bytes a release published. `check` refuses a file a reader
could not use and warns about a block no bundled stylesheet styles, a key it
does not know, and a template in a system with no bundle. Every system's file
has the same structure and the structure only grows; see
[`docs/posting-template.md`](docs/posting-template.md).
`@dtconcepts/timds/posting` exports the reader.

### The consumer bundle

A website needs a handful of what a Design System holds: its stylesheets, a
behaviour script, the logos and small assets. `timds.json` names them with
globs relative to the Design System root:

```json
"bundle": {
  "include": ["src/styles/ds/**", "public/ds-marketing.js", "public/design-system/**"],
  "exclude": ["public/design-system/brand/**"]
}
```

`check` copies the matches into `<entry>/bundle/` under their source paths
and writes `bundle.json` beside `brand.json`: every file with its size and
digest, and where it sits. Paths mirror the source tree on purpose, so a
developer who symlinks a website's bundle location to a Design System
checkout serves the same paths live. A pattern under `dist/` is allowed, for
a built file such as the starter's `tokens.css`; `node_modules/`, local
media, and the bundle's own output are never bundled, a symbolic link or an
empty file is skipped with a warning, and a pattern that matches nothing fails `check`.
`extract --publish` uploads the bundle under the current prefix and again
under an immutable `v/<version>/` prefix; `bundle.json` names that copy as
`versioned`, and a website pins it, so a release can never change what a
pinned site loads. Publishing checks the existing versioned manifest before
uploading: changed bundle files or an existing design-route summary require
a new Design System version, and a stale local bundle must be rebuilt.
`current` pins read the provenance stamp, then fetch that version's immutable
bundle rather than the mutable current copy. `@dtconcepts/timds/bundle` exports the builder and the
validator.

`version` in `timds.json` is optional. A system that leaves it out is
unversioned: its host names each publication after the fact, and nothing it
builds carries a version. Its documents (`bundle.json`, `index.json`,
`brand.json` and the rest) have a `system` of `{ id, name }` with no `version`
field, the stock pages build each sentence holding `{{version}}` (the app
bar's chip, the Use card, the Install note) as a hidden slot that the page
fills from its own response's `X-TimDS-Version` header, so a hosted system
shows the dated label its host assigned and a host or preview that sends no
valid label shows nothing there, and `extract --publish`
uploads the bundle at its current prefix only, with no `v/<version>/` copy
and `versioned: null` in the published `bundle.json`; the immutability guard
applies only to a versioned system. `check` and `extract --publish` still
refuse an artifact stamped with a different version than `timds.json`
declares, including a version on one side only. A merge release
(`scripts/prepare-merge-release.mjs`) bumps nothing for an unversioned system
and leaves the notes under `## Unreleased`, so the built changelog lists only
the releases the file already names. Standalone validation accepts this shape;
the package and lockfile keep their own version rather than tracking a missing
system version. To restore dated releases, an operator explicitly declares the
first version, synchronizes the package and lockfile, and adds its changelog
section before merging. A declared `version` otherwise behaves as it always has.

### Brand concepts

Store proposals under `src/concepts/<id>/` and review them in the system's Concepts view. The toolkit checks local mockups, publishes each direction and its pieces, and exposes the proposals through `concepts.json` and the read MCP server. Both starters include one editable sample. See [Brand concepts](docs/concepts.md) for the manifest, CLI and page placeholders.

### Website designs

For a [workspace site](docs/emdash.md#where-to-edit-a-page), keep one
authored source per page in `site/`, with articles in EmDash. Shared
components, styles, tokens and guidance stay in the system. Optional
designs can document states or serve as a reference for another product.
Older sites can still render directly from a design until migration.

Designers author those screens under `src/designs/<design>/` in HTML with
JavaScript on the system's own stylesheets. `design.json` names the design,
an optional `layout.html` is the shell, and `pages/` holds one file per
route and state (`index.html` is `/`, `contact.html` is `/contact`,
`contact.sent.html` is `/contact` after the form is sent).

Design pages a visitor moves through in order (a funnel, a checkout, a form with its
states, an onboarding) are declared as journeys in `design.json` when they are
added, so the order is data every consumer can read rather than something a
reader infers from alphabetical route lists:

```json
"journeys": [
  {
    "id": "checkout",
    "title": "Buying a plan",
    "summary": "From the pricing page to the paid confirmation.",
    "steps": [
      { "title": "Choose", "screens": [{ "page": "/pricing" }] },
      {
        "title": "Pay",
        "summary": "The form, then the wait for the payment provider.",
        "screens": [
          { "page": "/checkout", "label": "Checkout" },
          { "page": "/checkout", "state": "pending", "note": "While the payment is checked." },
          { "page": "/checkout", "state": "sent", "label": "Paid" }
        ],
        "branches": [{ "page": "/checkout", "state": "error", "label": "Payment not confirmed" }]
      }
    ]
  }
]
```

A journey is `{ id, title, summary?, steps }`; a step is `{ title, summary?,
screens, branches? }`; a screen is `{ page, state?, label?, note? }`, where
`page` is a route the design has and `state` one of that route's states (the
default when omitted). `label` defaults to the page title plus the state name.
Branches are the screens a visitor meets instead of the step's own (an error,
a stalled read). `check` validates every reference and refuses a route under
`/journeys/`, which is reserved; it warns, without failing, when a design has
several pages or a route with states and no journey shows them.

Each journey is rendered as a storyboard at `/designs/<design>/journeys/<id>/`:
one section per step with its screens as the live page states in lazy
same-origin frames at phone width (390px, scaled to about 0.62), numbered
through the journey, branch screens in a second row marked "or", each frame a
link to the full page with a caption of the label, the note, and the route and
state. The `/designs/` directory lists each design's journeys as cards above
its route table.

The `/designs/` directory and the storyboards have toolkit-owned, responsive
chrome. Its scoped stylesheet uses the system's colors and fonts with neutral
fallbacks, and is loaded only on those pages; authored page designs keep
their own layout. Rebuilding with the updated toolkit refreshes them.

`check` builds the designs to `/designs/` and refuses anything the system does
not define: `<style>`, `style` attributes, a
class no linked stylesheet declares, a relative reference. A design that
passes carries the system's stylesheets, markup, and JavaScript interactions.
Inline scripts, linked scripts (including modules), and event handlers are allowed.
Place shared scripts in `src/assets/` so the workspace copies them into `dist/`,
and link them by site-absolute path. TimDS does not execute scripts during checks
or bundle their imports; publish self-contained scripts or build their dependencies
into the artifact. Preview scripts run under the host's sandbox and content policy.
`designs.json` beside `index.json` carries every page state's HTML and the
files it loads, and every journey with its screens resolved to routes, states,
and urls in visitor order; `list_designs` and `read_design` serve it to
consumers, who port a journey's screens in that order, and
`extract --publish` uploads it with the stylesheets, scripts, and media it references.
`@dtconcepts/timds/designs` exports the renderer (`buildDesigns`), the check
(`checkDesigns`), and the catalog reader. For an optional sample reference,
use `timds designs init`. A workspace site needs no such setup.

### The starter stays current through upgrade

A starter-based system is upgradeable the way a CMS is: the scaffold's
plumbing and structure are TimDS's to refresh, the client's content is not,
and the line between them is recorded in `.timds/starter.json` rather than
guessed. `init` writes the record for a fresh scaffold and every `upgrade`
re-syncs it.

```bash
npm run timds -- starter sync            # sync by hand; in a terminal it asks about each customized stock file
npm run timds -- starter sync --force scripts/build.mjs    # non-interactive: replace the named customized stock script or stylesheet (never a fragment)
npm run timds -- starter status                            # starter level, floor, pending steps, declines, conflicts
npm run timds -- starter migrate --accept ID               # decide a step that changes what visitors see (or --decline ID)
```

Inside the boundary the sync touches four kinds of things. The stock
`scripts/build.mjs`, `check.mjs` and `dev.mjs` (stubs that call the renderer
in the package, `@dtconcepts/timds/viewer`), `src/scripts/compose.js`,
`src/styles/canvas.css`, and
`src/styles/viewer.css` are plumbing (`starterPlumbingFiles` in
`src/starter.mjs`), and the record's `plumbing` mode says who a local change
to them belongs to. A system scaffolded by `init` is `"toolkit"`: every
upgrade brings those files to stock, replacing a local change and saying so, without halting and
without naming files. In `"recorded"` mode a file is replaced while it still matches a hash the toolkit
wrote, and a customized one is kept unless the person running the sync in a
terminal chooses to replace it when asked (keep, replace, or diff first,
file by file). Edit the field to switch. `src/site.json` and `src/formats.json`
are merged three ways against the recorded stock baseline: views, pages, and
formats the system lacks are appended (pages as `planned`, so a new primitive
is there to author), fields still equal to the baseline advance to the new
scaffold, and anything the client changed is kept, and reported when the
scaffold's own value moved rather than on every sync; nothing is removed,
reordered, or retitled, and a format whose page the system does not declare
is skipped. The Digital, Social, and Print overview fragments and the Use
pages (the landing, the composer, and Install) are written
when the sync adds or authors their page and refreshed while unmodified; one
that differs is the system's own page and is never replaced. `src/layout.html`
only gains a missing stock stylesheet link. Everything else, other fragments,
`tokens.json`, `system.css`, `timds.json`, stays the client's. In the
recorded mode, customized scripts and stylesheets are asked about in a
terminal and otherwise reported and replaced only by `starter sync --force`
naming each file; `upgrade --force` never reaches them. The sync
refuses to run over uncommitted changes to the files it writes, so its diff
is always reviewable on its own. It ends with `check` and rolls back every
file it wrote when that check fails, so a system is never left between two
structures, and `upgrade` runs it before touching its own managed files so a
failed sync aborts the upgrade cleanly. The
report is a per-file status table (`created`, `updated`, `current`,
`customized`, `skipped`, `removed`) and the catalog changes it merged.

The fourth kind is the starter level. Defaults a system never chose change
through numbered steps declared as data: `.timds/starter.json` records the
`level` reached and the steps `declined`, `upgrade` settles every step that is
not visible or has nothing to change, and a step that changes what visitors
see waits for `starter migrate --accept` or `--decline`. This release is
level 1 with floor 1 and no steps. A starter-based system from before starter
levels (a record without `level`, or none) is below the floor: `upgrade`,
`starter sync`, `starter migrate` and `feed` refuse it with `below_floor`;
`shoot` also refuses a parent below the floor. `check` and `doctor` warn.
Regenerate such a system from the current starter rather than carrying it
forward or inventing a starter record.

The renderer is never copied: the stub scripts call the package, and a system
that needs an extra build step declares it as a command in `timds.json`:

```json
"workspace": {
  "build": ["node", "scripts/build.mjs"],
  "after": { "build": [["node", "scripts/build-runtime.mjs"]] }
}
```

The commands run in order from the design-system root after every stock build
(`build`, `dev`, and the build `check` runs), and a non-zero exit fails it.
See [upgrading in depth](docs/upgrade.md#starter-levels) for the rules and
the status `starter status --json` reports.

### The derived layer is the contract consumers read

Together `index.json`, `tokens.json`, `brand.json`, `llms.txt`,
`llms-full.txt`, and, when the system keeps them, `formats.json`,
`designs.json`, `changelog.json`, and `bundle.json` are the
**derived layer**: generated on every `check`, published on every
`extract --publish`, and the only thing a consumer — an MCP server, a render
host, a pipeline, another agent — needs. Nothing in it is authored by hand,
every document is stamped with the system version (an unversioned system's
documents omit the field), and each file declares its
`schemaVersion`; additions are compatible, and a breaking change bumps the
version. `@dtconcepts/timds/derived` reads the layer the same way from a
checkout or from the published prefix, and ships type declarations for every
document:

```js
import { readDerivedLayer, fetchDerivedLayer } from "@dtconcepts/timds/derived";

const local = await readDerivedLayer("/path/to/client-design-system", manifest);
const published = await fetchDerivedLayer("https://assets.timds.com/.../artifact");
published.brand.roles["color.accent"].value;   // "#d4b876"
published.brand.logos[0].media.url;            // CDN URL of the primary logo
published.brand.guidance.compliance.blocks;    // blocks with Markdown
```

The published prefix carries `.timds-artifact.json`, which names the version,
source commit, and location of each derived file, so a remote reader needs
only the base URL. An unversioned system's stamp has no `version` field:

```json
{
  "schemaVersion": 1,
  "sourceCommit": "<40-hex commit>",
  "systemId": "acme/core",
  "lineage": null,
  "entry": "index.html",
  "files": {
    "index": "index.json", "tokens": "tokens.json", "brand": "brand.json",
    "llms": "llms.txt", "llmsFull": "llms-full.txt", "formats": "formats.json",
    "designs": "designs.json", "changelog": "changelog.json", "bundle": "bundle.json"
  }
}
```

(`timds publish` writes the same stamp shape with `contentDigest` and no
`entry`/`files`.) The reader then reports `system.version` as null. `timds doctor` reports the kit's readiness in one line and
`timds brand` prints it in full, with the fix for every gap; `--json` returns
the kit itself. `timds doctor --json` prints the whole report as one JSON
object: the repository and design system roots, the system id, name and
version, the toolkit selected and running (binary or npm), the starter record
(synced version, plumbing mode and starter status, including `belowFloor`, or
not a starter system), the
media asset count, designs, video, consumer, branch, brand kit, and bundle.

Extraction keys on HTML semantics — `main`, `section`, `h1`/`h2`, `table`,
`figure`, `pre` — and needs no configuration. Content the vocabulary does not
recognize is captured as untyped prose and counted rather than dropped; a rising
untyped count is the signal that a page family deserves real markup. A system
whose markup needs a hint declares one in `timds.json`:

```json
"machine": {
  "root": "main.content",
  "block": "section.block",
  "note": ".note",
  "code": "pre.codeblock",
  "ignore": [".sidenav"]
}
```

Selectors are limited to `tag`, `.class`, or `tag.class`. Set `"machine": false`
to opt out entirely.

### Token and media groups

New systems author `tokens/<group>.json` and `media/<group>.json`.
`timds upgrade` migrates legacy aggregates without changing token values or
media records and refuses conflicting existing group files. The groups are
adopted only when they validate as the contract the aggregates never checked:
a legacy token value that names a plain custom property, such as
`var(--theme-body, var(--text))`, keeps the aggregate layout and the upgrade
reports why under `contractMigration.reason`. The layout record is
`.timds/contract-layout.json`; old systems remain readable until upgraded.
A token group file is a key map such as `{"600":{"value":"#2457d6"}}` in
`tokens/color.brand.json`. Media maps use full logical asset keys as keys.
`check` validates group structure, duplicate keys, token references, cycles,
CSS name collisions, and media references. `{color.brand.600}` is a token
reference; a token’s optional `media` field names a catalog key.

`tokens.json` and `media.json` become generated compatibility views for existing
builds and consumers. Never edit those views. The published derived layer and
bundle schema remain unchanged.

## Large public images, video, audio, and B-roll

Full-resolution files stay out of Git and `dist/`. Put them in the ignored
`media-local/` workspace and register each file with a stable logical key:

```bash
cp /path/to/interview.mp4 media-local/
npm run timds -- assets add media-local/interview.mp4 \
  --key founder-interview \
  --title "Founder interview" \
  --tags interview,b-roll
```

Staging records `founder-interview` in `.timds/local-media.json`.
The starter viewer resolves `{{media:KEY}}` from a regular display copy
under `src/assets/`. For published-only files, use the catalog's `publicUrl`.
Timed media is inspected with `ffprobe` during `assets add`, so video and audio
records also carry their measured duration, and video records carry
dimensions, frame rate, and codec when available. Publication writes only the
stable key, checksum, metadata, and public URL to the catalog. Set `FFPROBE_PATH` only when
`ffprobe` is installed outside the normal command path. The raw file and
`.timds/local-media.json` remain ignored. Uploading staged media to public
storage (`assets publish`, which Git `submit` also runs), restoring it
(`assets pull`) and `assets backfill-metadata` work on media published to a
TimDS host; see [TimDS Cloud](#timds-cloud).

Never commit access tokens, storage credentials, object keys, expiring signed URLs,
`.timds/local-media.json`, or anything except the README under `media-local/`.

## Remote editing through MCP

`npm run timds -- mcp` serves the Design System editing tools over stdio to any
MCP-capable agent, bound to the current checkout. The server is named
`timds-design-system` and provides:

- `get_editing_guide` (also resource `timds://guide`): the editing rules for an
  agent using the editing tools against a checkout or hosted draft.
- `describe_workspace`: system, layout, authored directories, protected paths,
  workspace commands, and the brand kit report.
- `list_files`, `read_file`, `write_file`, `delete_file`: guarded access to the
  authored surface. Writes are atomic and take an optional change `note`.
- `run_check`: `timds check` as structured findings (`passed`, `warnings`, or
  `failed`, with errors, warnings, artifact counts, and brand kit gaps).
- `read_derived`: the derived `brand`, `tokens`, or `index` document.
- `list_media`: the `media.json` catalog, optionally filtered by tag.

The guard is enforced, not requested. The tools refuse `.git/`, `.timds/`,
`.agents/`, `.github/`, `package.json`, `package-lock.json`, `node_modules/`,
`dist/`, `timds.json`, `media.json`, `.gitignore`, `media-local/`,
`video-local/`, the release automation scripts (`scripts/release.mjs`,
`scripts/release.sh`, `scripts/check-versions.mjs`,
`scripts/prepare-merge-release.mjs`, `scripts/prepare-merge-release.test.mjs`),
symbolic links, and anything outside the authored surface. The one editable
exception under `.timds/` is `.timds/stock.json`, validated against the
[offshoot stock contract](docs/offshoots.md). In grouped systems, root
`tokens.json` is also protected; author `tokens/*.json` and `media/*.json`
instead. Build, dev, and check scripts are accessible, but starter sync
restores them in `toolkit` plumbing mode; add custom build steps through an
operator-reviewed `workspace.after.build` command. A workspace site (`site/` with a workspace-form
`timds.consumer.json`) is editable with the system, except its
`package.json`, `package-lock.json`, `timds.consumer.json`, `.timds/`, build
output and local state (`dist/`, `.astro/`, `.wrangler/`, `.emdash/`) and
secrets (`.env*` but `.env.example`, `.dev.vars*`); `run_check` checks the
system only. In
the embedded layout the authored surface is `design-system/**` only. stdout
carries only the protocol; build output and progress go to stderr or into the
`run_check` result.

A host that serves drafts remotely imports the same tools from
`@dtconcepts/timds/mcp`. `registerDesignSystemTools(server, { resolveWorkspace,
hooks })` registers them on an `McpServer`. With `hooks.remote` set, every
tool takes a `draftId` that is passed to `resolveWorkspace`, and
`hooks.afterWrite(workspace, { paths, note })` runs after each write or delete.
`run_check` returns a failed report when `loadWorkspace` finds invalid draft
files. Hosts can also supply `resolveCheckWorkspace({ draftId })` to return
the authorized draft's repository root before loading its files.
`isProtectedPath` and `authoredSurfaceRoot` expose the same guard.

## Reading a system through MCP

`npm run timds -- mcp read` serves the consumer read tools over stdio against
the current checkout's derived layer (`dist/`, after `check`), and
`timds mcp read --published <base URL>` serves the layer a system publishes at
its stable CDN prefix. The server is named `timds-design-system-read`, is
read-only apart from `report_gap`, and never sees authored source:

- `get_consumer_guide` (also resource `timds://consumer-guide`): how to use a
  system to produce on-brand work.
- `list_design_systems`, `describe_system`: what is in scope, the source and
  served, published and pinned versions, lineage, the page directory, counts,
  recent release notes, video board kinds, and the consumer bundle with its
  immutable copy to pin. A local or fixed-URL reader serves its configured
  source; `version` only asserts that version. A hosted reader can select an
  earlier release when its resolver supports it.
- `resolve_role`: a brand role (`color.accent`, `font.display`, ...) to the
  token that fills it and its value; an unfilled role is a reported gap, never
  a guessed value.
- `get_tokens`: resolved custom properties by name, kind, scope, or base only.
- `get_brand`: roles (each font role with its family and the files or
  service that provide it), logos, imagery, and guidance groups.
- `list_formats`: the asset format catalog, every print sheet and screen
  canvas with its size, bleed, and safe margin.
- `list_pages`, `read_page`: the page directory and one page or block as
  Markdown or structured blocks.
- `list_designs`, `read_design`: website designs and journeys, and a selected
  route and state as authored HTML with its stylesheet, script and media references.
- `list_concepts`, `read_concept`: brand proposals with their status, and one
  proposal with its pieces or an HTML mockup's source; they request
  `concepts.json` only for themselves and `describe_system`.
- `search_guidance`: the blocks that answer a question, guidance groups first,
  every result cited by page and block.
- `list_media`: the published media catalog by tag or kind.
- `report_gap`: files one gap into the client's request intake when the host
  provides one; locally it reports that none exists.

Resources `timds://brand.json`, `timds://tokens.json`, `timds://index.json`,
`timds://llms.txt`, `timds://formats.json`, `timds://bundle.json`, and
`timds://guidance/{group}` serve the same documents.

A Node host that serves consumers imports the tools from
`@dtconcepts/timds/mcp/read`. `registerDesignSystemReadTools(server, {
resolveSystem, listSystems, hooks })` registers them on an `McpServer`.
`resolveSystem({ systemId, version, draft })` returns `{ layer, media, published,
pinned }`; with `hooks.remote` every tool takes an optional `systemId` and
`version` or `draft` (mutually exclusive), and resources live under `timds://systems/{system}/...` with the
system id percent-encoded. `hooks.fileGap({ system, gap })` receives each
reported gap.

A host on another runtime, such as Cloudflare Workers, imports
`@dtconcepts/timds/read-tools` instead. That module reaches no Node builtin
and no MCP SDK. `designSystemReadTools({ z, resolveSystem, listSystems, hooks
})` takes the host's own Zod instance and returns `{ tools, resources }`:
each tool carries its name, title, description, annotations, an `inputSchema`
shape and a `handler(args)` that returns the structured result, and each
resource its name, a `uri` (a string, or `{ template, list }` for a
template), its metadata and a `handler`. The host registers them on its own
server and shapes results and errors for its transport; a thrown error may
carry a numeric `statusCode` (400 or 404). `resolveSystem` receives a second
argument naming the derived documents the read needs (`"media"` included), so
a host can fetch only those; an omitted list means the whole layer.
`hooks.drafts: false` removes the `draft` argument for a published-only
reader, and a `context` the resolver returns is passed to `hooks.fileGap` as
its second argument.

## Consumer repositories

A product that uses a Design System (a website, an app) pins it and
declares, once, in `timds.consumer.json` at its root, how to preview each app
and which paths a designer pull request may touch. TimDS never builds the
product itself; it runs the commands the manifest declares. A system's own
EmDash site inside its workspace is the exception with no pin
(`designSystem: { "workspace": true, "systemId": ... }`); see
[EmDash sites](#emdash-sites).

The pin takes one of two forms. A **published pin** names a version:

```json
"designSystem": { "path": "design-system", "systemId": "acme/core", "version": "1.4.0" }
```

No Design System bytes enter the repository. `timds consumer sync`, which
`timds consumer init --system acme/core` wires into `postinstall`, fetches
that version's bundle (the stylesheets, scripts, and small assets the system
declares in its `bundle.include`) from the public prefix into the gitignored
`design-system/` directory under the same paths the files have in the Design
System tree, verifying every digest, and records what it fetched in
`design-system/.timds-bundle.json`. A clone and `npm ci` is all an npm consumer
or its agent needs; a binary-only consumer runs `timds-cli consumer sync`
explicitly. Neither needs access to the Design System repository.
Published-mode `consumer init` and `consumer migrate` resolve a missing or
older toolkit lock to the running release while keeping the `0.1.x` requirement.
Init installs that resolution with `npm ci` before postinstall runs. With
`--skip-install`, init refuses an older lock before writing files; rerun
without the flag to refresh it. `consumer check` reports locks older than the
release that introduced published pins, with a command to repair them.
Because the root package and lockfile are what fetches the bundle, `consumer
init`, `consumer migrate`, and `timds upgrade` refuse, before writing
anything, when a `.gitignore` pattern would keep a file they write out of git
(naming the pattern and its line), and `consumer check` fails on a root
package, lockfile, manifest, installation record, or managed file that git
ignores, on a published pin whose package or lockfile is missing, and warns
on ones not committed yet.

`timds consumer update VERSION` sets the requested pin and syncs. Without
a target, the command moves a fixed pin to the current published version
and leaves `"current"` tracking the publication at each sync. Treat release
labels as opaque. For a named pin, sync fetches
`v/<label>/bundle.json` from the prefix, and accepts a manifest that carries
no version (an unversioned system whose host filed it under that label) as
long as every file matches its sha256; a manifest naming a different version
is refused. For an unversioned system `"current"` first checks that the current
index declares a bundle, then reads the `bundle.json` the stamp locates and
records the stamp's `sourceCommit` (and
`contentDigest` when present) in `.timds-bundle.json`. When initializing with
`consumer init --system` or updating a fixed pin, supply the host's label
if the current publication carries none. Sync refuses a publication that retired its bundle,
even when the CDN retains the previous bundle's files. `url` overrides the public prefix
(default `https://design-systems.timds.com/<systemId>/artifact`). A system
published by a TimDS host needs `url` set to its public root, without a
trailing slash; without it sync assumes the default's different host layout
and fails. A developer
working on both repositories symlinks `design-system/` to a Design System
checkout; `sync` leaves a symbolic link alone, and the checkout serves the
same paths live. `consumer check` validates that checkout and its design
pairings, with a warning that the local working copy replaces the published
pin. A named bundle carries its release's design-route summary, so pairing
checks need no current-release metadata or provenance stamp. Older bundles
without that summary remain installable and report that pairings could not
be checked; republish the selected release with the current toolkit to add it.

A **submodule pin** is the `design-system` git submodule at an exact commit,
the form the first consumers adopted; `consumer check` verifies it is pinned
and checked out, and CI checks it out with a deploy key. `timds consumer
migrate` moves a product from the submodule to a published pin in one
reviewable change: it reads the version the checked-out submodule declares
(or takes `--version`), downloads and verifies that version's bundle, plans
the installation without writing, then removes the submodule (deinit,
gitlink, `.git/modules`, the `.gitmodules` section, the checkout), pins the
version, applies init's plan so `postinstall`, `.gitignore`, and the managed
skills follow, installs the verified bundle, and warns about
any tracked symlink into the directory the bundle leaves dangling. It edits
no product-owned file: a deploy script or hook that still mentions the
submodule is listed at the end for a developer. The working tree must be
clean, including modified, staged, or untracked work in the submodule.
`--force` replaces customized managed files while preserving the manifest's
app settings. A failed migration write restores the original checkout,
submodule registration, index, and files, so the migration can be retried.

```json
{
  "schemaVersion": 1,
  "designSystem": { "path": "design-system", "systemId": "acme/core", "version": "1.4.0" },
  "apps": {
    "web": {
      "cwd": "web",
      "install": ["npm", "ci"],
      "preview": { "serve": ["npm", "run", "dev"], "port": 4321, "routes": ["/", "/contact"] },
      "designSurface": ["src/styles/**", "src/components/**", "public/**"],
      "protected": ["src/server/**"]
    }
  }
}
```

`preview` takes either `build` + `output` (the build output is the preview;
add `routes` to crawl it) or `serve` + `port` + `routes` (start the app and
crawl it). `ready` defaults to `/`, `viewports` to `["desktop", "phone"]`
(`tablet` is also allowed), and `schemes` to `["light", "dark"]`.
`designSurface` and `protected` are globs (`**`, `*`, `?`) relative to the
app's `cwd`; `protected` always wins.

In crawl mode, `preview.designs` pairs a route with a page of a website
design in the pinned Design System, as `"<design>:<route>"`:

```json
"preview": { "serve": ["npm", "run", "dev"], "port": 4321, "routes": ["/", "/contact"], "designs": { "/": "website:/", "/contact": "website:/contact" } }
```

Every paired route must be in `routes`; `consumer check` verifies each pairing
against the published bundle's design-route summary, or a checkout's
`src/designs/`. Side-by-side design captures require a checkout (a submodule
or a linked local system). The preview builds that checkout's artifact with
its declared commands when needed, renders its designs, and captures the
reference at the same widths and schemes into `designs/`. A published bundle
alone supplies pairing validation but no reference captures. `preview.json`
records the pairing on each route as `design` and the outcome under `designs`;
an unavailable reference is reported there and never fails the product preview.

In crawl mode, `preview.discover` adds routes beyond `routes`: starting from
`from` (default `["/"]`), it follows same-origin `<a href>` links breadth-first
and reads `/sitemap.xml` when the app serves one (sitemap entries are used by
path), skipping query strings, non-page files, and `exclude` URL path globs
such as `"/admin/**"`, until `limit` routes (default 40, at most 200) are found.
Declared `routes` always come first and always stay.

- `timds consumer check [--app NAME] [--base REF] [--require-token=--NAME]...` validates the manifest and
  the pin: for a published pin, that the synced bundle is present and at the
  pinned version; for a submodule, that it is pinned and checked out (warning
  when the checkout drifts from the pin). It also checks that every app's
  `cwd` exists. Repeat `--require-token=--focus-ring` for each CSS custom
  property the product needs. The check reads the actual synced bundle,
  including a local draft override, or the checkout's tracked and unignored
  CSS. Missing definitions, empty values, and unresolved aliases in the same
  selector or document scope fail the check. This checks token availability;
  verify product stylesheet imports, browser cascade, and contrast in the
  actual product preview. In a workspace site the check also runs the other
  way: a color or `font-family` literal equal to exactly one system token is
  rewritten to it (`--no-fix` reports it instead), and a literal with no
  token, an ambiguous one, a site override of a system token, or a class no
  system stylesheet declares fails the check until the style is added to the
  system in the same change (`workspaceCheck` in `--json`; see
  [the two-way check](docs/emdash.md#the-check-runs-both-ways)). With `--base`, it
  fails when the branch or working tree changes anything outside a declared
  design surface or inside a protected path, or moves the Design System pin
  (the gitlink, or `designSystem` in the manifest),
  listing those paths. The surface is read from the manifest at the merge
  base, so a branch cannot widen its own scope; a branch whose base has no
  manifest is an adoption and may add the submodule. When automatic previews
  are enabled, the stock workflow runs this on each eligible pull request
  and reports a scope failure in the preview comment without failing the job,
  since developer pull requests leave the
  surface by design. The same diff names the apps worth previewing
  (`previewApps` in `--json`, `preview-apps` as a GitHub Actions step output):
  an app whose design surface changed, or every app when the Design System pin
  or `timds.consumer.json` changed. The stock workflow builds a preview only
  for those apps, so a pull request that cannot change how an app looks skips
  the preview job.
- A developer carrying a release into the product runs
  `timds consumer check --base origin/main --allow-pin-update LABEL` with the
  exact target label. This explicit opt-in accepts that published version
  change while keeping every other manifest value fixed, including app
  commands, routes, scope, protected paths, system identity and bundle path.
  Adding an explicit default is also a manifest change; JSON key order and
  formatting may differ. It still checks the base manifest's design surface and
  protected paths; a branch cannot expand its own permissions. It requires an existing published
  pin and `--base`, and rejects `current` and `latest`. The ordinary check
  without the flag continues to reject all pin moves. Submodule migration
  remains an explicit separate operation.
- `timds consumer preview --app NAME [--base REF] [--publish]` builds or serves
  the app and writes a review folder to `.timds/preview/<app>/`: `preview.json`,
  a script-free gallery `index.html`, `captures/` (full-page PNGs per route,
  viewport, and scheme), `pages/` (rendered HTML), and, in crawl mode,
  `maps/<route>/<viewport>-<scheme>.json`: every visible element's full-page
  rectangle, CSS selector, own text, and source location when the dev server
  stamps one (Astro dev, `data-source-file`, lovable-tagger, react-dev-inspector,
  React's `_debugSource`), relative to the repository. With `--base`, the
  merge base of REF and HEAD is first built and served in a temporary git
  worktree (with its own manifest, install, and commands, on the same port,
  before the head starts) and every route is compared: each route records
  `change` (`changed`, `unchanged`, `added`, `removed`) and `affectedBy`, the
  changed files its element maps point at. Changed and declared routes get
  `base/captures/` and `diffs/` overlays (the head faded, changed pixels in
  magenta); unchanged discovered routes are listed without captures. When
  the base cannot be built or has no manifest, the preview still covers the
  head and `compare.reason` says why. When the folder would exceed the
  portal's upload limits, the least useful images are left out and listed
  under `dropped`.
- `timds consumer init [--skip-install] [--portal-url URL]` writes a manifest
  skeleton and installs both managed consumer skills, preview,
  designer-change and designer-run workflows, `.claude/launch.json`
  entries, and the
  `timds-design-system-read` HTTP MCP server in `.mcp.json`. On first install, select the host with `--portal-url HOST` or `TIMDS_PORTAL_URL`.
  With neither configured, init completes the local setup and prints the command
  to add the connector. Later runs preserve the selected origin. Authorize the client through its browser sign-in. Merged entries beside your own
  are tracked one by one; customized ones are kept unless `--force`. Apps are
  discovered from a `package.json` one folder down, and from the root
  `package.json` when it has a `dev`, `start`, `preview`, or `build` script
  (that app gets `"cwd": "."`, comes first, and is named after the package).

- `timds consumer scaffold emdash --root PATH --design-system GIT_URL` creates
  a new EmDash CMS site repository that consumes a Design System (see
  **EmDash sites** below), then adopts it the way `consumer init` does.
  `--existing` is withdrawn: it refuses and writes nothing. With `--workspace
  [--root PATH]`, run in a Design System workspace, it writes a complete site with no
  pin into the system's `site/`.

The designer-change workflow (`.github/workflows/timds-designer-change.yml`)
lets a designer start a change with no setup. An issue labeled
`timds-design-change` (the portal opens one from a plain-language request), a
comment carrying `<!-- timds-designer-request -->` on a `design/` pull request
or on such an issue (the portal posts review notes this way, with a fenced
`json` block of notes), or a manual dispatch runs Codex through the OpenAI API
with the consumer skill on a `design/<issue>-<title>` branch. Codex edits in a
read-only GitHub job with the pinned toolkit and Design System prepared before editing. A fresh read-only runner applies the proposed patch in a build container and runs `consumer check --designer --base REF`,
which restricts edits to the requested app’s design surface and rejects
developer-managed paths. A fresh runner applies the patch to a Git index,
checks its paths and file modes using the workflow revision’s scope rules,
and pushes the commit to a draft pull request that closes the issue. When
`TIMDS_PREVIEWS_ENABLED=true`, the workflow then calls the preview workflow,
which checks for the publishing token, because pushes made with the job token
start no other workflows. Without previews, the draft describes the routes
to review and states that visual checks were not performed. Designer changes
and note handling still run independently of the preview flag. Nothing is
merged. Only owners, members, collaborators, and the bots listed in the
`TIMDS_DESIGNER_BOTS` repository variable (the portal's GitHub App bot login)
can trigger it, and fork branches are skipped. It needs the
`OPENAI_API_KEY` repository or inherited organization secret, the
`timds-design-change` label, and permission for Actions to create pull
requests. A credentialed gate reads notes before the model runs. A request carrying only selected note IDs waits for their feedback. Ordinary requests and comments containing the full feedback can continue with manual note resolution. A separate
runner resolves the addressed IDs after a successful push. It uses the official
v1 release of `openai/codex-action`, pinned by commit, with `workspace-write` and `drop-sudo`.

To upgrade a consumer, run `npm run timds -- upgrade` at the product root:
it refreshes both consumer skills, the preview, designer-change and designer-run
workflows, their helpers in `.github/timds/`, and the tracked launch and MCP entries from the installed toolkit, replacing only what nobody
edited since TimDS wrote it (customized files are refused, customized entries
kept, until `--force`), and records the new version in
`.timds/installation.json`. Upgrading an unmodified preview workflow adopts
the opt-in behavior above; customized workflows and skills still require
review or explicit replacement with `--force`. Repository variables and
secrets stay in GitHub settings and are never written by TimDS.
`upgrade --version 0.1.<patch>` (or `0.1.x`) first
selects that release under the bounded requirement, runs `npm ci`, and lets
the new CLI do the refresh. It never touches `timds.consumer.json` or product
source, and `--own-runtime`, `--auto-release`, and `--dependency-prs` are for
Design System repositories only.

Hosts and other tools read the manifest with `loadConsumer` from
`@dtconcepts/timds/consumer`.

### EmDash sites

[EmDash](https://github.com/emdash-cms/emdash) is an Astro-based CMS: page
content lives in its database and the theme is Astro source in the site
repository. That makes an EmDash site an ordinary consumer, and one command
creates it already wired to a Design System:

```bash
npx --yes @dtconcepts/timds@latest consumer scaffold emdash \
  --root /path/to/client-site \
  --design-system git@github.com:ORG/CLIENT-design-system.git \
  --site-url https://www.client.example
```

`--existing`, which added EmDash's articles to an Astro site in its own
repository, is withdrawn: the command refuses the flag and writes nothing.

A system's own website lives in the system's workspace, with no pin:

```bash
npm run timds -- consumer scaffold emdash --workspace
```

For a new site receiving machine-authored HTML, add `--content-profile html`
before first setup. This adds [eight optional fields](docs/emdash.md#article-sections)
for HTML, short answers, state, video, related guides, article blocks and
publication identifiers to the four base fields in the default `portable-text`
profile. Both use site-owned article regions. Selecting a profile leaves
installed databases unchanged.

Run at the root of a Design System workspace, it writes a complete EmDash
site for Cloudflare Workers into `site/` (`design-system/site/` when
embedded): its own package with exact versions and a lockfile, the Astro and
Worker configuration, and sample pages and layout in `site/src/website/`, with
its stylesheets and tokens read from source, so a change to the system is a
change to the site at its next build. It asks nothing and runs no generator.
`npm run timds -- consumer check --root site` checks the site both ways and
rewrites a literal that equals one system token; `npm run timds -- dev`
serves the system at `/` and the site at `/site/` on one port; `npm run
worker` in `site/` bundles an uploadable Worker with no credentials. The
system's `build`, `check` and `upgrade` give the same results with and
without the site.

For an existing site, run `npm run timds -- consumer migrate-site` at
the workspace root to preview the move. Supply `--site-url https://www.example.com`
with the site's actual public origin for links to the old design. Review
the plan and any consumers of that design before adding `--apply`.
The [migration guide](docs/emdash.md#moving-existing-site-pages) covers
validation and rollback. No ordinary upgrade moves the site.

What each mode writes, the hosting platforms, the deploy workflow, and the
workspace mode's dev server, check and upload output are described in
[docs/emdash.md](docs/emdash.md).

## Add an API to a Design System

Run these commands in a standalone Design System.

```bash
npm run timds -- consumer scaffold app --workspace
npm --prefix app run build
```

This command needs a release with `appWorkspaceContract: 1`. For an older
CLI, [upgrade the repository](#upgrade-a-client-repository) first. Scaffolding
creates `app/package-lock.json` and leaves the root lockfile untouched.

The independent Worker package lives in `app/` beside `timds.json`, under
`design-system/` for an embedded system. It needs no site. The example
serves `GET /api/status` from D1 and publishes its public operations at
`GET /api/openapi.json`. The same registry supplies the app's private MCP
operations and manifest. Authenticated profile export and erasure at
`/api/me` need your app's own sign-in. They are unavailable to agents.
Keep app changes, including SQL migrations and the app's own end-to-end
tests in `app/src/tests.mjs`, in the source. Each migration must keep the
previous release working on the same database. The app may use npm
packages: install them inside `app/` and commit its lockfile, and the build
bundles them into `app/dist/main.mjs`. Review the generated manifest and add
a changelog note before submitting. The Design System build leaves the app
out of its public bundle. See the [app guide](templates/app/README.md).

Removing the tracked app can leave local credentials, Wrangler data and
build output on disk. Even without the manifest or `app/.gitignore`, TimDS
keeps `.dev.vars*`, `.env*` (except `.env.example`), `.wrangler/`,
`node_modules/` and `dist/` under `app/` out of hosted updates, editing
tools and bundles. Git submissions and local offshoots refuse those paths
in source. Keep any remaining local files ignored before staging changes.

## Offshoots follow a parent release

`timds shoot example/core --system-id example/child --root ../child
--mode structure` creates a local offshoot from the parent's published source.
Full mode keeps authored layers; structure keeps verified toolkit plumbing,
catalogs, placeholder tokens and any exact files the parent's designer listed
in `.timds/stock.json`. Both write `.timds/parent.json` and pass the workspace
check before creation completes. Neither carries the parent's workspace site
(`site/`): an offshoot starts without one.

`timds feed` merges the next parent release against that record: unchanged
catalog fields advance, missing entries are added as planned pages, and local
grafts stay. The files the parent declares as stock follow it by the hash
`.timds/parent.json` recorded when they were last written: an unmodified copy
is refreshed, one the child changed or removed is a graft and is kept. Every
other authored file is never replaced; failed checks roll back the feed.
`--source-file EXPORT --json` feeds from a materialised source export instead
of a checkout (see [TimDS Cloud](#timds-cloud)). Ordinary upgrades
keep plumbing current and leave the parent's structure alone, while
maintaining the layout's stock stylesheet links.
`timds sever` confirms before removing a local offshoot's parent baseline.
It leaves hosted sources and sessions untouched. See
[offshoots](docs/offshoots.md) for local Git parents, stock declarations,
lineage readers and the hosted catalog boundary.

## Contract-driven video

A client can opt its Design System into the TimDS video runtime:

```bash
npm run timds -- video init
npm run timds -- video doctor
```

The opt-in creates `video/contract.json`, `video/assets.json`, and
`video/productions/`, and declares their paths in `timds.json`. The template
contract names a logo file, so a fresh scaffold also writes a neutral starter
logo at that path when nothing is there yet; replace it with the client's logo
before publication. A logo already at that path is never overwritten. The client
Design System owns every brand, content, compliance, media-selection, and
publishing decision in those records. `@dtconcepts/timds` owns the shared
schemas, validation, voiceover orchestration, natural-speed footage runtime,
Remotion compositions, programmatic producer/compiler, render commands,
packaging, provenance, and managed `timds-create-video` skill. A client that
serves an automated Video Lab can add a `producer` block to its video contract;
that block owns role labels, structure, CTA templates, and asset-key
vocabulary. Its optional `producer.authoring` block selects published TimDS
page/block ids for the shared and format-specific writing brief. Consumers ask
`createVideoAuthoringContract()` for the exact prompt, JSON Schema, constraints,
and Design System provenance, compile with `@dtconcepts/timds/video/producer`,
and render with `@dtconcepts/timds/video/remotion`. This keeps client writing
direction in the client system while TimDS owns the generic model boundary.
Remote clients import `VideoAuthoringContractSchema`,
`VideoFootageCatalogSchema`, and `VideoCompiledProductionSchema` from
`@dtconcepts/timds/video/transport`. The producer validates its emitted responses
with those same schemas. They preserve additive fields, normalize legacy
single-prefix footage catalogs, and read authoring versions 1 and 2 and saved
compilations that predate runtime identity. Compose application metadata with
`.and()` or application policies with `.refine()`; do not recreate TimDS's
response shapes. The transport uses the `zod/v3` compatibility API, so Zod 3
hosts can include the shared validators in their own schemas.
Hosts using a different Zod version can use the corresponding
`safeParseVideoAuthoringContract`, `safeParseVideoFootageCatalog`, and
`safeParseVideoCompiledProduction` functions; their declared result types do
not depend on Zod's type hierarchy. Reading another
supported producer release does not select a rendering runtime: compilation
and finalization must still use the same client-pinned runtime.
The compiler rejects over-limit summaries and engagement questions; it never
truncates model copy into a fragment to make it fit.

The engine, the producer, and `timds video check` share one set of production
rules from `@dtconcepts/timds/video/footage`: consecutive footage picks must
come from different footage families (offset, mirrored, and vertical
derivatives are one family; intro and outro cards break the sequence), a chain
must cover its scene at natural speed with the last clip holding at least two
seconds, a still (`kind: "image"`) is held under the same push-in as a clip, and
a scene headline must be a complete thought — a dangling article, conjunction,
or possessive fails the check. A client snapshot imports that module rather
than copying it, so a toolkit fix reaches the client's frames without a reset.

Fresh systems use shared TimDS components directly. Select `standard` or
`compact` with `video/boards.json` `layoutPreset`; a kind may select its own
`layoutPreset`. Compiler validation and rendering consume the same executable
geometry and fit limits. Cards, steps, and flow in vertical layouts and over
footage allow at most three items; larger horizontal full-frame boards retain
their catalog budgets. Drafting schemas use the safe intersection before footage
is selected. Brand tokens, fonts, logos, copy, assets, compliance, and publishing
policy stay in the Design System. Prefer configuration and typed partial visual
overrides for deliberate exceptions.

The Remotion export includes a complete default component set. A client Design
System can fork those exact installed defaults into one complete, editable
source module:

```bash
npm run timds -- video components init
```

The command writes `video/remotion.tsx` and declares it as `video.components`
in `timds.json`. It is a one-time snapshot: normal TimDS upgrades never modify
the file, so the client begins source-equivalent to the selected defaults and
then evolves independently. Running the command again is refused; `--force`
is an explicit destructive reset to the currently installed defaults.

A Design System may instead hand-author a partial
`VideoProjectComponentOverrides` object at the declared path. TimDS passes the
module to the same `createVideoProjectRoot()`, `createSingleVideoProjectRoot()`,
or `registerVideoProject()` APIs available to integrated renderers. `Video`,
`Scene`, `Graphic`, `Intro`, `Outro`, `Cover`,
`HorizontalCover`, and `VerticalCover` are independently replaceable; omitted
components continue to use TimDS defaults, and format-specific covers take
precedence over the shared `Cover` override. This keeps rendering mechanics in
TimDS while allowing a reviewed client Design System to own its visual
compositions.

Graphic scenes, chapters and static files, the board catalog, brand colors and fonts, brand files every render host can reach, and the video lab are described in [docs/video.md](docs/video.md).

## Upgrade a client repository

An operator selects an approved release from a clean working tree. npm
selection checks Git before refreshing generated token and media views.
If local changes block selection, `--json` lists them in `error.paths`.
In an npm repository,
`upgrade --version` resolves it once, keeps the manifest on `0.1.x`, updates
the lockfile, runs `npm ci`, and synchronizes managed files with that selected
CLI. Use an exact release in place of `0.1.x` when one has been approved:

```bash
npm run timds -- upgrade --version 0.1.x --root . --json
npm run timds -- defaults
npm run timds -- defaults --apply
npm run timds -- doctor
npm run timds -- check
```

`upgrade` removes the legacy `.timds/cli` tree when present, synchronizes
the managed skills (the editing and video procedures and the four designer
skills), and re-syncs the starter of a starter-based system (see "The
starter stays current through upgrade"); one below the starter floor is
refused before anything is written. It refuses locally modified managed files
unless `--force` is explicitly supplied (that flag never extends to starter
files). In `toolkit` plumbing mode, sync restores stock plumbing automatically;
in `recorded` mode, explicit replacement names files with
`starter sync --force <path>`. Upgrade preserves `timds.json`, authored source
outside the recorded starter boundary, framework configuration and authored
documentation. The explicit contract-layout migration splits eligible legacy
token and media aggregates into groups without changing their values;
existing group files remain authored. Validation rebuilds the generated
artifact. Binary repositories use `timds-cli upgrade --version EXACT_VERSION`;
see [binary installation](docs/binary-installation.md).

`upgrade --json` and its error codes, one dependency selection, runtime ownership, component consolidation, consumer and runtime compatibility, dependency PR automation, shared publishing defaults and `--auto-release` are described in [docs/upgrade.md](docs/upgrade.md).

## Toolkit development and release

Coding agents follow the [repository guide](AGENTS.md) for focused checks and
the [final documentation review](AGENTS.md#documentation-requirement).
Maintainers and CI run the full validation below.

```bash
npm test
npm run pack:check
```

Release when the installed toolkit changes, including its CLI help,
public types, bundled skills or templates. Use the package listing from
`npm run pack:check` to identify shipped files. Host-only changes and
edits to docs outside the package need no toolkit release, even when
the repositories have paired PRs.

To release the latest `master` from GitHub, open
[Actions → Publish TimDS package and executables](https://github.com/sticktrk/timds-toolkit/actions/workflows/release.yml),
click **Run workflow**, leave the branch set to **master**, and click **Run workflow**
again. No version input is needed: the workflow checks out the latest `master`,
bumps the patch version and creates the release commit and tag in its disposable
checkout. It runs the checks above on that exact commit before pushing either
ref and creating the GitHub Release. The trusted publisher checks out the
tested commit by SHA, verifies its identity, package contents and version,
and publishes to npm. Releases created independently run the full validation
in the publisher. Consumers can pin the npm package as soon as it appears.
While the registry download propagates, the workflow also offers a
[verified copy of the published tarball](docs/release-metadata.md#published-npm-tarball)
as an Actions artifact. If that copy is unavailable, wait for the registry
download. Never rerun publication to recover the artifact.

After npm publishes successfully, `binary.yml`
builds and verifies the native macOS arm64 and Linux x64 executables, including
signing and notarizing the macOS build. The release workflow uploads the
executables to the public download host and attaches them with their
`SHA256SUMS` to the GitHub Release. With `dry_run` the workflow installs
dependencies, runs `npm publish --dry-run` and filters diagnostic output.
It creates no release and provides no proof that npm will accept a publish. Release runs are serialized. If
`master` changes during validation, the push fails without publishing a stale
release; start a new run against the updated branch.

The workflow uses the built-in GitHub token to create the release and the existing
npm trusted publisher for `release.yml` to publish. The binary build requires
the six Apple signing secrets (`TIMDS_MACOS_CERTIFICATE_BASE64`,
`TIMDS_MACOS_CERTIFICATE_PASSWORD`, `TIMDS_CODESIGN_IDENTITY`,
`TIMDS_NOTARY_APPLE_ID`, `TIMDS_NOTARY_TEAM_ID`, `TIMDS_NOTARY_PASSWORD`; see
[signing](docs/binary-packaging.md)). The upload to the public download host requires the
`TIMDS_DOWNLOAD_ENDPOINT`, `TIMDS_DOWNLOAD_ACCESS_KEY_ID` and `TIMDS_DOWNLOAD_SECRET_ACCESS_KEY`
secrets ([download host](docs/binary-hosting.md)). If publishing or a binary job
fails after the release was created, use **Re-run failed jobs** to continue the
same release. On a manual release, **Run workflow** or **Re-run all jobs**
creates another patch release.

Maintainers can also cut a release locally from a clean, synced `master`.
Even `--dry-run` runs the full suite.

```bash
npm run release              # bump the current patch version
npm run release -- 0.2.0     # release an explicit version
npm run release -- --dry-run # run every check, change nothing
```

The script runs the checks above, bumps `package.json`, tags, pushes, and opens
the GitHub Release. Publishing to npm is left to
`.github/workflows/release.yml`, which authenticates through the trusted
publisher. Never run `npm publish` by hand: it beats CI to the registry and
leaves that run failing on a version conflict.

Release tags must match `package.json` as `v<version>`. The npm package is public.
Original toolkit code is licensed under the Apache License 2.0; see
[LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party dependencies retain their
respective licenses. Previously published versions retain the license
distributed with that version; `0.1.471` was published with MIT metadata.

When running the CLI from the toolkit checkout, provisioning scripts can
pass the system's immutable identity explicitly.

```sh
node bin/timds.mjs init --standalone --root ../new-system --name "Client Design System" --system-id "client/unique-id" --description "Shared standards" --json
```

`--json` returns the initialization result with the manifest, layout, exact toolkit package version, created paths, and validation artifact. Existing contracts retain their identity; conflicting explicit inputs are rejected.

The read-only
[`@dtconcepts/timds/release-metadata` package export](docs/release-metadata.md)
gives hosts and build tools preparing toolkit upgrades deterministic resource
metadata and exact managed-file bytes from the installed npm package. Starter
seed templates, rendered hosted skills, and upgrade-managed files have
separate policies and hashes. The `@dtconcepts/timds/merge` export is
deprecated and will be removed in a later release. See the
[public toolkit boundary](AGENTS.md#public-toolkit-boundary).

## TimDS Cloud

TimDS Cloud is the optional hosted layer on top of the toolkit. The toolkit
calls the host's public API (`@dtconcepts/timds/hosted`, session API version
1) and nothing else; it ships no server. Everything above keeps working
without it. See the [TimDS Cloud command reference](https://github.com/sticktrk/timds-toolkit/blob/master/docs/timds-cloud.md)
for the complete guide.

**Choose review or release for each submission to main.** Use
`timds submit --no-auto-publish` for a frozen Preview and manual review.
With release approval, `timds submit --auto-publish` queues eligible work
for editors with system write access. Check the whole session first,
including collaborators' saved edits.

Omit both flags to follow the Design System's [Rolling publish](docs/timds-cloud.md#auto-publish-on-submit)
setting. It inherits the host default (initially on) until overridden.
`timds submissions --json` reports the effective setting, host default and
system override. Use a current CLI that lists the flags in `timds --help`.
For feedback on older setups, use `timds update` and share the preview.

**Sign in.** `timds auth login` (also `timds login`) selects `--portal-url`
first, then the nearest session's recorded host (or the workspace's hosted
`provider.url` outside a session), then
`TIMDS_PORTAL_URL`, the saved selected login, or `https://timds.com`. It uses OAuth with PKCE on a host
that advertises it and the portal's device login otherwise (`--oauth`,
`--device`, `--no-browser`); a TimDS host serves OAuth only, and `--device`
is for the legacy portal only. Credentials stay outside the repository in the
owner-only TimDS credentials file; `TIMDS_ACCESS_TOKEN` is the
non-interactive alternative. `timds auth status` and `timds auth logout`
select the same host.

**Hosted sessions.** A `provider` of `{ "kind": "hosted", "url": "..." }` in
`timds.json` selects the host API instead of Git. Humans direct the work and
use `login`, `status` and `history`, or Studio; agents write with
`start`, `join`, `pull`, `update`, `submissions`, `submit`, `claim`, `active-work`,
`whoami`, `systems`, `principals`, `draft create|list|close` and
`sessions close`. `publish` and `rollback` are for whoever holds the
publisher's right on the system, a person or an agent:

```sh
npx --yes @dtconcepts/timds@latest auth login --portal-url https://YOUR-HOST
npx --yes @dtconcepts/timds@latest start example/core --root ./core
cd core
npm ci
npx --yes @dtconcepts/timds@latest dev
# After editing:
npx --yes @dtconcepts/timds@latest check
# Check what submitting to main without a flag would do.
npx --yes @dtconcepts/timds@latest submissions
```

For parallel edits, check `timds active-work --brief` in the session folder.
Use separate sessions for independent releases or start one child session
per contributor with `--draft NAME` for a combined review. Declare paths
with `start --on` or `claim --on`. Supporting hosts warn about overlaps even
when agents share a login. A save applies the host's merged snapshot while
preserving later local edits. If `localConflicts` is present, keep any
submission receipt and reconcile before continuing. See
[parallel editing](docs/timds-cloud.md#parallel-editing).

For review, run
`npx --yes @dtconcepts/timds@latest submit --no-auto-publish --note "Describe the change" --json`.
For an authorized automatic release, replace `--no-auto-publish` with `--auto-publish`.
If the receipt includes `submission.publicationId`, run the returned
`checkCommand` to follow that release and skip manual publication.

**[System agents](docs/timds-cloud.md#operating-system-agents).** A host
administrator can manage up to 25 agents per Design System. Each has its
own log. Agents you create with `timds agent create` start paused.
Use `timds agent list --system-id ID` and
`timds agent status --system-id ID --agent KEY --json` to check existing
work before requesting a wake. `timds agent list|create|delete|rename` manages them, and
`timds agent status|snapshot|log|note|task|withdraw|standing|lift|answer|sent|charter|model|effort|species|pause|resume|redact` reads
one agent's state and manages its log. `timds agent model NAME` and `timds agent effort VALUE` set one agent's
default model and effort without waking it. `--clear` restores inheritance.
On supporting hosts, a [timer wake](docs/timds-cloud.md#timer-models-and-temporary-workers)
can use a cheaper model. An agent on Pi (API) can choose a temporary worker
for a single assignment without recruiting a teammate.

**[Workstreams](docs/timds-cloud.md#workstreams)** are optional. A Workstream
owns an ongoing outcome, such as growing qualified inquiries from search.
An Initiative proposes a way to improve it, such as making the quote form
easier to find. Changing the call to action on a page is a task.

Use `timds agent workstream KEY --file PATH` or `--stdin` with a one-line
`purpose` safe to share with teammates. Include `name` to create a paused
Workstream with Read. The worker chooses how to assess progress using
authorized evidence. Add a private `charter` for owner limits or success
criteria and `cadenceSeconds` for a specific interval. Both are optional.
To convert an eligible ordinary agent, pause it and confirm its current
source access with `reviewAccess`.
Conversion can preserve Publish. `timds agent retire KEY` ends the
responsibility, revokes grants and keeps the history.
Move one Design System at a time. Ordinary agents, existing client
assignments and their grants can stay in place alongside Workstreams.

Read [estimated model spend](docs/timds-cloud.md#estimated-model-spend) in
`timds agent status --json` for the current and latest wakes, or in
`timds agent log --json` for history. API estimates include temporary
workers. Use `funding` to count subscription wakes separately. On older
hosts without that field, count the `codex` and `claude` harnesses as
subscriptions and other wakes as API.

For Pi, check [Settings → AI billing](docs/timds-cloud.md#design-system-api-billing)
on the selected Design System. Host billing uses the installation gateway.
With **Bring your own keys**, each provider needs its own key and a failed
call never switches to host funds. Check the wake's `billing.mode` and
`billing.revision` in JSON to see which settings applied at the time.

On supporting hosts, `timds agent decisions --status open` lists
[founder and client decisions](docs/timds-cloud.md#decisions) for the selected
system. Use `--all` to read across systems. Pin the system and agent,
then use the item's `seq` for `timds agent answer ASK_SEQ TEXT` or
`timds agent withdraw-decision ASK_SEQ`. An outgoing question can expire
while the decision stays open. For explicit founder approval, review the
question in Studio Decisions and choose **Approve** with your current
administrator login. Typing `Approved.` records an ordinary answer.
Check for `outcome: "approved"` on the decision.

Open tasks stay in `status` until closed or withdrawn. Check `nextWake`
for a timer, including a [daily manager's reset check](docs/timds-cloud.md#daily-model-budget).
`timds agent standing TEXT` gives an instruction shown at every wake until `timds agent
lift SEQ` ends it. Withdrawal and lifting need `--yes` off a terminal.
`timds agent inbox` lists agents awaiting an owner answer across systems.
`--agent KEY` names the agent. When this flag is optional and omitted, the
CLI selects the system's sole ordinary agent or stops if it cannot choose.
On supporting hosts check `sourceAccess` in `timds agent status --json`.
An administrator can [set source access and grant data reads](docs/timds-cloud.md#agent-permissions)
under **Agents → Setup → Permissions…** in Studio.
To retry an owner log append, pass the same `--agent KEY`, `--event-id UUID` and content
to the same system and host. The agent records the event once. A note,
task, withdrawal, standing instruction, lift, answer or charter requests an
immediate wake. Use `--later` to leave it for the next wake. With
`--as coordinator`, delivery defaults to `--later` unless you add `--now`.
Omit `--as` for decision withdrawals and owner reports of client answers.
Host administrators can use `timds agent settings` to read or change the soul,
default model, reasoning effort and wake bounds for system agents.
Check `status` for agent overrides and species inheritance. The model and
effort also apply to designer Requests, toolkit repairs and follower updates.
On supporting hosts, [My runner](docs/timds-cloud.md#personal-runners)
in Studio lets you choose a subscription model for your own Designer
Requests on one Design System.

**[Teammate creation](docs/timds-cloud.md#delegating-teammate-creation).**
`timds agent team-limit N --agent KEY` sets how many teammates an ordinary
agent can recruit over its lifetime (0–24, default 0). The key is required.
Recruits start automatically, can publish and can incur charges. Check
`timds agent status` for usage and the limit. Setting the limit to zero
leaves existing teammates running.

On supporting hosts the owner can separately allow an agent to
[archive and restore teammates](docs/timds-cloud.md#delegating-team-management)
or [read site contact totals](docs/timds-cloud.md#site-contact-totals).
An archive stops runs and keeps the agent's work. `timds agent status`
names the agent that archived it and quotes pause reasons. With `--json`,
check `archivedBy`. When using `runHostedCommand("agent-append", …)`,
set `agent.key` explicitly for approvals, recruitment and team management changes.
For [approvals](docs/timds-cloud.md#decisions), omit optional selectors to use
the defaults. A blank host, system, root or credentials path stops the write.

On hosts with the [agent family tree](docs/timds-cloud.md#agent-family-tree),
an agent can inherit charter sections, a soul, a model and an effort from a
species in one versioned, host-wide tree. `timds agent species [KEY|--clear]`
shows or sets one agent's species. Inheritance changes at the next wake.
An exact species assignment can also grant or remove default shared gateway
access immediately. For ordinary agents, check `gatewayDefault` and `gateway` in
`timds agent tools --agent KEY --json`. For agents with a species,
`timds agent charter` prints only the
agent's own charter and describes inheritance on standard error. A missing
or redacted charter leaves standard output empty. Use `--inherited` to
read the shared text.

On hosts with [Team Memory](docs/timds-cloud.md#team-memory),
`timds agent memory --system-id example/core` reads shared owner guidance
and searchable agent findings. Owners can add guidance from a file or
stdin, share an eligible owner input by reference or withdraw an item.
`timds agent memory share --agent KEY EVENT_SEQ --system-id example/core`
previews the exact owner text before confirmation. Ordinary agents
receive guidance at their next wake. On hosts with [company history](docs/timds-cloud.md#company-history),
all agents in the system can search findings. When the wake's `TOOLS.md`
offers work and stream search, they can also look up a teammate's journal,
tasks and founder decisions and filter shared events by text, sender and date.
Workstream logs stay private.

On hosts with [initiatives](docs/timds-cloud.md#initiatives), the Company
Lead can save ideas during ordinary wakes. On supporting hosts a Workstream
can [propose an idea or claim an unassigned review](docs/timds-cloud.md#workstream-proposals-and-claims)
without a Lead when the wake permits shared text. Use
`timds agent initiatives --system-id example/core` to read the internal
history and owner feedback. Add `--offset 20` for the next page. With
company history, the client manager can [check progress](docs/timds-cloud.md#ask-about-progress)
independently and share verified changes. Saving or reviewing an idea
starts no work and sends no client message.

The [client manager](docs/timds-cloud.md#client-updates) decides when
and how to contact the client, independently of initiatives. A Messages
client can also [verify a private mailbox](docs/timds-cloud.md#email-notes-for-messages)
for one-way updates. These require a visible owner Cc. The host commits
the manager's messages only when the wake succeeds.

On hosts with [daily model budgets](docs/timds-cloud.md#daily-model-budget),
a direct owner standing instruction like `Daily model budget: USD 15` on
a team manager gives the system one daily allowance for API-funded wakes
and their temporary workers. Changing keys or billing mode keeps earlier
spending in the total. Designer Requests and follower updates are separate.
It resets at midnight Eastern by default. Supporting hosts also offer
10 AM Eastern. If the allowance runs out or measured tokens lack a price,
pending API work waits for the reset.

On supporting hosts, the owner can set a [weekly model budget](docs/timds-cloud.md#weekly-model-budget)
for a lead with team management. A direct standing instruction such as
`Weekly model budget: USD 20` helps the lead pace work using an estimate
of the team's API spending. Spending can exceed this amount.

[Staff subscription wakes](docs/timds-cloud.md#staff-subscriptions) wait
for the selected provider and never switch to API billing. Updated staff
runners can run one Codex job and one Claude Code job at the same time.
On supporting hosts, waiting Design Systems take turns on each available
slot. Each system automatically shares 50 subscription wakes per day
across both providers, separate from API spending. Check `nextWake` in
`timds agent status --json` to see when the host will check again.

`timds agent tree` shows the tree and its versions. Download it with
`--file PATH` and keep the active version ID. After editing,
`timds agent tree publish --file PATH [--note TEXT]` stores a version
without changing any agent. Use `timds agent tree activate VERSION --expect ID`
with the saved ID to catch changes made during editing. Activate an
earlier version the same way to roll back.

On hosts with [client managers](docs/timds-cloud.md#client-managers),
`timds agent create --role client --name NAME` stages a paused, read-only
manager on a system that already has an agent. Its key
defaults to `client`. On supporting hosts, all client managers automatically
inherit `client-manager` whenever the active tree includes it, even during
setup. You cannot clear or switch that species while the tree provides it.
For a single Messages or email channel, assign a lead or website editor
before inviting the client. Leave the manager paused until the client joins.
Existing unassigned managers keep their connections but cannot issue new
invites. Select the manager with `--agent KEY`. The question counts in
`list` and `inbox` cover owner questions.
On supporting hosts, several client questions can be open at once.
Check `status --json` for each outgoing question's `seq`, delivery and
`review` flag. For enabled assignments, `timds agent webmaster` lists
`questions` oldest first and keeps `question` for the oldest or null.

The host records Slack and email events and receipts. For an authorized
Messages-only relay, use `answer SEQ --as client` for a [matched reply](docs/timds-cloud.md#matching-messages-replies)
and `note --as client` for ambiguous text. On supporting hosts, add
`--ask SEQ` to reference an open or closed question without answering it.
After delivery, `timds agent sent MESSAGE_SEQ --agent KEY` records a
receipt without sending a message or waking the manager. Client messages
and receipts never clear a failure hold.
On supporting hosts, `--agent` also accepts the permanent `handle` from
`timds agent list --json`. `timds agent settings` shows the ordinary manager's default charter.

On supporting hosts, [start a Client Agent on independent channels](docs/timds-cloud.md#client-agent-without-a-lead-or-editor)
without a lead or editor. Pass
`{"action":"activate","manager":"client","channel":"multi","standalone":true}`
to `timds agent webmaster configure --system-id ID --stdin` with the
manager's key. Activation starts the manager and can incur model charges.
Use `workstreamRoute` on the same command to [connect or disconnect one
Workstream](docs/timds-cloud.md#private-workstream-routes) on an eligible
assignment. Only the Client Agent contacts people. Private handoffs grant
no approval, access or spending authority.

To collect bugs, requests and feedback without a hosted site,
[connect the manager directly to a company lead](docs/timds-cloud.md#direct-line-to-a-company-lead).
Use
`timds agent webmaster configure` with `action: "activate"`, `manager`,
`lead` and `channel`. The lead keeps its normal work, team and tools.
On an eligible active direct line, the activating administrator can use
**Change lead…** in Studio for future handoffs without replacing the manager.
The CLI's `lead` action is for website pairs only.
Use [independent client channels](docs/timds-cloud.md#independent-client-channels)
to start the manager with `channel: "multi"` and either a ready lead or
`standalone: true`. Check
`contact.email` for the manager's reserved address and `inbox.ready`
for public replies. In Studio, open **Agents**, select the manager and
choose **Channels**. On supporting non-sponsored assignments, give each
phone its own Messages link and verify each mailbox separately. Use
`verifyEmail` for the original mailbox and `addEmail` for another.
For [verified client email](docs/timds-cloud.md#verified-client-email),
reply with `CONNECT` in its own first paragraph. Once verified, send notes
and files to the named address and answer ordinary questions by replying
directly to their email. Formal approvals still require the exact command.
The activating administrator can connect Slack using the host app or
set up a customer app in Studio for this assignment.
The manager shares context across linked contacts. Replies follow the
original connection. On `multi`, a text or email `STOP` disconnects only
that phone or mailbox. A [Slack `STOP`](docs/timds-cloud.md#slack)
disconnects Slack for everyone on the assignment. Public email senders
have separate conversations.
Existing active assignments can receive public mail automatically on a
mail-enabled host.

For [Slack alone](docs/timds-cloud.md#slack), use `channel: "slack"` and a
`slack` object with `teamId`. By default the manager receives explicit
@mentions of the app in that workspace. Add `channelId` to receive all
human text messages in one dedicated channel. Check the audience first.
Everyone on the assignment shares one client history and anyone can
end the connection with `STOP`. Slack activation starts the manager
immediately with a ready lead, without an invitation. When
[reconnecting or replacing a manager](docs/timds-cloud.md#check-status-stop-or-reconnect),
keep the independent lead.

**[Website-only webmaster](docs/timds-cloud.md#website-only-webmaster).**
On supporting hosts an owner can pair a dedicated client manager with a
restricted editor. The manager handles all client contact in Messages or
email. For a client request, the host asks before publishing the exact
text change and checks the public page. Only the client can approve, with
`APPROVE <code>` in Messages or `ANSWER APPROVE <code>` on the review email.

An owner can [connect a company lead](docs/timds-cloud.md#connect-a-lead).
The lead decides what the site needs and asks the editor privately. The
editor can publish the lead's change without a client review. The lead
checks the live result and also receives a receipt for each verified
client change. The manager and editor keep their conversation private.

Read `timds agent webmaster --system-id ID` before setup. Use
`timds agent webmaster configure --system-id ID --stdin` or `--file PATH`
with one private JSON action to activate, upgrade, connect a lead, invite by
email, reconcile email or Slack delivery, or revoke. Reconciliation requires
the current delivery's `messageId` UUID. On Slack, let `retry` finish
automatically and check app access on `failed`. Only `uncertain` needs
reconciliation on Slack.

Use [`upgrade`](docs/timds-cloud.md#upgrade-a-connected-messages-manager)
for a connected Messages manager to keep the relay and conversation without
another invite. Both commands return JSON. Website activation and upgrade start the editor.
Check `timds agent status --agent KEY --json` for `webmaster` and
`charter.webmaster` on the manager and any dedicated editor. Messages uses a private invite and
an external relay. A Messages-only opt-out pause requires the manager's
explicit `--agent KEY`. Independent channels need an updated relay. Only the host handles email events and receipts.
Cloudflare and Resend stay off until configured.
For [email recovery](docs/timds-cloud.md#check-status-stop-or-reconnect),
leave uncertain delivery on hold. Only use `ownerCopyRevision` after
confirming no handoff and approving a change to the recipients.

On supporting hosts, a new Messages client receives a
[contact card](docs/timds-cloud.md#email-notes-for-messages) first. The
saved contact shows TimDS followed by the manager’s name, such as
`TimDS Avery Lane`. The card includes the phone number and email address.
Direct managers use the title `AI contact`. Website pairs include the
client’s public website when available. On a direct line or with a lead
connected, the manager introduces itself to the client as the team's AI contact.
Text `CARD` for another copy or `EMAIL` for the address. Anyone can email
the named address without pairing. Replies go to the verified sender
with the configured owner on Cc. Only the linked client can approve
changes in Messages.

Use `timds agent fleet` for up to 200 agents by default, 500 with
`--limit 500`. Check `incomplete` and `hasMore` for gaps.

On supporting hosts, select the Design System in Studio and open
**Connections** under **Team tools**. Choose **Company apps → Browse apps**.
[Connect an account](docs/timds-cloud.md#openconnector-apps)
and grant each ordinary agent read access separately. Each Design System
has its own accounts and grants, even within one organization. Use
`timds agent tool call openconnector list_apps --agent KEY --system-id ID --json`
to see which accounts that agent can use. The shared staff gateway and
[client Slack channels](docs/timds-cloud.md#independent-client-channels)
have separate settings.

For accounts already connected through the [company Worker](docs/timds-cloud.md#company-worker-grants),
open **Connections → Existing agent access** in Studio. Review, grant,
change or revoke access per agent, including ad management and Facebook
budget allowances. These grants remain the only outside services available
to client managers and designated website editors.

Ad grants default to read-only. Google Ads management can incur charges
without further approval. On supporting hosts, [Facebook management](docs/timds-cloud.md#company-worker-grants)
requires explicit approval for activation and for budget increases above
the grant's daily allowance per campaign. Without an allowance, every
increase requires approval. Set an account spending limit at Facebook
before granting management access.

Manage an ordinary agent's other outside servers with `timds agent tools`,
`servers` and `key set|remove`.
With toolkit 0.1.539 or later on a supporting host,
`timds agent company connect --url URL --agent KEY` adds a
[company server](docs/timds-cloud.md#company-tools) and its grant together.
It exposes only `call` and preserves the shared `tools` gateway.
`KEY` identifies the agent. Enter the secret grant at the hidden prompt
or pipe it in with `--stdin`. Verify a permitted read before relying on it.
Use `timds agent company disconnect --url URL --agent KEY` to remove the
pair and revoke the grant separately at the company service.
Use `timds agent tool list|call` to work through its configured servers.
`timds agent gateway on [--paths APP,...]|off` opts an agent into the host's
tool gateway, set up by an administrator in Studio's Host settings; its wakes
then also get a server named `tools`, which the owner reaches with
`timds agent tool list|call tools`.
`timds site content` lists collections and entries, reads, drafts, previews
and publishes entries with your TimDS content permissions.

**System event stream.** A hosted design system also has one private stream
of mail, web posts, host events and messages between agents. Host events
include publication and site outcomes. These never wake their initiator.
`timds stream senders|add|remove` manages who can send, and
`timds stream log` reads one page. Advance with `--after SEQ`. `add` prints a sender's web address
once, and that address is the credential. The same administrators use these
commands. Agents on one system can also write to permitted peers.
Client assignments limit handoffs to assigned colleagues and explicitly
connected Workstreams. For ordinary messages, the agent that
writes chooses whether its message wakes the other agent or waits for that
agent's next wake. These messages show in `timds stream log` too, from the
source `agent` with the type `agent.<from>.<to>`.

For external hosted session work, follow the per-system skill and use
`@latest`. Inside a system agent wake use the supplied CLI and identity.
If a workspace enforces a binary selection, use that exact verified executable;
never rewrite the installation record to bypass it. Use `npm install` instead
of `npm ci` when the fetched source has no lockfile.

`timds skills install --portal-url https://YOUR-HOST --system-id example/core`
adds the per-system hosted skill (`timds-<system>`, rendered from
`skills/timds-hosted-design-system/`). The same install includes
`operate-timds-agents`, which guides an owner through setting up and
directing a hosted system's agents, and `timds-publish-unattended`, the
procedure for publishing with nobody at the terminal: start with
`--no-wait`, read what a cut-off command printed, check the publication
and its site later, and find a publication whose id was lost.

After a successful session command, hosted `submit` or `publish`, or a
`publication`, `site`, `agent` or `stream` command, the CLI looks for the
nearest skills record starting at `--root` or the current folder, then its
parents, then the global record. If the record is older than the running
release, the CLI refreshes those skills, keeps local edits and reports the
refresh on standard error.
Help, dry runs and failed commands skip the refresh. An unreadable record
stops the search. If the installation falls inside a managed repository or
session, its paths or recorded system details are unsafe, or the refresh
fails, the CLI suggests a manual install on standard error.
`TIMDS_SKILLS_REFRESH=off` (also `0` or `false`) selects suggestion-only
behavior. See [installed TimDS Cloud skills](docs/timds-cloud.md#give-your-agent-the-skills)
for the allowed paths. `timds init
--standalone --provider hosted --portal-url https://YOUR-HOST` scaffolds local
source configured for a host; it does not create or register a system there.
Hosted creation through `systems create` is not an implemented command.
The `live` block in `timds.json` opts a system into native
hot module replacement in hosted live previews.

**Manual publication.** In a hosted workspace, `timds publish` publishes the latest
submission (or `--submission`) after rechecking current main and the
publisher grant, and requires confirmation (`--yes`; `--dry-run` reports
conflicts and checks without publishing); `timds rollback VERSION` also
requires a publisher and confirmation. Hosted `publish` prints the
publication id once the host accepts it; `--no-wait` returns then instead
of waiting, and `timds publication show PUBLICATION_ID` reads that
publication's state later without changing anything. In a Git checkout,
`timds publish` builds and checks,
pushes `artifact.publishRef`, and asks the legacy portal to promote that
exact build with an operator token; that path applies to the legacy portal
only, and a TimDS host has no such route. `extract --publish` uploads
the derived layer and consumer bundle through the legacy portal's artifact
upload route, so it is for the legacy portal only as well: a TimDS host does
not serve that route and publishes the derived layer itself.

**Hosted sites.** `timds status` gives the live site preview address and
`timds diagnostics` reads its dev output when the preview fails. Use
`timds site show --wait` to follow a requested commit, or
`timds publish --wait-site` to track the published commit inline.
The submission Preview excludes the site. See the hosted site command
reference for deployment history and administrator retries.
[Hosted site commands](docs/timds-cloud.md#hosted-site-previews-and-deployments)

**Media.** `timds assets publish` uploads staged `media-local/` files to the
host's public storage (Git `submit` does this first); `assets pull KEY`
restores one and `assets backfill-metadata` measures older catalog entries
from their public URLs. Uploads go to the open hosted
session's host, else `--portal-url`, `TIMDS_PORTAL_URL`, `timds.json`
`media.portalUrl`, or the saved login; the retired `https://timds.com` portal
that older scaffolds recorded there is skipped. `extract --publish` selects
its portal the same way outside a session, is for the legacy portal only,
and refuses in a hosted session, whose host publishes the derived layer.

**Consumers.** `timds consumer register` and `timds consumer updates` enrol a
product for hosted pin updates and read their receipts; `timds consumer
notes` reads and resolves designer notes left on a preview;
`timds consumer preview --publish` and the stock preview workflow (off until
`TIMDS_PREVIEWS_ENABLED` is `true`) upload previews to the portal;
`timds consumer init --draft-preview` and `timds consumer update --draft
NAME` preview an unpublished draft. Published pins fetch from
`https://design-systems.timds.com/<systemId>/artifact` unless `url` overrides
it; a system published by a TimDS host needs `url` set to its public root,
since without it sync assumes a different host layout and fails.

**Hosted MCP.** `timds mcp` started in an empty workspace with
`TIMDS_PORTAL_URL` set serves the hosted editing tools, and `timds mcp read
--draft NAME --system-id ID --portal-url URL` serves a draft's derived layer.
`consumer init` registers the host's `timds-design-system-read` HTTP MCP
server in `.mcp.json` when a host has been selected. Its client authorizes at that host. For an
existing portal connector, run `consumer init --portal-url HOST` and authorize
your own client again. An ordinary toolkit upgrade keeps the legacy endpoint
until the owner selects the replacement host.

Running and administering a host is documented in the host repository, not
here; see [docs/hosted-operations-moved.md](docs/hosted-operations-moved.md).
