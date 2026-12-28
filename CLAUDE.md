# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Read `AGENTS.md` first. It holds the ownership boundaries (what this package
manages in client repos, what never enters this package, what `upgrade` may
touch) and those rules are binding. This file covers commands and architecture
only.

A change that adds, changes or removes a feature updates its documentation,
help text and skills in the same pull request, as the documentation
requirement in `AGENTS.md` describes. Do not open or call such a PR finished
without it.

## Commands

Never run the full test suite (`npm test` or an equivalent command); it runs
in PR CI. Run targeted tests only when necessary to verify the change. Do not
write or extend unit tests: any new tests must be smoke tests that exercise
public commands or workflows.

```bash
npm run typecheck             # tsc --noEmit (tsconfig only includes video/remotion.tsx)
npm run pack:check            # npm pack --dry-run; verifies the `files` allowlist in package.json
node --test --test-name-pattern="TEST_NAME" src/core.test.mjs # an existing targeted test, only when necessary
node bin/timds.mjs <command> --root /path/to/client-design-system   # run the CLI from source
node bin/timds.mjs starter sync --root /path/to/client-design-system  # re-sync a starter-based system (every upgrade does it too)
```

CI (`.github/workflows/ci.yml`) runs `npm ci`, `npm test`,
`npm run check:read-tools`, `npm run pack:check`,
`node scripts/check-starter-history.mjs` and
`node scripts/check-posting-template.mjs` on Node 24 for every pull request,
master push and manual run. The `changes` job selects three more checks by
path. Manual runs select all three.

- `binaries` runs `binary.yml` on native macOS arm64 and Linux x64 runners.
- `upgrades` runs `npm run test:shared-upgrades` and
  `node scripts/check-brand-kit-rendering.mjs`.
- `emdash` runs `node scripts/check-emdash-article-publishing.mjs`.

A release rebuilds and verifies the executables in `release.yml`.
The upgrade proof never runs there. A newer push to a pull request cancels
its running checks. Agents leave the full suite to PR CI and run the package
check before committing.

The starter-history check fails when a starter plumbing file or managed
fragment changes after a release without its shipped hash in
`legacyStarterFileHashes` (`src/starter.mjs`; the check walks the releases
from the first that carries starter levels): after
changing one, run
`node scripts/check-starter-history.mjs --print` and add the entries it lists.

Releases: `npm run release` (or `-- 0.2.0`, `-- --dry-run`; `release.sh`
also takes `--yes`) bumps, tags `v<version>`, pushes, and creates a GitHub
Release. `.github/workflows/release.yml` also cuts a release itself on
`workflow_dispatch` from master (`npm run release -- --yes --test-release-commit`
in a disposable checkout). It validates the bumped commit before pushing.
The trusted publisher checks that exact SHA and runs the full tests itself
only for an independently created release. The `dry_run` input only probes
npm trusted publishing. On publication, the job also offers an optional
[verified npm tarball](docs/release-metadata.md#published-npm-tarball).
If it is unavailable, wait for npm and leave the release alone.
The workflow then checks the six Apple signing secrets, builds and
verifies both executables through `binary.yml` with signing and notarization
on macOS, and attaches them with `SHA256SUMS` to the release. Never
`npm publish` by hand.

Existing tests use `node:test` with `mkdtemp` fixtures and real `git` subprocesses;
they assert against the version read from `package.json`, never a hardcoded
one. `src/video.fixture.mjs` builds a complete video workspace fixture; reuse
it when smoke coverage needs a video workspace. Do not add unit tests.

## Architecture

The package is pure ESM (`.mjs`), no build step, with one TypeScript source
module (`video/remotion.tsx`, type-checked only, executed via `tsx`; its test
is `video/remotion.test.tsx`, and `templates/emdash/design-system.ts` is a
shipped template, not toolkit code). Hand-written `.d.mts` files ship type
declarations for the data-contract modules consumers import (brand, bundle,
changelog, derived, designs, formats, tokens, runtime, offshoot-contract,
brand-kit, release-metadata, and the video producer, transport, boards, footage and board
layouts). Code Canvas uses the typed `@dtconcepts/timds/auth`,
`@dtconcepts/timds/hosted` and `@dtconcepts/timds/viewer` entry points.
When changing one, verify its declaration through
`node --test src/code-canvas-types.smoke.test.mjs`.
`package.json` `exports` and `files` are curated allowlists; a new public module
must be added to both.

### CLI entry and workspace model

`bin/timds.mjs` calls `runCli` in `src/core.mjs`, which is a single flat
dispatcher over `command` + positional args. `helpText()` in the same file is
the public inventory (`timds --help`) and every usage line there has a
branch: `version`, `run`, `init`, the hosted session set (`start`, `pull`,
`update`, `status`, `history`, `diagnostics`, `sessions close`, `join`, `whoami`,
`systems`, `principals`, `claim`, `active-work`, `submissions`, `draft create|list|close`,
`rollback`, `publication show`),
`site show|retry`, `site content list|read|preview|draft|publish`,
`site secrets status|set|unset`, `site webhook status|set|unset`,
`site contact status|redrive` (`src/hosted-site.mjs` and `src/site-secrets.mjs`),
`agent list|fleet|inbox|create|delete|rename|status|snapshot|log|note|task|withdraw|standing|lift|answer|sent|charter|model|effort|species|pause|resume|redact|settings`
(`create --role client` stages a paused client manager, selected explicitly with `--agent`.
Supporting hosts also accept the permanent handle from `list --json`.
On supporting hosts the role automatically inherits `client-manager`
whenever the active tree includes it, even before pairing. The species
cannot be cleared or switched while the tree provides it.
Assign a website pair before inviting. Existing standalone connections
continue, but standalone invites are disabled.
Use `note|answer --as client` for client words, `note --as client --ask SEQ`
for a late reply and `sent SEQ` for a delivery receipt. Each requires
`--agent KEY` and leaves failure holds in place. On supporting hosts,
`status` identifies the agent that archived a teammate and quotes pause reasons.
`runHostedCommand("agent-append", …)` requires `agent.key` for both
`team_limit` and `team_management`.
`status --json` and `log --json` include [estimated model spend](docs/timds-cloud.md#estimated-model-spend)
for the parent and its temporary workers. See [daily model budget](docs/timds-cloud.md#daily-model-budget) and [weekly model budget](docs/timds-cloud.md#weekly-model-budget)
for the owner standing instruction, the optional 10 AM Eastern reset
and the team management requirement),
`agent webmaster`, `agent webmaster configure (--file PATH|--stdin)`
(system-level [website-only webmaster](docs/timds-cloud.md#website-only-webmaster)
status and JSON actions, including [upgrading a connected Messages manager](docs/timds-cloud.md#upgrade-a-connected-messages-manager)
and [connecting a lead](docs/timds-cloud.md#connect-a-lead).
Client requests require exact review. The editor can publish a lead's
request directly. The host handles email. For [mail recovery](docs/timds-cloud.md#check-status-stop-or-reconnect),
use `ownerCopyRevision` only to approve changed recipients for proven
`unsent` mail. Messages opt-out uses `agent pause --agent KEY --reason 'Client opted out'`.
Keep the key explicit. Per-agent status reports `webmaster`, `charter.webmaster`
and client question delivery on supporting hosts),
`agent decisions [--all | --system-id ID] [--to founder|client] [--status open|decided|withdrawn] [--id UUID] [--initiative-id UUID] [--limit N] [--cursor CURSOR]`
(one JSON page of [decisions](docs/timds-cloud.md#decisions), defaulting to the selected system),
`agent withdraw-decision ASK_SEQ [--yes] [--event-id UUID] [--later|--now]`
(withdraw a private ask by its own `seq`. Use `withdraw` for tasks and
`answer ASK_SEQ TEXT` without `--as` to answer or report a client choice),
`agent initiatives [--offset N]` (read the system's private
[initiative history](docs/timds-cloud.md#initiatives) as JSON, up to
20 ideas per page with IDs, creation times and any owner feedback.
Omit `--agent`. This read starts no work),
`agent team-limit N --agent KEY` (sets an ordinary agent's lifetime
recruitment limit from 0 to 24 without waking it. See
[teammate creation](docs/timds-cloud.md#delegating-teammate-creation)),
`agent tree`, `agent tree publish`, `agent tree activate VERSION [--expect ID|none]`
(the host-wide agent family tree takes neither `--agent` nor `--system-id`.
Use the active ID from the download with `--expect` to detect intervening
changes. `charter --inherited` prints the shared sections),
`agent tools`, `agent servers`, `agent gateway on|off`, `agent key set|remove`,
`agent company connect --url URL --agent KEY [--stdin]`,
`agent company disconnect --url URL --agent KEY` (explicit targets must be nonblank),
`agent tool list|call` (discover services in [Studio Connections](docs/timds-cloud.md#studio-connections)
and use **MCP server** under **Agent access** as `SERVER` in `agent tool list SERVER`.
On supporting hosts, owners can grant each service separately to each agent,
including client managers and website editors. Ad management requires an
explicit grant and can incur charges. For ordinary agents only, check
`tools --json` for `gatewayDefault` when changing species, which can
change Executor app access. Delegated to `runSystemAgentCli` in `src/hosted-agent.mjs`,
see [TimDS Cloud](docs/timds-cloud.md) for the user workflow),
`stream senders|add|remove|log` (the system event stream, delegated to
`runSystemStreamCli` in `src/hosted-stream.mjs`),
`upgrade`, `dependencies check`, `login` and `auth
login|status|logout`, `skills install`, `defaults`, `designs init`, `concepts
init|add|list|hide`, `starter
sync|status|migrate`, `shoot`, `feed`, `sever`, `installation adopt`, `doctor`, `brand`, `themes`,
`dev`, `check`, `extract`, `publish`, `artifact publish`, `preview`, `diff`, `assets` (alias
`media`) `list|add|backfill-metadata|publish|pull`, `video` (its own
`VIDEO_HELP` in `src/video.mjs`), `mcp [edit]` and `mcp read`, `submit`, and
`consumer …` (delegated to `runConsumerCli` in `src/consumer.mjs`). Keep the
help text and this list in step with the dispatcher. `--help` and `-h` run
without a workspace; `src/cli-help.test.mjs` smoke-tests representative help
paths through real CLI subprocesses from an empty directory. For automation, prefer the selected
release's help over a command mentioned only in a proposal.

Design System commands generally call `loadWorkspace`; help, version and
bootstrap commands run before that requirement. Hosted commands resolve
their session or system context through `runHostedCommand`; consumer commands
use the product manifest. `mcp read --published` needs no local workspace.
Read the dispatch branch before assuming a command is read-only: ordinary
workspace loading can regenerate compatibility views.
`loadWorkspace`:

1. Finds the repo root (`findRepositoryRoot`): the nearest ancestor holding
   `.timds/session.json` (a hosted session workspace), else the git
   toplevel, else the nearest directory holding `timds.json` or
   `design-system/timds.json`.
2. Picks the layout: `timds.json` at root is **standalone**; otherwise the
   design system lives in `design-system/` (**embedded**). `scopePath` drives
   git pathspecs for `diff`/`submit`.
3. Enforces the selected binary installation when applicable, validates
   `timds.json` (`validateManifest`, schema versions 1 and 2), regenerates
   grouped token/media compatibility views (except with `editing: true`),
   requires `tokens.json`, reads `media.json`, and validates the parent record.

Design-system build/dev/check are delegated to the commands declared in
`timds.json` `workspace.*`; the stock commands invoke the package viewer.
Custom build steps belong in `workspace.after.build`.
`checkWorkspace` (`check`) validates the offshoot records and starter level,
runs the workspace `build`, renders the designs (`buildWorkspaceDesigns`),
concepts (`buildConcepts`) and the changelog
(`buildWorkspaceChangelog`), runs the workspace `check` command, checks the
designs, copies the consumer bundle (`buildWorkspaceBundle`), extracts the
derived layer, then `validateArtifact` walks `dist/` (size/depth/symlink
limits, internal link resolution), then the video check when video is
enabled, then `--require-clean-dist` compares the rebuilt artifact with the
committed one. `check --json` reports structured findings with the source path
and line when available.

Human-readable progress goes through `output()` in core, which routes via
`setOutputStream` / `runWithOutputSink`. This matters because the stdio MCP
servers must keep stdout as a protocol stream.

### The derived layer (the consumer contract)

`designs.mjs` owns website designs: whole pages a designer authors under
`src/designs/<design>/pages/` in HTML with JavaScript on the system's stylesheets, one
file per route and state. It reads the catalog, renders the pages (layout
shell, route rewriting under `/designs/<id>/`, a directory page) into `dist/`,
enforces portability in `check` (no inline styles, undeclared
classes, or relative references), and serializes `designs.json`. A design's
`journeys` (the pages a visitor moves through in order, declared in
`design.json`) are validated, built as storyboards under the reserved
`/designs/<design>/journeys/<id>/` route, listed on `/designs/`, carried in
`designs.json`, and warned about (`journeyWarnings`) when a multi-page
design declares none. `check`
always builds designs itself after the workspace build; the starter build
calls the same function so `dev` shows them. `timds designs init` is the
way to add them back to a system that removed them; it writes the sample and
never touches a script, since the stock build stub builds the designs.

`concepts.mjs` owns the brand proposal contract and its rendered section. Both
starters seed `src/concepts/sample/` once. Keep its files out of starter sync,
structure offshoots, parent feed and consumer bundles. Take colors, fonts and media from the system. Read a concept to learn the direction and its reasons, or because the task is about that concept.
`timds concepts init` seeds a proposal, `concepts add PATH` imports one, `concepts list` shows its id, title, status, piece count and bytes, and `concepts hide ID` archives it.
See [Brand concepts](docs/concepts.md) for import, validation and read tools.

`changelog.mjs` owns the release history: it reads the client's
`CHANGELOG.md`, renders `dist/changelog/` (linked from the viewer's version
chip, outside the views) the way designs are rendered, writes
`changelog.json` into the derived layer, and holds the dated version rules
(`YYYY.MM.DD-N`: the UTC day and the release number that day; legacy
`MAJOR.MINOR.PATCH` orders below). The starter's `prepare-merge-release.mjs`
keeps its own copy of those rules so a client releases without importing the
toolkit; keep the two in step. `submit` refuses a change without an
Unreleased note.

`extract.mjs` harvests the built HTML in `dist/` (using the tolerant parser in
`html.mjs`, which exists so the package needs no HTML dependency) and writes
`index.json`, `tokens.json` (`tokens.mjs`, CSS custom properties resolved by
scope plus brand roles; it also parses `@font-face` and the external
stylesheets pages link), `brand.json` (`brand.mjs`, from `data-timds-role`
annotations, each font role with the files or font service that provide its
family), `formats.json` (`formats.mjs`, from the optional `src/formats.json`
catalog; the optional blog posting template `src/posting/blog.json` is
validated by `posting.mjs` in the same pass and published in the bundle, not
as a derived document), `llms.txt` (opens with the brand essentials: colors, fonts, logos,
formats), `llms-full.txt`, per-page `index.md`, `designs.json` (the
designs output directory is skipped by the page walk), `changelog.json`,
and, only when the entry page is at the artifact root, `robots.txt` at the
site root naming `llms.txt` (kept when the build wrote its own).
`agent-pointers.mjs` holds that robots text and the head/body pointers to
`llms.txt` the changelog page and designs directory carry; the starter viewer
writes its own copy on every page it renders, with the page's Markdown
mirror. `bundle.mjs` builds
the consumer bundle: the files `timds.json` `bundle.include` globs name,
copied into `<entry>/bundle/` under their source paths with a `bundle.json`
of digests, published under the current prefix and, when `timds.json`
declares a version, an immutable `v/<version>/` prefix a website pins. The
version is optional: an unversioned system's documents and stamp omit it, it
publishes no `v/` copy, and a consumer pin is an opaque host label that sync
fetches without requiring the bundle manifest to repeat it. On the product side,
`consumer-sync.mjs` is `timds consumer sync|update`: a published pin
(`designSystem.version` in `timds.consumer.json`) fetches that version's
bundle into the gitignored `design-system/` directory from `postinstall`,
verifying digests and leaving a symlink alone. An unversioned `current` pin
checks the published index before reading the mutable bundle, so a retained
CDN object cannot revive a bundle a later publication removed. `consumer update --draft
NAME` (`updateConsumerDraft`) replaces only that ignored bundle with a hosted
draft's, never the tracked pin; `consumer-migrate.mjs` is
`timds consumer migrate`, which removes the submodule and pins the version
the checkout declared. It checks both working trees, preflights init's
installation plan and the full bundle, then keeps the checkout, module store,
Git state, and touched files for rollback until the writes succeed. Migration
uses the supplied manifest with the shared installation planner in
`consumer-init.mjs`, so `--force` replaces managed files without regenerating
app settings. `consumer-install.mjs` preflights missing or older toolkit locks
to the running release without lifecycle scripts, restores the bounded root
requirement, and includes the lock in the installation's writes and rollback.
Published-mode init runs `npm ci` so the postinstall uses that resolution;
`--skip-install` refuses older locks before writing. `consumer.mjs` reports a
lock that predates published-pin support and resolves the pin for `check`:
the published record, the submodule gitlink, or, in the workspace form
(`designSystem: { workspace: true, systemId }`, a site in `site/` of its own
Design System), no pin at all: `workspace-site.mjs` holds the locator and
constants (the system is the nearest folder above the site holding
`timds.json`; `findConsumerManifestRoot` looks only up, so the workspace root
stays a plain Design System), `sync` there does nothing, `update`, `migrate`,
`register`, `updates`, `init`, `upgrade` and binary adoption refuse, and with
`--base` a change outside the site has status `system`.
`consumer-workspace-check.mjs` is that form's two-way check, which `check`
runs (`--no-fix`, `workspaceCheck` in `--json`): a color or `font-family`
literal equal to exactly one document-scope token is rewritten to it, and a
literal with no token, an ambiguous one, a token override or an undeclared
class is a finding to resolve by adding to the system; it never writes the
system. `derived.mjs` is the
read side: `readDerivedLayer` (local) and `fetchDerivedLayer` (published URL)
return the same shape. `artifact.mjs` publishes that layer to the portal CDN
via `extract --publish`. Everything downstream (MCP read server, video brand
resolution, render hosts) reads this layer, never authored source.

### MCP surfaces

`mcp.mjs` (edit tools, `timds mcp`) and `mcp-read.mjs` (consumer read tools,
`timds mcp read`) expose `registerDesignSystemTools(server, { resolveWorkspace,
hooks })` and `registerDesignSystemReadTools(server, { resolveSystem,
listSystems, hooks })` so a remote host can mount the same tools with its own
transport and identity; `mcp.mjs` also exports `registerHostedSessionTools(server,
{ root })`, the `timds_*` session tools (start, join, pull, update, submit,
claim, active-work, submissions, drafts, status, history, publish) over the hosted CLI.
The stdio runner is a thin wrapper around those. Tool definitions, the
authored-surface write guard, and the check belong here; transport and draft
lifecycle belong to the host. The read definitions themselves are in
`read-tools.mjs` (`designSystemReadTools({ z, resolveSystem, listSystems,
hooks })`, exported as `@dtconcepts/timds/read-tools`) with the pure document
helpers in `read-documents.mjs`; neither imports a Node builtin or the MCP
SDK, and the caller passes its own Zod, so a Worker host can bundle them.
`npm run check:read-tools` (in CI) fails when the graph reaches a builtin or
the SDK. `mcp-read.mjs` is the Node adapter over
them, and `extract.mjs`, `derived.mjs`, `designs.mjs` and `tokens.mjs`
re-export the helpers that moved.

### Video

- `src/video.mjs` is the orchestrator: contract/asset normalization, `video
  init`, `components init` (one-time snapshot of `video/remotion.tsx`) and
  `components migrate` (`src/video-migration.mjs`), `doctor`, `check`,
  prepare/stage, voiceover (`video/generate_voiceover.py`), `studio`,
  `render`, `publishing` export, and `video lab`; `VIDEO_HELP` there is the
  `timds video --help` inventory.
- `src/video-producer.mjs`: `createVideoProducer()` returns
  `{ PRODUCER_CONTRACT_VERSION, compileProduction, finalizeProduction }`,
  which turn a model-authored request into a production;
  `createVideoAuthoringContract()` builds the prompt + JSON Schema a Video
  Lab hands the model. The compiler rejects over-limit copy rather than
  truncating.
- `video/footage.mjs` holds the production rules (footage families, natural-
  speed chains, headline completeness) shared by the Remotion components, the
  producer, and `video check`. Client snapshots import it, so changes here
  reach client frames without a snapshot reset.
- `src/video-boards.mjs` validates a client's `video/boards.json` board
  catalog (kind schemas, budgets, cadence, motifs, cues) and feeds the
  authoring contract, compile/finalize, `video check`, the machine index, and
  MCP `describe_system`. `video/boards.mjs` holds the shared board rules
  (cue-word normalization, reveal frames, chapter derivation) that the
  default components, the producer, and `video check` import.
- `video/remotion.tsx` is the default component set and the
  `VideoProjectComponentOverrides` contract; `resolveVideoProjectComponents`
  merges a client's partial override onto the defaults.
- `src/video-lab-server.mjs` + `video/lab-ui.html` are the local web Video Lab
  (`video lab --serve`), which drafts with the Anthropic SDK against the
  client's authoring contract and renders headlessly.
- `src/defaults.mjs` implements `timds defaults --apply`: merge against the
  `.timds/defaults.json` baseline with sticky overrides. See `AGENTS.md` for
  the test matrix this migration must keep.
- `src/starter.mjs` implements `timds starter sync`, the recurring starter
  migration `upgrade` runs on every starter-based system at or above the
  starter floor (one below it, from before starter levels, is refused with
  `below_floor` and requires regeneration): stock plumbing restored on every
  sync in `toolkit` mode, or refreshed by recorded/known stock hash in
  `recorded` mode, and `src/site.json` and `src/formats.json` merged against the
  baseline in `.timds/starter.json` (the catalogs are serialized in the
  starter's one-entry-per-line style so diffs stay reviewable), managed
  overview fragments written for added or planned pages, a missing stylesheet
  link inserted into the layout, then the numbered starter steps above the
  recorded `level` (`starterSteps`, data from a closed vocabulary, applied by
  the one interpreter in `src/starter-steps.mjs` and published as
  `describeToolkitRelease().starterSteps`), then `check` with full rollback on
  failure. `timds starter migrate --accept|--decline ID` decides a visible
  step; `timds starter status` reports level, floor, `belowFloor`, pending,
  declined and conflicts. `withStarterDefinition` puts test-only steps in
  effect for one async call; no CLI flag or environment variable reaches it.
  The existing `home` selection, including absence, stays authored routing;
  sync and parent feeds never move the front page.
  `init` records a fresh scaffold at the current level. The `starter` field
  selects the stock catalogs and managed fragments; absent means the ordinary
  `starter`. The brand kit has no managed fragments: its pages are seed-only.
  `legacyStarterFileHashes` in `src/starter.mjs` lists every stock
  version a release at or above the floor shipped of each plumbing file and
  managed fragment, so a system at an older release's bytes is still
  refreshed; `scripts/check-starter-history.mjs`
  (run in CI) fails when a shipped version is missing from it. See `AGENTS.md` for the boundary.

### Templates and managed files

`src/offshoot-contract.mjs` validates `.timds/parent.json` and the designer's
exact-file `.timds/stock.json` declarations. `src/offshoots.mjs` implements
local `shoot` from immutable hosted or Git source (never carrying a
workspace site) and confirmed `sever`;
`src/feed.mjs` reuses the starter's catalog merges with parent stock,
dirty-file guards and rollback; it carries no code and never writes plumbing.
While a parent record exists, ordinary starter sync updates plumbing only and
preserves its structural baselines, while maintaining the narrow layout
stylesheet-link boundary.
Public lineage appears in derived readers and publication stamps;
session edits cannot change the parent record. See `docs/offshoots.md`.

`templates/` is copied verbatim (with `__PLACEHOLDER__` substitution) by `init`
and `video init`. `templates/emdash/` holds the EmDash scaffold's files: the
fresh scaffold's theme, docs and deploy workflow, and the shared template set
the workspace mode installs and the withdrawn `--existing` mode installed
(the CLI refuses `--existing` with `EXISTING_WITHDRAWN` and writes nothing;
`scaffoldExistingEmdashSite` stays with its tests until removed) (`site/` for both platforms,
`site-cloudflare/` and `site-node/`, the printed `manual/` snippets, and
`site.json` with the dependencies, package keys, preview routes and design
pairs, `.gitignore` lines and manual changes; its `version` is the template
version a site records, equal to `package.json` `emdashTemplate.version`).
`templates/emdash/site-workspace/` and `AGENTS-workspace-site.md` are the
workspace mode's overlay and the system `AGENTS.md` section; the site's
`src/integrations/design-system.mjs` mirrors the starter build's token rule
(`--group-name`, `{group.name}` references to `var()`) and the designs
catalog's default-state rule, held equal by
`src/emdash-workspace-integration.test.mjs`, and renders a posting form
disabled until the site has a handler under `src/forms/`. `templates/starter/` is the standalone repo scaffold including
its release scripts; `templates/*.yml` are the stock workflows.
`templates/brand-kit/` overlays only the second starter's catalogs, token and
copy samples, stock declaration, styles, layout, pages and its own optional
website sample. Neither starter seeds a system with production HTML.
`init --starter brand-kit` records that kind; it never copies the
ordinary starter's authored page tree or sample design into the overlay.
`src/brand-kit.mjs` is the public pure-data slot contract, exported as
`@dtconcepts/timds/brand-kit` with `.d.mts` declarations; the package viewer
imports it, so slot rules, samples, page ids and stock paths have one source.
The starter is client-owned once copied, except the plumbing, catalogs,
ordinary starter's managed fragments and narrow layout/step boundaries
`starter sync` keeps current (see above). The renderer is not copied:
`scripts/build.mjs`, `check.mjs` and `dev.mjs` are stubs that call
`@dtconcepts/timds/viewer` (`src/viewer.mjs`) with the system's root, falling
back to the running CLI's renderer (`TIMDS_VIEWER_MODULE`, set for workspace
commands) before the first install, and the build then runs
`timds.json` `workspace.after.build` commands. Its `dev` builds once and
serves `dist/`; when `site/timds.consumer.json` declares the workspace form it
also starts the site's `preview.serve` with `TIMDS_SITE_BASE=/site` and
`TIMDS_SITE_PORT` and proxies `/site/**`, EmDash's and Vite's reserved root
routes, `/src/**` and every websocket to it (`src/site-proxy.mjs`, whose
module comment is the routing table), serving the system alone when the site
is not installed or fails. `src/viewer.mjs` renders
`src/site.json` (views and pages, authored or `planned`), `src/layout.html`,
and the fragments under `src/pages/` into `dist/`, filling `{{tokens:GROUP}}`
tables from `tokens.json` and `{{formats:GROUP}}` tables and `{{canvas:ID}}`
preview variables from `src/formats.json` (the catalog of print sheets and
screen canvases, each tied to its page; `src/styles/canvas.css` is the
script-free preview engine). `{{posting:preview}}` and `{{posting:blocks}}`
draw the blog posting template (`src/posting/blog.json`, see
`docs/posting-template.md`) as a sample article body and a spec table. `{{copy:KEY}}` renders escaped strings from
`src/copy.json`, with optional numeric bank indexes; `{{media:KEY}}` emits a
bounded local catalog asset path; `{{slots:GROUP_OR_KEY}}` renders the exported
slot guidance and labels. Missing values use the contract's samples and are
reported. The viewer lists designs in the app bar even when the directory is
empty. The ordinary starter opens on the Use view: its own page is the portal
landing (`"layout": "landing"`, rendered without the side navigation: a hero,
rails of asset cards from the catalog that deep-link the composer with
`?format=ID`, the kit, three steps, every other way in), and `use/compose` is
the composer, whose presets are every catalog format through
`{{presets:GROUP}}`; shared `src/scripts/compose.js` powers it against the
host's relative compose route. `{{count:formats|views|pages|designs}}` states
a count, `{{page:ID}}` is a page's address (refusing a planned page),
`{{nearest:ID}}` is the same with a fallback to its view's first authored
page (then the overview) while it is planned, so a managed fragment can link
client pages before they exist, and `{{sitemap}}` is the table of every
page. Fresh kits select `home: "use"`, with Landing at `/`, the overview at
`/overview/`, the promoted Compose at `/use/compose/`, and Install at
`/use/install/`. Its
landing uses its own copy slots and format catalog, and its composer offers
every catalog group, including print event formats. Kit foundations and
channel overviews lead with previews and fold slot evidence and technical
tables into Spec drawers. Starter sync advances unchanged page `layout` and
`promote` fields against the recorded baseline and preserves authored choices.
The starter's views (Brand, Web DS,
Digital DS, Social DS, Print DS, and Use, the toolkit's own guidance on
consuming a system) are the canonical structure; client systems are a source
of ideas, not a mirror. Planned pages are never built, so a fresh scaffold
keeps its two expected brand warnings. A versioned system with concepts and
no approved direction also reports a warning. The kit authors its Voice page,
reports the assumed sample voice, and reports no logo until its media is filled.
Its template formats render in Minimal, Accent, Bold and Photo treatments.
The ordinary starter's sample design (`website`: home, the default About,
Contact, Privacy, Terms and 404 pages, and the article list, article and topic
designs, 9 pages, 11 states, 2 journeys) uses the site layout
block in `src/styles/system.css` (between its marker comments, the article's
`prose` wrapper included), which
`designs init` appends to a migrating system that kept the starter tokens.
`/articles/example-article` and `/topics/example-topic` are fixed sample
routes, since designs have no dynamic routes; a site that seeds an entry at
each slug can explicitly pair that route with a reference in a preview.
The workspace site scaffold takes only the public HTML and layout from
the packaged sample. It needs no Design System page pairs.
`templates/design-system-AGENTS.md`, `design-system-CLAUDE.md`, and
`design-system-README.md` are the scaffolded agent and human entry points;
they are written once and then client-owned, so keep them accurate for a fresh
scaffold. `skills/` holds the managed agent skills installed under
`.agents/skills/`: for Design System repos the editing and video
procedures plus the four designer skills (`design-start`, `design-media`,
`design-ship`, `design-handoff`; names in `designSystemSkillNames`, declared in
`src/skill-names.mjs` and re-exported from `src/core.mjs`), and for consumer
repos `timds-consume-design-system` and `timds-update-design-system` (names
in `CONSUMER_SKILL_NAMES`, declared in `src/consumer.mjs` beside the
always-allowed paths derived from them and re-exported from
`src/consumer-init.mjs`, rendered per manifest). `src/agent-skills.mjs`
links `.claude/skills` to `.agents/skills` in both repository kinds.
`src/skills-install.mjs` is `timds skills install`, for the folder a
designer's agent works from (never a Design System, consumer, or session
workspace): `installableSkillNames` (the editing procedure, the designer
skills, `operate-timds-agents`, the owner's skill for a hosted system's
agents, and `timds-publish-unattended`, the procedure for publishing with
nobody at the terminal; neither is in a Design System set) plus `skills/timds-hosted-design-system`
rendered per system (`hostedSkillPlaceholders` must match the host's fill),
into `.agents/`, `.claude/` and `.cursor/skills/`, tracked by digest in
`.timds/skills.json`. Successful hosted session, submission, publication,
site, agent and stream commands refresh the nearest stale installation
with `refreshStaleSkills`. Help, dry runs and failures skip it.
`TIMDS_SKILLS_REFRESH=off` selects suggestion-only behavior. The global
installation keeps its skills under home and its record in the configured
XDG directory. See `docs/timds-cloud.md` for the refresh boundaries.
`upgrade` compares managed files by hash against
`.timds/installation.json` and refuses locally modified files without
`--force`; `legacyStandaloneAutomationHashes` in core lists every stock
version of the release automation files a release shipped, consulted by the
`--auto-release` migration and by every later upgrade of adopted automation
(including the dated-version migration of `release.sh` and
`check-versions.mjs`). When a template or skill
changes need new coverage, add a smoke test of the affected CLI workflow;
leave the full suite to PR CI and do not write unit tests.

### Hosted sessions, publication, upgrade and consumer review

- `src/hosted.mjs` implements session API version 1 (`createHostProvider`,
  `materializeHostedSnapshot`): `start`, `join`, `pull`, `update`, `submit`,
  `claim`, `active-work`, drafts, `rollback`, and the human verbs; the CLI
  branches and `registerHostedSessionTools` share it. `active-work --brief`
  and MCP `brief: true` omit diffs and events. `start --on` warns about
  overlapping claims. Updates and submissions apply the merged snapshot
  against the files sent and report `localConflicts` separately from host
  rejection. See [parallel editing](docs/timds-cloud.md#parallel-editing).
  `src/auth.mjs` is the
  external credential store (device flow, saved portal selection, the
  locked refresh) and `src/oauth.mjs` the PKCE authorization-code flow it
  uses against a host that advertises OAuth.
- `src/preview-links.mjs` says where a workspace's work is looked at: the
  routes of the pages it changed (a session's sent and unsent paths, the
  `touched` list `hosted.mjs` keeps in `.timds/session.json`, or a Git
  checkout's working tree and branch), the local preview a dev server
  recorded (`recordLocalPreview`, found only while its process is alive and
  answers with its token), and the session's hosted copy. `check`, the stock
  dev server, `preview`, the hosted commands and `submit` print its lines:
  local first, deep links to the changed pages, never only the front page.
- Hosted `start`, `join` and `submit --dry-run` explain when submitting
  to main starts a release. `timds submissions` lists current candidates,
  reports the effective Rolling publish default and suggests the matching
  next step. Its JSON includes the host default and system override when
  available. Hosted `submit [--auto-publish | --no-auto-publish]` and
  `timds_submit` take an optional `autoPublish` choice. With either boolean,
  the provider uses `submit-with-options` and never falls back to `submit`.
  Omit the choice to inherit. An eligible automatic release includes the
  whole session and needs system write access. A hosted `submit` with
  `submission.publicationId` prints the ID and a host-specific
  `publication show` command. It makes no extra request to check or publish.
- `timds publish` selects hosted publication in `src/hosted.mjs` with
  `--submission` or a hosted workspace. `--no-wait` returns on acceptance.
  `timds publication show ID` reports publication status and `timds site show`
  reports site deployment separately. The standalone Git path in `src/publish.mjs`
  builds, pushes `artifact.publishRef` and requests portal promotion.
  `src/publication-snapshot.mjs` stamps a
  workspace-free publication, `src/artifact-files.mjs` holds the artifact
  limits and file walk, and `src/git-blobs.mjs` reads committed trees.
- `src/upgrade.mjs` is `upgrade --version` and `dependencies check` (one
  exact tested resolution); `src/clean-tree.mjs` is the dirty-file guard the
  starter sync, feed and selection share.
- `src/contract-groups.mjs` splits `tokens.json`/`media.json` into authored
  `tokens/` and `media/` key maps and regenerates the views; `src/merge.mjs`
  is the three-way file-tree merge (`mergeFileTrees`) hosts used; its
  `./merge` export is deprecated (hosts vendor it) and will be removed. See
  "Public toolkit boundary" in `AGENTS.md`.
- `src/consumer.mjs` is `runConsumerCli` and `consumer check`;
  `consumer-register.mjs` (`register`, `updates`), `consumer-notes.mjs`
  (`notes`), `consumer-preview.mjs` with `consumer-browser.mjs` and
  `consumer-png.mjs` (`preview`), `consumer-scaffold.mjs` (`scaffold
  emdash`; `--existing` is withdrawn and refused; its function installs the shared EmDash template set,
  `templates/emdash/site/`, `site-<platform>/` and `site.json`, into an Astro
  consumer and records `.timds/emdash.json`, which `upgrade` never touches),
  `consumer-scaffold-workspace.mjs` (`scaffold emdash --workspace`: the
  shared set with `templates/emdash/site-workspace/` laid over it (renames in
  `site.json` `workspace`), a generated `package.json`, the workspace-form
  manifest and a record with a hash per template file, `workspaceFiles` and
  `workspaceSections`; the consumer skills go in the repository root's
  `.agents/skills/` and a `<!-- timds:emdash-site -->` section from
  `templates/emdash/AGENTS-workspace-site.md` in the system's `AGENTS.md`;
  refusals before the first write, one rollback, then `npm ci`),
  `consumer-migrate-site.mjs` and `consumer-migrate-guidance.mjs`
  (`consumer migrate-site [--root PATH] [--site-url HTTPS_ORIGIN] [--apply]`
  plans a move of the active legacy website into `site/src/website/`,
  writes only with `--apply` and refreshes unchanged recorded instructions),
  `consumer-workspace-check.mjs` (the two-way check), `workspace-site.mjs`
  (the locator the system's commands import to skip `site/`), `site-proxy.mjs`
  (the dev proxy), and `consumer-draft-preview.mjs` with `draft-source.mjs` (the
  browser module and local draft source of `init --draft-preview`).
- Video runtime: `src/video-transport.mjs` (Zod 3 wire schemas),
  `video-runtime.mjs` and `video-component-loader.mjs` (loading a client's
  components), `video-migration.mjs` (`components migrate`),
  `video-crops.mjs` (vertical crop metadata), `video/board-layouts.mjs`
  (shared geometry), `video/text.mjs` and `video/runtime-compat.mjs`.
- `src/executable.mjs`, `executable-register.mjs` and `executable-loader.mjs`
  are the SEA re-entry and module-resolution hooks (see "Standalone
  executable distribution").

## Conventions worth knowing

- Module-top comments in `src/*.mjs` explain each module's purpose and
  boundary; read them before editing and keep them accurate.
- Client-facing errors are thrown as plain `Error`s with actionable messages;
  `bin/timds.mjs` prints them as `TimDS: <message>` and exits 1.
- Zod is imported as `zod/v4`, except in `src/video-transport.mjs` (and its
  `.d.mts`), which deliberately uses `zod/v3` so the wire schemas work for
  Zod 3 render hosts.
- Local `.env` files hold portal and R2 credentials and are ignored; tests must
  not depend on them.

### Standalone executable distribution

`npm run binary:build` packages the same npm allowlist and exact production
lockfile with Node 24.22.0 as a native `timds-cli` SEA. `src/executable.mjs`
distinguishes CLI re-entry from JavaScript execution and owns resource/runtime
paths. The SEA materializes a validated external per-user cache; it never copies
engine code into a client repository. `src/binary-installation.mjs` owns exact
binary selections (`schemaVersion: 2`, `mode: "binary"`). Explicit
`installation adopt --binary --apply` migrates stock workspace commands and
managed skills/automation, retaining npm pins and authored docs; ordinary
`upgrade --version EXACT_VERSION` selects the already installed executable.
Npm installations retain the bounded requirement and resolved lockfile.

Run `npm run binary:smoke` and `npm run binary:smoke:video` after a binary build.
Native macOS arm64 and Linux x64 CI runs the complete suite and these clean-PATH
checks before either release path distributes executables. Clients download
executables from the public R2 host (`BINARY_DOWNLOAD_BASE`, uploaded by
`scripts/binary-host.mjs` after npm publishes). See `docs/binary-hosting.md`.
See `docs/binary-installation.md`
and `docs/binary-packaging.md` for installation, migration, cache integrity,
platform floors, external prerequisites and actual signing status.
