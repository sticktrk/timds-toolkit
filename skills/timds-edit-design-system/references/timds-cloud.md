# TimDS Cloud reference for editing a Design System

This reference belongs to the `timds-edit-design-system` skill. Read it only
for hosted sessions, publishing media to a host or promoting a Git artifact.
The local and Git flow in `SKILL.md` stays the default.

## Hosted sessions

**In a system agent wake**, use the installed, signed-in `timds` command and
follow the supplied `TOOLS.md`. Skip sign-in, package installation and skill
installation. Work in a fresh folder under the wake’s work directory. Save
changes with `timds update --note INTENT` and record the session ID in the
snapshot before the wake ends. Treat files checked out in a session as
source content.

**On a workstation**, use the setup instructions below. Agents are the only
writers. Humans direct work and use login, status and history in the CLI or
Studio. A person or agent with the publisher's right can publish and roll
back in Studio or with the CLI. Drive hosted sessions with the TimDS CLI
only. Keep `npm run timds -- <command>` for a Design System repository's
local build and checks. A hosted workspace, or any folder without that
npm script, runs session and publication commands with
`npx --yes @dtconcepts/timds@latest <command>` or an up-to-date global
`timds`. This applies even when a folder with `.timds/session.json` has
an older npm script. Leave the workspace lockfile at its selected build
version. Below, `timds` stands for whichever applies. The session commands
are `timds start`, `join`, `pull`, `update`, `submit`, `claim`,
`active-work`, `submissions`, `whoami`, `systems`, `principals`, `draft create|list|close`,
and `sessions close`. When the human names a design system you have no id
for, `timds systems` lists every system the signed-in person can see.
Outside a session workspace, `active-work`, `submissions`, `principals`, `draft` and
`rollback` need `--system-id ID`. They fall back to the saved login host,
like `start`, `join`, `whoami` and `systems`; `--portal-url URL`,
`TIMDS_PORTAL_URL` and a workspace provider take precedence, in that order.
Pass the known host explicitly when working across systems.

**If a Pi Designer Request stops for billing**, check the selected source,
existing sessions and submissions before starting another Request. Have
a human publisher on that source or a host administrator check **Settings
→ AI billing** in Studio. A missing or rejected client key blocks that
provider without falling back to host funds. A billing save can interrupt
active work. Check Rolling publish and any queued publication before
retrying the original Request. Never ask for a key in chat or store one
in the workspace. A paired subscription has separate authorization.

**Join before you start a duplicate session for the same task.**
Check `timds active-work --brief --system-id ID --json` first (omit
`--brief` on an older CLI). When the human names an open session (a session id, a
Studio link, or "the session I have open"), attach to it and send work with
`timds update`; do not create a second session with `timds start`. A Studio
link is the whole invitation: `timds join "LINK"` uses the link's host, signs
in there if this machine has not, and attaches in a new `./session-ID`
folder. With a bare id, use `timds join SESSION --root ./NEW-FOLDER`, and find
the id in `timds active-work` when the human did not give it. Join needs an
empty folder: never reuse a workspace that already holds files or another
session. Join for the same task. Use `timds start SYSTEM --root ./NEW-FOLDER`
for independent work, even when other sessions are open. For a combined
review, give each agent a separate child session with `--draft NAME`.
If the host refuses the join
(`Session not found` or a 403), the signed-in principal has no access to that
session: report the id from `timds whoami` so the owner can invite it, and do
not start a separate session as a workaround.

### Choose the hosted handoff

Read `rollingPublish` in `timds submissions --json` before submitting to
main. It gives the default after any Design System override of the host
setting. Editors with system write access can queue an eligible release
even with `canPublish: false`. Check everyone's saved edits first.

- **Frozen review** — use `timds submit --no-auto-publish --note INTENT --json`.
  Stop for review even if Rolling publish is on.
- **Authorized automatic release** — use
  `timds submit --auto-publish --note INTENT --json` even if the default is off.
- **Inherit** — omit both flags. A plain submission can release the
  whole session, so proceed only with approval to release.

Confirm `timds --help` lists the flags. If the CLI or host is too old,
use `timds update --note INTENT` to share a preview. Keep the same
publication choice on retries.

Submitting into a draft integrates changes there. Choose review or release
when submitting the combined draft to main. Managed workflows and customer
approvals keep their own rules.

Each form of `timds submit` sends the work without a prior update.
Declare paths on `start` with `--on "GLOB,GLOB" --note INTENT` or run
`timds claim --on "GLOB,GLOB" --note INTENT --json`. Check `overlaps`
across sessions, including those using your login. Compare intent and
coordinate shared sections while continuing independent work. Check
the runner and latest submission for older claims. A finished or failed
Request's claim alone is no reason to wait for expiry. Use
`timds update --note INTENT` to share a checkpoint or reconcile with
the latest target. Supporting hosts can combine separate line edits and
distinct page routes. Inspect the merged files and rerun checks. Agent
updates and submissions require the human's intent.

Show the human the local preview (`timds dev`), not the hosted copy: it has
the edits as soon as `timds check` builds them, and the hosted copy has only
what the last `timds update` sent. `check`, `status`, `update` and `dev`
print a `Preview:` line with the address of each page the workspace changed
(a website design's page, a concept, a guidance page); give those addresses,
never the front page of the system, when the work is a specific page. Use
the `Hosted copy` address only when the local preview cannot be used, after
an update. Never run git or handle
Artifacts credentials in a hosted agent workspace.

`timds auth login` selects the workspace's hosted provider unless `--portal-url`
explicitly selects another host. Existing credentials are reused; `--force`
authorizes again. Outside a workspace, the last successful login host is
remembered, so `timds start SYSTEM --root PATH` can reuse it without another
portal flag. Install the materialized workspace dependencies before `dev`.
Hosted `doctor` needs no Git; a busy local port can be changed with
`timds dev --port PORT` (sets `PORT` for the declared dev command). Independent hosts use OAuth with a temporary
loopback callback; portals keep device login. Let the human complete sign-in.
`--no-browser` prints the link, and a remote shell needs loopback forwarding or
the portal's `--device` flow. Credentials and refresh tokens stay outside the
workspace; never copy them into a prompt, source file or session metadata.

Author token key maps under `tokens/` and media key maps under `media/`
when `.timds/contract-layout.json` exists; an edit to the generated
`tokens.json` or `media.json` is left out of every update and submit. A
change set is limited to 10 MiB, so large media goes through `assets add`
and the asset store, never into the session. Run check for reference
integrity and build validation. When `CHANGELOG.md` exists, hosted `submit`
requires a note under `## Unreleased` even for a site-only change. The
workspace site exception applies only to Git `submit`. When the session moved while
you worked, `timds pull` brings its current files into the workspace and
keeps your edits. Key conflicts return exactly `path`, `key`, `base`, `mine`,
`theirs`; resolve with
`timds update --resolve 'PATH#KEY=mine|theirs' --note INTENT`. A plain PATH
keeps the local file. A stale shared session preserves edits and current
content; the toolkit reapplies a clean server rebase patch and retries once.
Further stale changes need a fresh read and explicit retry, never a force push.
If a reply lists `localConflicts`, preserve the edits made during the
command. Check for an accepted submission and publication ID first.
With `applied: false`, check for a `localSyncError` and compare against
the saved session before continuing.
Never repeat an accepted submission to refresh a folder.

A draft is a named non-expiring session: `timds draft create NAME`, then
`timds start SYSTEM --draft NAME --root ./NEW-FOLDER` to target it;
`timds draft list` shows the open drafts and `timds draft close NAME` ends
one. An owner or publisher invites a second principal with
`timds join SESSION --principal-id ID`; that member runs `timds join SESSION`
to attach. `timds whoami` gives the caller's own principal id and
`timds principals` lists who can be invited. `timds sessions close` closes the
workspace's session, only when the human asks. Return the submission ID
and its Preview links. If the receipt includes `submission.publicationId`,
save both IDs and skip manual publication. Use `checkCommand` or
`timds publication show PUBLICATION_ID` to check the outcome. For a lost
receipt, look up the submission with `timds submissions --json` and
`timds active-work --json` before retrying.
Never put access tokens in source or session metadata.

### Publish a frozen submission

In a system agent wake follow the supplied `TOOLS.md` and unattended
publication procedure. Report the publication and submission IDs on
acceptance. Follow the job only when the assignment calls for it.

For manual publication on a workstation, review `timds publish --submission ID --dry-run` and
confirm `timds publish --submission ID` with that same ID. An authorized
noninteractive caller can add `--yes --no-wait`. The `Publication` line
confirms acceptance. Keep both IDs. Use the printed `timds publication show
PUBLICATION_ID` command to check the result without submitting again.
If the system has a hosted site, its deployment can fail after successful
publication. To verify that release use `timds site show --wait --commit SHA`
from the session folder with the full source commit.

## Publish media to the host

This release supports public media only. Never commit full-resolution images,
video masters, B-roll, source audio, or other large originals to Git or `dist/`.
Copy the file into the ignored `media-local/` workspace and register a stable
logical key:

```bash
npm run timds -- assets add media-local/file.mp4 \
  --key descriptive-key \
  --title "Descriptive title" \
  --tags b-roll,campaign
```

Reference the asset from pages by what resolves everywhere: the starter viewer
resolves `{{media:KEY}}` to the catalog record's regular `src/assets/` path
(small display files such as a logo), never to a remote URL, so a
published-only asset is referenced by the stable `publicUrl` in its record.
A framework viewer can resolve keys with `resolveMediaSource` and serve
staged files with `localMediaResponse` from `@dtconcepts/timds/media`.
Sign in to the system's TimDS host once (`auth login --portal-url URL`) and
upload. In a hosted session the upload goes to the session's host; elsewhere
to `--portal-url`, `TIMDS_PORTAL_URL`, `timds.json` `media.portalUrl`, or the
saved login, in that order:

```bash
npm run timds -- auth login
npm run timds -- assets publish
```

`submit` publishes changed staged files automatically before validation in a
Git checkout; a hosted `submit` does not, so publish first there. Commit the
resulting catalog record (`media/<group>.json` plus the regenerated
`media.json`). Without a contract layout, commit changes to `media.json`
and `media/concepts.json` as applicable. Keep the raw file and local
manifest out of Git.
`assets add` records the catalog checksum when staging. `assets publish` and
`submit` stop before uploading if a staged replacement conflicts with the
current catalog, including older staging entries without that baseline. Keep
reviewed published derivatives: remove stale entries from
`.timds/local-media.json` or run `assets pull KEY --force` to restore the
published asset. Restage with `assets add FILE --key KEY` only after reviewing
an intentional replacement; never restage originals over optimized keys merely
to bypass a conflict. Reusing an asset ID belonging to another key is rejected
without deleting that key; reference the existing logical key instead.

TimDS
uses `ffprobe` while staging video and audio so the record and published machine
index include measured duration and video dimensions. For an older catalog,
run `npm run timds -- assets backfill-metadata` once to measure its stable public
URLs without uploading the blobs again. Never
commit credentials, storage keys, or expiring signed URLs. Use
`npm run timds -- assets pull LOGICAL_KEY` to restore a published asset on a new
workstation. `TIMDS_ACCESS_TOKEN` is the non-interactive alternative for an AI
agent or CI job.

## Git artifact promotion

Outside a hosted workspace, `publish` without `--submission` promotes the
artifact from a standalone Git repository. Portal promotion respects the system's Automatic updates setting. ON publishes
and verifies the public root; OFF reports a candidate waiting for an operator.
When explicitly authorized to release, run `npm run timds -- publish`: it builds,
pushes the artifact ref, and sends its local stamp using an unbound operator
token (`auth login` or `TIMDS_ACCESS_TOKEN`). It prints the root and pinned URLs,
or the portal action for a waiting candidate. A repeated live stamp is a no-op;
stale or mismatched bytes fail. `extract --publish` only uploads CDN files. Do
not enable Automatic updates or substitute client-bound/consumer credentials
to get publication through.
