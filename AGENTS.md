# Working on TimDS Toolkit

This guide is for coding agents working on the public `@dtconcepts/timds`
package. Start with the [README](README.md) and relevant module comments.
Keep edits scoped, preserve unrelated work and never force-push shared branches.

## Apply the Bitter Lesson

**Better models should improve the system without changes to toolkit code.**

- Write as little code as possible. Reuse existing tools and prefer native
  Cloudflare primitives wherever possible. Keep local and Git workflows portable.
- Keep permissions, file ownership, validation and recovery deterministic
  in code.
- Apply Alchemical and Hermetic thinking.

## Public toolkit boundary

- This repository owns the CLI, public contracts, templates, skills,
  artifact publisher and video runtime. Never read or copy `.env`.
  Keep client names, domains, content, credentials and private URLs out of
  source, fixtures, commits and PRs. Use synthetic examples and reserved domains.
- Keep authoring, Git, consumers, offshoots and video usable without a host.
  Isolate [TimDS Cloud](docs/timds-cloud.md) behind its public API. Server
  code, storage, Studio and operational runbooks belong in the host repo.
  The deprecated `./merge` export gets no new callers or features.
- The [AGENTS.md](templates/design-system-AGENTS.md) and
  [CLAUDE.md](templates/design-system-CLAUDE.md) templates ship to client
  Design Systems. Keep `init` from overwriting either file.

## Code and contracts

Use ESM (`.mjs`), match local style and keep module comments accurate.
Throw plain `Error`s with actionable messages for CLI failures. Keep
`exports` and `files` in [package.json](package.json) and adjacent `.d.mts`
declarations aligned with the shipped API.

| Area | Start here |
| --- | --- |
| CLI | `bin/timds.mjs` calls `runCli` in `src/core.mjs`. Keep `helpText()` and command-specific help aligned with dispatch. Help must work outside a workspace. |
| Workspace | `loadWorkspace` handles hosted sessions, standalone roots and embedded `design-system/` folders. It can regenerate compatibility views. Keep Git operations within the selected scope. |
| Rendering | `src/viewer.mjs` owns the renderer. Starter scripts call it. Keep [Canvas source maps](docs/canvas-editing.md), design states and token compilation consistent across renderers. |
| Consumers | Read the [derived layer](README.md#the-derived-layer-is-the-contract-consumers-read) through `src/derived.mjs`. Keep local and published reads equivalent. |
| MCP | `src/mcp.mjs` guards authored writes. Keep stdout for protocol messages. `src/read-tools.mjs` and its imports must stay free of Node builtins and the MCP SDK. |
| Hosted client | CLI and MCP share API v1 in `src/hosted.mjs`. Preserve session, credential and retry boundaries. Never silently drop an explicit [publication choice](docs/timds-cloud.md#auto-publish-on-submit). |
| Video | Keep rendering, media staging, registration and production rules in the [toolkit](docs/video.md). Keep the Zod v3 transport compatible while other schemas use v4. |

## What upgrades may change

Start with the [write boundary](docs/upgrade.md#write-boundary). Protect
authored files, dirty work and customizations. Roll back failed migrations.
Extending the boundary requires an explicit contract change and migration plan.

- **Installations.** npm clients keep the bounded `0.1.x` requirement and
  exact lockfile. [Binary clients](docs/binary-installation.md) select an
  exact verified executable. Keep adoption explicit. Never vendor the runtime.
- **Managed files.** Keep [release metadata](docs/release-metadata.md#ownership-and-rendering)
  deterministic and aligned with `init`, `upgrade` and starter sync. Seed-only
  resources confer no overwrite rights. Respect recorded hashes. Keep
  release automation and dependency PR adoption opt-in for existing repos.
- **Skills.** [`src/skill-names.mjs`](src/skill-names.mjs) separates `designSystemSkillNames`
  from `installableSkillNames`. Video belongs to Design Systems. Owner and
  hosted procedures belong to external skill installs. Preserve existing
  `.claude/skills` paths. Consumer skills are rendered from the manifest.
- **Starter.** Keep the default structure in `templates/starter/`. Follow
  [starter levels](docs/upgrade.md#starter-levels). Refuse migrations below
  the floor. Use numbered steps and require acceptance for visible changes.
  Restore `toolkit` plumbing to stock on sync. Automatically replace
  `recorded` plumbing only on a known hash match. Merge catalogs against
  recorded baselines. Preserve customized fragments and authored `home`,
  including its absence. `upgrade --force` never forces starter files.
  Raise `hostContract` in `package.json` for new starter operations or requirements.
- **Design data.** After the [group migration](README.md#token-and-media-groups),
  token and media maps are authored and root aggregates are generated.
  Keep [brand kit](docs/brand-kit.md) slots, templates and declarations in
  sync. Its pages and starter [concepts](docs/concepts.md) are seed-only.
- **Offshoots.** [Feed](docs/offshoots.md) updates structure and unchanged
  declared stock. Preserve local edits and deletions. Keep plumbing out of
  feed, parent records out of session edits and private baselines out of
  published lineage.
- **Products.** [Consumer upgrades](README.md#consumer-repositories) preserve
  product source, manifest, Design System pin and unrelated configuration.
  Use `consumer check --no-fix` for inspection. Pin adoption may change only
  the selected release. Draft previews never move the published pin.
- **Workspace sites and apps.** Keep `site/` and `app/` independent and out
  of root upgrades, system bundles and offshoots. Preserve their extra
  root guidance. [Site pages](docs/emdash.md#where-to-edit-a-page) live in
  `site/src/website/` on new sites. [Legacy migration](docs/emdash.md#moving-existing-site-pages)
  requires explicit opt-in. Match `emdashTemplate.version` to `templates/emdash/site.json`,
  record every change in template history and keep discovery contracts aligned.
  Match `appTemplate.version` and `appWorkspaceContract` to the [app template](templates/app/README.md).
- **Video.** Clients own brand, copy, rights, assets, production records,
  output policy, visual overrides and snapshots. Upgrades never reset them. Only
  `defaults --apply` advances shared publishing defaults. Preserve recorded
  overrides. Cover adoption, later updates, override preservation and
  idempotence in smoke tests.

## Commands and checks

Use `npm ci` and run `node bin/timds.mjs --help` from the repository root.
[CI](.github/workflows/ci.yml) uses Node 24. **Agents never run the full
suite**, including `npm test` or local release scripts, even in dry-run mode.
Use a focused `node --test` file or named case when needed. Add only smoke
tests through public commands or workflows. Never add or extend unit tests.
Use disposable fixtures, real Git and the package version from the manifest.

| Change | Focused check |
| --- | --- |
| CLI help | `node --test src/cli-help.test.mjs` |
| Worker read tools | `npm run check:read-tools` |
| Public APIs | `node --test src/code-canvas-types.smoke.test.mjs` for Canvas or `node --test src/release-metadata.test.mjs` for metadata |
| Shipped starter plumbing or managed fragments | Run `node scripts/check-starter-history.mjs --print` with release tags, add missing `legacyStarterFileHashes` in `src/starter.mjs`, then rerun without `--print` |
| Workspace templates | `node --test src/emdash-template-metadata.test.mjs` or `node --test src/workspace-app.test.mjs` |
| Remotion components | `npm run typecheck` covers `video/remotion.tsx` |
| Executables | Follow [binary packaging](docs/binary-packaging.md) for the pinned Node version, build and native smoke checks |

**Before every commit, run `npm run pack:check`** and inspect the package contents.

## Release order

Publish only on explicit request. Use the [trusted release workflow](README.md#toolkit-development-and-release)
from clean, synced `master`. Tag the package version as `v<version>` and keep
`publishConfig.access` public. Never publish to npm by hand or republish
to recover a missing [tarball](docs/release-metadata.md#published-npm-tarball).
Binary distribution follows npm publication.

**Release the toolkit only when the shipped toolkit changes.** This
includes CLI behavior or help, public types, bundled skills and templates.
Check `npm run pack:check` to see which files ship. A paired PR alone
does not require a release. For host-only changes or edits to docs outside
the package, keep the existing host pin. Never publish a version-only
release for a host deploy.

When deploying a host with toolkit changes, release the toolkit first.
Confirm npm accepted it, then pin that exact version in the host manifest
and lockfile. Deploy the reviewed host commit containing that pin from a
clean checkout.

## Documentation requirement

**Always update the affected documentation with the change.** This applies
to fixes, maintenance and work without a PR. For internal changes, document
the invariant or operating procedure in the relevant guide. Documentation-only
changes count on their own. Keep CLI help, [README](README.md),
affected guides, skills and templates consistent. Update declarations for
public contracts and add user-visible changes under Unreleased in
[CHANGELOG.md](CHANGELOG.md). Link the paired host PR for hosted changes.
For scaffold changes, check the [upgrade rules](docs/upgrade.md). Update
this guide when checks, ownership or repository layout change. Include
the updates in the same PR and never mark it ready with stale docs.

**Before finishing any change**, compare the final diff with all affected
guides, examples and agent instructions. For hosted behavior, check the
paired host documentation and API contract too. Fix gaps in the same
change. In the handoff and any [PR](.github/PULL_REQUEST_TEMPLATE.md),
list the updated docs, checks and anything left unverified.
