---
name: design-ship
description: Finish a TimDS design change for review or release. Validate the build, review the pages at desktop and phone widths, write the release note and choose a Git or TimDS Cloud handoff. Check Rolling publish before hosted submission. Use when the designer says done, ready, submit, ship or send for review.
---

# Ship a design change

The designer says "done". You make it reviewable with a clean check, a look
at the result, a changelog note in their words, and a draft pull request in
a Git checkout. An operator decides whether to merge or publish the Git
change, and a developer moves the product's pin.

For a hosted session, read **If you use TimDS Cloud** before choosing a
handoff. A request for review alone never authorizes an automatic release.

## Installation mode

Read `.timds/installation.json` under the Design System root (the folder
holding `timds.json`) before installing tools. With `mode: "binary"`,
use `timds-cli` at its exact `version` in place of `npm run timds --`; skip npm
installation and npm dependency-upgrade steps for the stock system. Check
`timds-cli --version` and `timds-cli doctor`. Select another executable release
only through `timds-cli upgrade --version EXACT_VERSION`. Existing npm mode
keeps its bounded requirement and committed lockfile. Custom product tools
retain their declared prerequisites. The agent runs these steps for the designer.

## Validate

1. Run `npm run timds -- check` until it passes. Fix the cause, never the
   symptom: a color literal in a stylesheet becomes an authored token first
   (`tokens/<group>.json`; `tokens.json` is generated from the groups when
   `.timds/contract-layout.json` exists, and is the authored file only in the
   older single-file layout); a broken link gets the site-absolute artifact
   path; a class a website design uses that no stylesheet declares is added
   to the system stylesheet and documented on the components page, in the
   block's Spec drawer after its preview. Warnings about a missing voice
   page or logo, an accent nearly the text color or under 3:1 on the
   background, an out-of-order type scale, or a brand kit's assumed voice
   and stock slot fallbacks are gaps to name in the report, not to paper
   over. A warning that a design's pages have no journey is fixed before
   shipping when the change added them: pages a visitor moves through in
   order (a funnel, a checkout, a form with its states) are declared as a
   journey in that design's `design.json` (`journeys: [{ id, title,
   steps: [{ title, screens: [{ page, state? }], branches? }] }]`), so the
   storyboard at `/designs/<design>/journeys/<id>/` shows them in order.
2. If this system has a workspace site (`site/timds.consumer.json` with
   `designSystem.workspace: true`), root `check` excludes it. Follow its
   consumer skill, run `consumer check --root SITE_PATH --base REF` using
   its site folder and review base, then build the site's own package and
   review the affected routes under `/site/`. Ship the site and system changes
   together; no pin moves, and deployment remains separate.
3. Run `npm run timds -- brand` and note any gap the change was meant to
   close that is still open.
4. In a Git checkout, run `npm run timds -- diff` to see exactly what will
   ship, and confirm it is only this change. Unrelated files, protected
   tooling, media originals, and credentials never go in. A standalone
   system keeps `dist/` out of source changes; an embedded system commits
   its rebuilt `design-system/dist/` with the authored change so CI's
   `check --require-clean-dist` can verify it. A hosted workspace has no
   Git; see "If you use TimDS Cloud".

## Look at it

Serve the exact artifact with `npm run timds -- preview` (look for up to
five changed-page addresses under `Preview:`) and open every
changed page, every website design route and state the change touched, and
the storyboard of every journey those pages belong to,
at desktop and phone widths (1440 and 390, the widths the product's review
uses) and in each color scheme the system offers.
Use the browser tools when they are available and fix what you see before
continuing. When you cannot open a browser, say plainly in the report that
the pages were built and validated but not viewed.

## Write the note

For a Git change confined to the workspace site, skip the Design System
note. Include the branch's existing changes when deciding this. If the
system keeps a changelog, append one entry after the existing notes under
`## Unreleased` in
`CHANGELOG.md`; preserve the existing notes and their order so concurrent
additions can merge. Write in the designer's
language: what changed and where, as someone reading the release notes would
want it. One or two sentences; no file paths unless a reader needs them.
Lead with the area the change touches: the view label from `src/site.json`,
then the page, so the note reads `Brand · Color: ...`, `Print DS: ...`, or
`Web DS · Components: ...` (a brand kit's labels are `Web`, `Print`, `Ads`
and so on; toolkit work is `Maintenance: ...`); the published system shows
every release at `/changelog/` with that area as its label. Write a note
even when others are already listed. Hosted `submit` requires an
Unreleased note whenever `CHANGELOG.md` exists, even for site changes. Versioned standalone merges roll the notes
into the release; systems without a declared version retain them under
Unreleased. The gate checks only that the section is not empty.

## Submit in a Git checkout

Use a title the designer would recognize in a Git checkout.

```bash
npm run timds -- submit --message "Describe the change"
```

It publishes staged media, validates, creates a `design-system/<change>`
branch when the checkout is still on the default branch, commits, pushes,
and opens a draft pull request; `--dry-run` prints the commands first. If it
refuses, read the reason and fix it: changes outside the Design System scope
come out of the branch. A workspace whose provider is `local` does not
submit at all; say so.

## Report, and say what happens next

Give the designer a two-sentence summary and a preview of the page that
changed. In a hosted session, share the session preview after `update` or
the submission ID and frozen Preview after `submit`. In Git, share the
pull-request link and explain how that change reaches production.

1. An operator reviews and merges the pull request. In a standalone system
   with managed releases, merging is the release decision: every accepted
   change becomes a dated version (`2026.10.12-1`, the day and the release
   number that day) with its notes on the changelog page. If an operator has
   removed `version` from `timds.json`, merging publishes the commit without
   a version bump and keeps the notes under Unreleased; a product pin needs
   the label assigned to that publication. An embedded
   system's workflow only validates; its release is whatever the product's
   own process does.
2. A separate product site keeps using the version it pins until a developer
   moves that pin and ports what changed. A workspace EmDash site has no pin:
   its next build reads this system's source, and deploying it is still a
   separate decision. The `design-handoff` skill writes the
   brief that developer needs; offer to run it once the release exists.

In a Git checkout, do not mark the pull request ready for review, merge it, or run `publish`
unless the person asking is authorized to and says so.

## If you use TimDS Cloud

- In a Git checkout, `submit` publishes staged media to the TimDS host first;
  an unauthenticated media publish needs the designer's one-time
  `npm run timds -- auth login`.

### Hosted workspaces only

In a hosted workspace (`timds.json` has a hosted provider, or
`.timds/session.json` exists), use `timds status` and its `Preview:` lines
to see what changed. For a workspace site, run `consumer check --root SITE_PATH`
without the Git `--base` option.

- Check `rollingPublish` in `timds submissions --json` and confirm
  `timds --help` lists both flags. For feedback without a submission or
  if the flags are unavailable, use `timds update --note INTENT` and
  share the session preview. Never drop a flag after an error.
- When ready to submit, publish staged media and choose one path.
  - For a frozen review, use `timds submit --no-auto-publish --note INTENT --json`
    and stop for review, even if Rolling publish is on.
  - For an authorized release, check all saved edits, including
    collaborators' work. Use `timds submit --auto-publish --note INTENT --json`
    to queue an eligible release even with `canPublish: false`.
  - To follow the current default, omit both flags. The system inherits the
    host default unless overridden. A plain submit can release the whole
    session, so use it only when a release is authorized.
- Inspect the receipt even on a nonzero exit. Report any conflicts or
  stale base. A child session submits into its named draft. Submit the
  draft itself to choose review or release for its combined changes.
  For a frozen submission, give the designer its ID and the changed-page
  links once its Preview is ready.
- If `localConflicts` lists edits made during the command, preserve them.
  Keep any accepted submission or publication ID. When `applied: false`,
  reconcile the folder with the saved session before further edits. Never
  submit again just to refresh the folder.
- If `submission.publicationId` is present, report both IDs and skip manual
  publication. Check the outcome with `timds publication show PUBLICATION_ID`.
  Inside a system agent wake, follow `TOOLS.md` on when to stop. If the
  expected receipt is missing, look up the submission before retrying.
  For authorized manual releases a publisher can use Studio or `timds publish`.
  Follow the system's hosted skill for authority, review and verification.
