# Design System

__CONTRACT_DESCRIPTION__

`AGENTS.md` is the working contract for anyone, human or AI agent, who edits
this system: where things live, how pages reach the machine-readable layer,
and what is protected. Read it before the first change.

## Installation mode

The selected toolkit is recorded in `.timds/installation.json`. Binary mode
(`schemaVersion: 2`, `mode: "binary"`) pins an exact `timds-cli` release and
needs no separately installed Node or npm for stock commands. Use
`timds-cli --version` and `timds-cli doctor` to compare running and selected
versions. Npm-specific installation and dependency-upgrade steps below apply
only to npm mode. For binary upgrades, install a checksum-verified executable,
then run `timds-cli upgrade --version EXACT_VERSION`; executable replacement
and workspace selection are separate. Existing npm systems preview migration
with `timds-cli installation adopt --binary`, then explicitly use `--apply`.
Authored documentation is not rewritten by adoption or upgrade.

## Designers design here, developers ship it

Designers do all of their work in this repository and never touch the
toolkit: the skills under `.agents/skills/` (and, for Claude Code, the
`.claude/skills` link to them) run it for them.

| Say | Skill | Result |
| --- | --- | --- |
| "Let's start" | `design-start` | Installed, built, local preview open, change branch ready |
| "Here is the new logo" | `design-media` | Staged, published, placed on the page, in the brand kit |
| "It's done" | `design-ship` | Validated, reviewed at both widths, changelog note written, draft pull request open |
| "Give it to the developers" | `design-handoff` | A brief naming the version to pin and the designs to port |

In a standalone repository, merging a pull request releases a dated version
(`2026.10.12-1`: the day and the release number that day) and publishes it.
If an operator has removed `version` from `timds.json`, merging publishes the
commit without advancing a system version or rolling up the Unreleased notes.
An embedded system (`design-system/` inside a product repository) has no
release automation: its CI only validates, and the merge lands the rebuilt
`design-system/dist/` in the product itself. A separate product pins a
release and a developer carries it across with the product's
`timds-update-design-system` skill. A site in this workspace reads the
system directly. See “A website in this workspace” below.

## First local run

```bash
npm install
__TIMDS_CLI__ doctor
__TIMDS_CLI__ check
__TIMDS_CLI__ brand
__TIMDS_CLI__ dev
```

`npm install` creates the lockfile in a fresh scaffold; commit it and use
`npm ci` afterwards. `check` builds and validates the artifact. `brand` prints
the derived brand kit with a fix for every gap; a fresh scaffold reports no
logo and no voice guidance until you add them in the ordinary starter;
a brand kit has an authored Voice page and reports its assumed sample voice. `dev` starts the
repository-declared authoring server. `preview` serves the exact generated
static artifact that TimDS will publish.

Editors can run `__TIMDS_CLI__ check --json` to open source findings at
their workspace-relative path and one-based line.

## Starter viewer

New contracts include authored pages, styles and catalogs under `src/` and
small build, check and dev stubs under `scripts/`. Those stubs run the renderer
from the selected TimDS release. The starter exists so the contract builds
and validates immediately; replace its neutral tokens and
examples with approved client foundations rather than treating them as brand
guidance. It is organized as views (Brand, Web DS, Digital DS, Social DS,
Print DS, Use), each a list of pages, all rendered into one shared shell. Some pages are authored from the starter
tokens; the rest are declared as planned and built once someone writes them.

| Path | Purpose |
| --- | --- |
| `tokens/<group>.json`, `media/<group>.json` | Authored token and media key maps; the build emits each token as a `--group-name` CSS custom property in `tokens.css`. `tokens.json` and `media.json` are generated views of the groups, never edited |
| `src/site.json` | The views and their pages, authored or planned; drives the navigation and the overview |
| `src/formats.json` | Every print sheet and screen canvas the system produces, each tied to its page; `{{formats:GROUP}}` tables and `{{canvas:ID}}` previews read it |
| `src/posting/blog.json` | The blog posting template: an article's named blocks in page order and what a writer puts in each; `{{posting:preview}}` and `{{posting:blocks}}` show it, the stylesheet styles each block by id, and the consumer bundle publishes it |
| `src/pages/` | One fragment per authored guidance page, such as `src/pages/brand/color.html` |
| `src/designs/` | Optional design references for separate products, built to `/designs/` |
| `site/` | Optional workspace site with its own HTML in `site/src/website/`, Astro routes and templates |
| `src/layout.html` | The viewer shell for guidance pages |
| `src/styles/system.css` | The system's own styles, the base styles and components a product adopts |
| `src/assets/` | Small optimized assets such as logos, copied into the artifact |
| `scripts/build.mjs`, `dev.mjs`, `check.mjs`, `src/scripts/compose.js`, `src/styles/canvas.css`, `src/styles/viewer.css` | The build, dev and check stubs that run the TimDS renderer from the package, composer plumbing, the format preview engine, and the documentation chrome, all managed by starter sync and replaced on upgrade (an extra build step goes in `timds.json` `workspace.after.build`) |
| `CHANGELOG.md` | Release notes, rendered at `/changelog/`; add to `## Unreleased`, leading with the area the change touches |
| `media-local/` | Ignored full-resolution originals, staged by `assets add` |

The starter `dev` server builds once and serves on `http://127.0.0.1:4321`. It
does not watch files, so rerun `__TIMDS_CLI__ check` after an edit and reload.

Fresh scaffolds select `home: "use"` in `src/site.json`, serving Use at
`/` and the overview at `/overview/`. With `home` unset, the overview stays at
`/` and Use stays at `/use/`. Starter sync, upgrade and parent feeds preserve
this routing choice, including its absence, so existing authored links keep
working.

The ordinary starter previews social, digital and print formats on the front
page. Each card opens its preset in Compose. The cards use the system name
until the media catalog points to a local `logo` or `logo-on-dark` asset.
To replace the sample copy, put up to three headlines and two button labels
in `src/copy.json` as the strings `headlines` and `ctas`, one entry per line.

## Brand-kit systems

When the starter record says `brand-kit`, a fresh kit opens on Landing and
organizes Brand, Web, Social, Ads, Email, Print, Events, Decks and Use separately.
Its stock pages read tokens, copy and media slots in Minimal, Accent, Bold and
Photo treatments. The designer's agent fills the data and records evidence;
the owner reviews what is observed, assumed or unresolved. Copy stays in
`src/copy.json`, small approved local media stays in `src/assets/` with its
catalog record, and the Evidence page keeps captured facts and decisions.
Use has Landing (at `/` by default), Compose at `/use/compose/`, and Install.
The overview is preserved at `/overview/` with the default home choice.
The promoted “Start making” action opens Compose, whose presets include every
kit format, including Print, Events and Decks. Landing cards select a format
for the composer. Foundation and channel pages show previews before the Spec
drawers with slot evidence and technical tables. An upgrade keeps shared
plumbing current and preserves authored values and pages.

## Brand concepts

A concept is a proposal stored in `src/concepts/<id>/concept.json` beside its pieces. Take colors, fonts and media from the system. Read a concept to learn the direction and its reasons, or because the task is about that concept.

Review the directions under `/concepts/`. Add a proposal with `__TIMDS_CLI__ concepts add PATH [--id ID]` or seed the sample in an existing system with `__TIMDS_CLI__ concepts init`. Mark at most one concept approved. Put a card into a page with `{{concept:ID}}`, list the approved direction with `{{concepts:approved}}`, and run `__TIMDS_CLI__ check`. All concepts travel with the published artifact.

## Website designs

Designs under `src/designs/<design>/` use the system's own stylesheets and
one HTML file per designed route and state (`pages/contact.html`,
`pages/contact.sent.html`). A developer ports these references to a
separate product. `check` builds the designs to `/designs/` and
allows JavaScript interactions. It refuses inline styles, undeclared classes
and relative references. Both starters omit these references by default.
`__TIMDS_CLI__ designs init` adds an optional sample for a separate product.

The scaffold itself stays current: `.timds/starter.json` records the starter kind and its
scripts, viewer stylesheets, views, and asset formats TimDS wrote, and every
`__TIMDS_CLI__ upgrade` brings the stock scripts and viewer stylesheets to
the installed release (they are TimDS's in a fresh scaffold; a local change
to them is replaced and reported) and appends new views, planned pages, and
formats without touching what this system declares.
`__TIMDS_CLI__ starter status` reports the starter level; a step that changes what visitors see waits for
`__TIMDS_CLI__ starter migrate --accept ID` or `--decline ID`.
A missing starter record, missing level or level below the supported floor
requires regeneration from the current starter. Upgrade, sync, migrate,
feed and shoot refuse it with `below_floor` before writing; check and doctor
warn without migrating it.

## A website in this workspace

`__TIMDS_CLI__ consumer scaffold emdash --workspace` creates the system's own
EmDash site under `site/`, with no pin. In an embedded repository the folder
is `design-system/site/`. Keep one source per route. Edit native Astro routes,
division fragments and article templates in `site/src/`, and article content
in EmDash. When `site/.timds/emdash.json` records template 15 or later or
`website: "src/website"`, edit ordinary HTML pages and their shared layout
in `site/src/website/`. To move an older site's pages from `src/designs/`,
first review `__TIMDS_CLI__ consumer migrate-site`. Supply the public site
origin with `--site-url HTTPS_ORIGIN` to update links from guidance pages.
Only `--apply` changes files.

The site reads tokens and linked stylesheets from the system. Keep reusable
brand and component guidance in the system's `src/pages/` so agents working
on the site, PDFs or other collateral can find it in the published guidance
without access to the site. Review the site and system together. Deployment
remains a separate decision.

The site is its own npm package. Install with `npm ci` in that folder, then
run the system's `dev` command to review it under `/site/`. Root `check`
excludes the site: also run `consumer check --root SITE_PATH --no-fix --json`
using its path from repository root and `npm run build` inside the site.
Without `--no-fix`, the site check rewrites supported exact-token literals.
Follow the site's `AGENTS.md`, `DESIGN_SYSTEM.md` and installed consumer skills.

Section declarations and shared schema live in the site's `sections.json`
and `section-schema.json`. An authorized developer change runs
`npm run sections:sync` there, then consumer check and build; an existing
database needs explicit schema setup too. Normal checks do not sync source.
The site, its consumer skills and its marked guidance are product source;
ordinary root upgrade never refreshes them. `--existing` is withdrawn.
For a separate pinned site repository, use `consumer scaffold emdash --root
PATH --design-system GIT_URL` instead.

## Offshoots

Local `shoot` currently runs through the npm distribution; do not substitute
`timds-cli` for that creation step. After reviewing and committing the new npm
offshoot, binary users explicitly adopt it with
`timds-cli installation adopt --binary --apply`. Feed and sever retain the
selected execution mode.

An offshoot starts from a parent's immutable published source and keeps a
parent link for later updates. The designer's agent runs the toolkit on the
designer's behalf. To create a new local system:

```bash
__TIMDS_CLI__ shoot example/core --system-id example/child --root ../child --mode structure --version RELEASE
```

The destination must be new or empty. An absolute or `./` / `../` local Git
checkout can replace the system ID; pass its `--source-id UUID` and optionally
`--ref REF` to select a committed tree. New child IDs are lowercase. Custom
dependencies install with lifecycle scripts disabled; `--install` explicitly
permits a reviewed custom installer or npm lifecycle scripts. Creation still
runs the declared build/check. Full mode carries every source layer. Structure
mode carries
verified toolkit plumbing, navigation, whole format catalogs, token names
and role mappings. Missing page bodies become planned pages; values become
CSS `initial`, which `check` reports as unresolved warnings. Media and website
designs are omitted and neutral shell files fill missing stock. These warnings
describe foundations still to author before the system is a finished brand.

The optional parent-authored `.timds/stock.json` explicitly declares reusable
structure: `{"schemaVersion":1,"paths":["src/styles/system.css"]}`. Publish
the declaration before shooting off. Paths name exact existing regular HTML
files under `src/pages/`, CSS files under `src/styles/`, `src/layout.html`, or `src/copy.json`.
Globs, links, media, designs and configuration are refused.

`.timds/parent.json` records schema version 1, the parent system ID and source
UUID, version, source commit, mode, `baseline: {site, formats}` and `files`,
the hash of each declared stock file the parent last wrote. It is
protected ancestry, preserved by starter sync and upgrade. For an offshoot,
those commands update toolkit plumbing while leaving catalogs and declared
stock to the parent feed and every other page to this system. Layout maintenance remains limited
to missing stock stylesheet links.

`__TIMDS_CLI__ feed [--version RELEASE]` advances unchanged catalog fields,
appends missing entries with pages planned, and keeps local edits as grafts.
Use `--from ../parent` for a local committed parent tree with the saved source
UUID. A reported graft shading a parent change can be kept or edited to let
the parent through. Feed never writes plumbing; only upgrade does. A declared stock file is refreshed while this
system's copy is unmodified; a changed or removed copy is a graft and stays,
and tokens, media, designs and undeclared files are never replaced. Feed
requires clean files where it writes, checks the
workspace and rolls its writes back on failure. The baseline advances only
on success.

`__TIMDS_CLI__ sever` permanently removes the local parent baseline after
confirmation; `--yes` records explicit confirmation. Source remains and the
system becomes independent.

Declare framework-specific local commands as argument arrays in `timds.json`:

```json
{
  "workspace": {
    "install": ["npm", "ci"],
    "dev": ["npm", "run", "dev"],
    "build": ["npm", "run", "build"],
    "check": ["npm", "run", "check"]
  }
}
```

The commands execute only on a designer workstation or in isolated CI (`check`, `upgrade` and `starter sync` run them there).

The design system should use the client repository's existing framework. For example, an Astro client site can declare commands that target the site package from this directory:

```json
{
  "workspace": {
    "install": ["npm", "--prefix", "../client-site", "ci"],
    "dev": ["npm", "--prefix", "../client-site", "run", "dev"],
    "build": ["npm", "--prefix", "../client-site", "run", "build:timds"]
  }
}
```

TimDS consumes only the resulting `__DIST_PATH__`; Astro or another framework remains a repository-owned authoring detail.

## Full-resolution public media and B-roll

Do not add large originals to Git or `dist/`. Put them under the ignored
`media-local/` workspace and give each one a stable logical key (the file
path is read from the repository root):

```bash
__TIMDS_CLI__ assets add __MEDIA_LOCAL__interview.mp4 \
  --key founder-interview \
  --title "Founder interview" \
  --tags interview,b-roll
```

The starter viewer does not read the ignored original: `{{media:KEY}}`
resolves to a small optimized copy under `src/assets/`, and only a framework
viewer that serves staged files with `localMediaResponse` shows it locally.
Publishing the staged file to public object storage needs a TimDS host; see
"If you use TimDS Cloud" below.

TimDS uses `ffprobe` during `assets add` to record timed-media duration and video
dimensions.

## Optional video production

Video is optional and off in a new contract. `__TIMDS_CLI__ video init` adds
the `video` block to `timds.json` and scaffolds the contract, board catalog,
asset map, and a lab sample under `video/`.

When `timds.json` enables `video`, this repository owns the client-specific
contract, asset choices, scripts, publishing data, captions, and production
records. The installed `@dtconcepts/timds` package supplies the video engine and
commands directly. An optional contract-owned `producer` block can supply
client role labels, structure, CTA copy, and asset vocabulary to TimDS's
programmatic producer/compiler without adding client runtime code:

```bash
__TIMDS_CLI__ video doctor
__TIMDS_CLI__ video check TOPIC
__TIMDS_CLI__ video lab NAME --plan
__TIMDS_CLI__ video lab NAME
__TIMDS_CLI__ video studio TOPIC
__TIMDS_CLI__ video render TOPIC
```

`video lab` previews a `video/lab/` compile request the way an automated Video
Lab ships it: compiled through the `producer` block, narrated with measured
word timings, footage and cover chosen from the registered catalog, and opened
in Remotion Studio with this repository's components. `--plan` estimates timing
without generating audio; `--silent` explicitly requests a silent preview.
`video check` compiles every lab input.

TimDS supplies the default Remotion component set. To begin with an identical
client-owned copy that can evolve independently, generate one snapshot:

```bash
__TIMDS_CLI__ video components init
```

The command writes and declares one complete visual component module in the
Design System. TimDS upgrades never overwrite it. The command refuses to run
again unless `--force` is explicitly used to discard client changes and reset
to the currently installed defaults. A client may instead declare one reviewed
partial override module at `video.components`. Do not create a second package,
copied Remotion engine, rendering script, or per-topic TSX file. Generated
working files and review packages stay under ignored `video-local/`.

## Before review

```bash
__TIMDS_CLI__ check
__TIMDS_CLI__ brand
__TIMDS_CLI__ preview
__TIMDS_CLI__ diff
```

When asked to submit the reviewed local change:

```bash
__TIMDS_CLI__ submit --message "Describe the design-system change"
```

Submission creates a draft pull request. In a standalone repository, an
operator's merge accepts the change for automatic publication; rollback
remains a separate operator decision.

## Linked consumer repository (standalone repositories)

In a standalone repository every accepted change on `main` becomes a
release: CI synchronizes a declared version and publishes that exact commit. When
`timds.json` also declares a `consumer`, the same run then opens or
refreshes a pull request in that product that moves its pin to the release.
Configure a `TIMDS_CONSUMER_TOKEN` repository secret with contents and
pull-request access to that consumer repository.

The pin takes one of two forms. A product with a **published pin**
(`designSystem.version` in its `timds.consumer.json`) is moved to the
release through its own toolkit, which fetches and verifies the published
bundle into its gitignored `design-system/` directory; no Design System
bytes enter the product's repository. A product that still carries this
system as a **git submodule** gets its `design-system` gitlink advanced to
the exact commit; it owns only its `.gitmodules` record and the reviewed
gitlink, and a same-host relative URL such as `../client-design-system.git`
lets authenticated HTTPS and SSH clones both resolve within the
organization. `timds consumer migrate` in the product moves it from the
submodule to a published pin.

Day-to-day changes go under `## Unreleased` in `CHANGELOG.md`, each note
led by the area it touches (`Brand · Color: ...`, `Print DS: ...`). When the
file exists, Git `submit` checks for a note unless the branch and working
tree change only the workspace site. In a versioned standalone repository,
merging an accepted change rolls those notes into the next version. The
label combines the UTC date with the release number for that day
(`2026.10.12-1`, then `2026.10.12-2`). The built system shows the history
at `/changelog/`,
linked from the version in the app bar, and publishes it as
`changelog.json` for products moving their pin. Use `./scripts/release.sh`
only when intentionally releasing at a chosen moment or under a chosen
later version. Publication and the consumer update remain separate,
ordered CI work.

An operator may leave `timds.json` without a `version`. In that mode validation
accepts the package and lockfile's independent version, merge preparation writes
nothing, and notes stay under `## Unreleased`. The hand-release script does not
invent a version. A consumer submodule can still advance by commit; a published
pin needs the publication's label and is skipped when none is available. To
restore dated releases, the operator declares the first version, synchronizes
the package and lockfile, and writes its changelog section before merging.

## Toolkit upgrades

The repository selects the bounded TimDS `0.1.x` package line and commits its
resolved lockfile. It keeps only the repository-local AI skills and installation
record in Git. When a DT Concepts operator selects a new release line, keep the
package requirement at `0.1.x` and update the resolved lockfile before syncing
those managed files:

```bash
npm run timds -- upgrade --version 0.1.x
npm run timds -- defaults
npm run timds -- defaults --apply
```

Selection checks Git before regenerating `tokens.json` and `media.json`.
If local changes block selection, `--json` lists them in `error.paths`.
The command resolves one exact patch, restores the bounded requirement,
installs with `npm ci`, synchronizes adopted managed files, and checks the runtime
graph and workspace. Bootstrap an older CLI once with `npm update @dtconcepts/timds`
and ordinary `upgrade`. Adopt `--own-runtime` once to align existing direct
React/Remotion declarations. Define `check:timds-upgrade` for project producer,
render, and visual checks. Review and commit the exact tested lockfile; ordinary
PR checks and publication use it unchanged.

Shared video components are the default. To consolidate copied components,
preview `video components migrate`, then apply with `--apply` on a feature branch.
Review the inventory, retained overrides, and horizontal/vertical images full
frame and over footage. Rollback bytes live in `.timds/component-migration/`;
revert the migration commit to restore the original contract and components.
Custom overrides require reviewed exact `runtime.testedVersions`. Deploy the
same compatible locked TimDS release on producer and renderer hosts.

Opt into draft dependency PRs with `upgrade --dependency-prs` and configure
`TIMDS_UPGRADE_TOKEN` in repository settings. This workflow does not merge or
deploy. Fleet registrations and credentials belong outside the public package.

Run defaults application on a feature branch. It migrates shared publishing
wording and budgets, retaining inherited client policy and recording supplied
values and persistent override paths in `.timds/defaults.json`. Commit that
baseline with the contract so updates advance unchanged defaults and keep client
choices, even when a later default matches them. Review the diff and run `__TIMDS_CLI__ check`.

An older standalone repository adopts the managed automatic release flow with
`npm run timds -- upgrade --root . --auto-release`. The command refuses
customized release files unless replacement is explicitly forced.

The CLI runs from `node_modules`; do not commit that directory or a copied
`.timds/cli` tree. Besides the package pin, the managed skills and the
installation record, an upgrade writes only what the starter sync above
owns: the stock scripts and viewer stylesheets, entries appended to
`src/site.json` and `src/formats.json`, the managed overview and Use
fragments while they are unmodified, missing stock stylesheet links in
`src/layout.html`, and `.timds/starter.json`. The explicit contract-layout
migration also creates authored token and media groups from the old aggregates,
records `.timds/contract-layout.json`, and regenerates the root `tokens.json`
and `media.json` views. Validation rebuilds the generated artifact. Upgrade
never replaces existing authored groups, `timds.json`, other pages,
`system.css`, framework configuration or this documentation. Adopted stock
release automation is refreshed within its recorded boundary; customized
managed files require explicit replacement. Review and commit the tooling
diff separately.


## Multiplayer source contract

Agents author key maps in `tokens/<group>.json` and `media/<group>.json`.
`tokens.json` and `media.json` are generated compatibility views when
`.timds/contract-layout.json` exists. `upgrade` migrates the earlier aggregates;
`check` enforces group layout and reference integrity. Do not edit generated
views. Token values may reference another key with `{color.brand.600}`.

Product repositories remain pinned to their published version until the
developer changes that pin.

## If you use TimDS Cloud

Everything above works with a local or Git checkout and no host. The rest of
this section applies when the system publishes media or releases through a
TimDS host, or works in hosted sessions. Media upload and `extract --publish`
use the hosted session's host, else `--portal-url`, `TIMDS_PORTAL_URL`, an
optional `media.portalUrl` in `timds.json`, or the host you signed in to.

### Auto-publish in hosted sessions

**Check Rolling publish with `__TIMDS_CLI__ submissions`.** Submitting to
main follows the host default unless the Design System has its own setting.
An editor with system write access can queue an eligible release of the
whole session, including collaborators' saved changes.

Your agent can choose for a single submission, even if the default differs.

- For a frozen Preview and manual review, use `submit --no-auto-publish --note INTENT`.
- For an authorized automatic release, use `submit --auto-publish --note INTENT`.
- To inherit the current setting, omit both flags.

Check that `__TIMDS_CLI__ --help` lists both flags first. If unsupported,
share a preview with `update --note INTENT`. A child session submits into
its draft. Choose review or release when submitting the draft itself to main.

When `submit` returns a publication ID, follow the printed `publication show`
command to check the result. Skip manual publication for that release.

Manual publication and rollback require publisher rights. To publish a
reviewed submission manually, run `__TIMDS_CLI__ publish --submission ID --dry-run`
and confirm `__TIMDS_CLI__ publish --submission ID` for that same ID. For
unattended publication add `--yes --no-wait`. Save the publication ID from
the acceptance line and use the printed `publication show` command for its
outcome. A hosted site deploys separately. Use `site show --wait --commit SHA`
with the release’s full source commit to verify that specific deployment.

### Git artifact publication (standalone repositories)

Outside a hosted workspace, `publish` without `--submission` needs the
`artifact.publishRef` a standalone `timds.json`
declares; an embedded manifest has none, so `publish` refuses there and the
product consumes the committed `design-system/dist/` directly.

After committing and pushing source changes, an authorized operator runs
`__TIMDS_CLI__ publish` to build, push the declared artifact ref and request portal
publication. Sign in with `__TIMDS_CLI__ auth login`, or configure an unbound
operator `TIMDS_ACCESS_TOKEN` in CI. Designer/website and consumer tokens cannot
promote a release.
The artifact ref must be separate from the remote default branch. Publication
refuses to push if it cannot resolve that branch name.

The portal's **Automatic updates** setting controls promotion. When on, the
command prints the root and pinned URLs and verifies the public release stamp.
When off, it reports a waiting candidate and a portal link for operator
publication. Repeating an already live identical release is a no-op.
`extract --publish` uploads CDN files separately. Managed release workflows
extract, push the exact artifact, then request promotion before updating a
linked consumer. A missing operator token fails the run before the version
advances.

### Publishing media

Authenticate once and upload the staged file to public TimDS object storage:

```bash
__TIMDS_CLI__ auth login
__TIMDS_CLI__ assets publish
```

Git `submit` performs the publish step automatically before building and
preparing the pull request. A hosted `submit` does not; publish staged media
explicitly before submitting there. Commit the stable catalog record in
`media/<group>.json` and the regenerated `media.json`. In older systems
without `.timds/contract-layout.json`, commit the changes to `media.json`
and `media/concepts.json` as applicable.
Staging remembers the catalog checksum. Publication refuses stale replacements,
including older staging entries without a baseline, and never removes another
logical key when storage reuses its asset ID. To keep the published asset,
remove its stale entry from `.timds/local-media.json` or run
`__TIMDS_CLI__ assets pull KEY --force`. Restage with `assets add FILE --key KEY`
only after reviewing an intentional replacement; keep optimized derivatives
under their existing keys.

Backfill an older catalog from its stable public URLs without
re-uploading objects:

```bash
__TIMDS_CLI__ assets backfill-metadata
```

On a fresh workstation, restore a published original with:

```bash
__TIMDS_CLI__ assets pull founder-interview
```

### Offshoots and hosted sessions

Leave `.timds/parent.json` in place and avoid running a local feed in a
hosted session. Ask a host administrator to sever a hosted offshoot.
The host removes the record on the next publication.
The local `sever` command refuses hosted sources and sessions.

Humans direct work and inspect status and history. The agent follows the
installed hosted skill to start or join a session, edit and check the work.
Before submitting with `--note INTENT`, check
[Rolling publish](#auto-publish-in-hosted-sessions). When `CHANGELOG.md`
exists, hosted `submit` requires an Unreleased note even for site-only work.
In a shared session the agent first reads `active-work`, claims paths,
and shares work in progress with `update`.
Claims are advisory. A named draft has members and no expiry; `start --draft
NAME` targets it. `status --json` and `history --json` expose structured session
results. Resolve exactly the returned conflict with
`update --resolve 'PATH#KEY=mine|theirs' --note INTENT`; never replace unrelated
changes. The human looks at the local preview (`dev`) at the `Preview:`
address `check` prints for each changed page; `submit` prints the same pages
on the frozen submission preview.
