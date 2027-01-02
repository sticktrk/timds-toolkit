---
name: timds-publish-unattended
description: Publish or roll back a hosted TimDS Design System without waiting. Check whether Rolling publish already queued a release on submit, follow a publication or site deployment, or recover a missing publication ID. Use for unattended releases, --no-wait, interrupted submissions or publication commands, and questions about whether a release went live.
---

# Publish with nobody at the terminal

A hosted publication takes several minutes and runs on the host whether or
not anyone waits for it. This skill is for the times you cannot wait, or
were cut off while waiting. The system's hosted skill (`timds-<system>`)
covers the session, the edit and the submission, and publishing with a
person present. Follow it up to the submission, then continue here.

`timds` below is the TimDS CLI as that skill runs it. Outside a session
folder, add `--portal-url URL` to every command, and `--system-id ID` where
a command takes it.

Inside a system agent wake, use the installed `timds` and the identity and
selectors in `TOOLS.md`. Skip sign-in and package setup. Once the publication
is accepted, save both IDs. If the task ends at acceptance, report them
in the task result or reply. Follow the publication later
only when assigned that work or when the accepting command was interrupted.
Your own publication and site outcomes never wake you. Arrange another
trigger if you need one.

Workstream proposals, claims, verdicts and private Client Agent handoffs
grant no publication approval. Follow the skills provided for your role.

**For a website pair, leave client-requested changes to the host's review.** The editor proposes
one text change through its wake's `TOOLS.md`. Only the client's exact
answer to the host's review can release it. For a Messages assignment,
email to the webmaster cannot authorize or cancel publication.
Never take over the submission, even after a refusal or revocation.
For an uncertain result inspect the
existing receipt, current site or CMS revision and affected public page.
Use `operate-timds-agents` for assignment status and delivery.

For a linked request from a connected company lead, the editor follows
`TOOLS.md` to publish its own site changes without a client review.
If deployment is pending, schedule a follow-up. Check the public pages
before closing the task and returning the live result to the lead.
The editor cannot roll back or upload media.

## Check for an automatic release first

If you already have a submission, check its receipt before doing anything
else. **A `submission.publicationId` means the host accepted the release.**
Record both IDs, skip `timds publish` and [check that publication](#check-a-publication)
when assigned. This applies even if the setting has changed since submission.
An `applied: false` reply with a submission ID still counts. Check
`localConflicts` or `localSyncError`, preserve unsent changes and compare
the folder with the saved session before further editing. Never resubmit
accepted work to refresh the folder.
If the reply was lost, [find the publication](#when-the-publication-id-is-lost)
before trying again.

For new work, check `rollingPublish` in `timds submissions --json`. A plain
submit follows this default, which can come from the host or the system.
Confirm `timds --help` lists the flags before choosing one for this submit.

- For a frozen review, use `timds submit --no-auto-publish --note INTENT --json`
  and stop. If unsupported, share a preview with `timds update`.
- For an authorized automatic release, check the whole session and use
  `timds submit --auto-publish --note INTENT --json`. Eligible work to
  main can queue even when the default is off.

Keep the same choice for every retry. Never remove a flag after an error.
After submitting, check the receipt as above. If an expected publication ID
is missing, look up the submission before starting any manual publication.

Submitting into a draft keeps the work there. Choose review or release
when submitting the draft itself to main. Managed workflows and customer approvals
keep their own rules.

## Before manual publication

- Check that no publication is already queued for the reviewed submission.
  An intervening edit can require a fresh check, submission and review.
- Save the submission ID. Review `timds publish --submission SUBMISSION_ID
  --dry-run` for the version, preview and changes. Use that exact ID again
  when publishing, even in a session folder. Another member can replace the
  session's submission between commands. If the host refuses a superseded
  or changed submission, stop and review the new work.
- To publish a finished kit tied to a customer approval, supply the same
  `--kit-approval-id UUID` for review and publication.
- Manual publication needs the publisher's right on the system. A 403 that says so
  is final: report it, do not retry.

## Start a manual publication

After review, substitute the saved ID.

```bash
timds publish --submission SUBMISSION_ID --yes --no-wait
```

Outside the session folder, include `--portal-url URL`.
Use `--yes` for a noninteractive publish or rollback after review.
`--no-wait` is incompatible with `--wait-site` and `--dry-run`.
`--timeout-seconds` applies only to `--wait-site`.

The command first checks the submission. That check can take a few minutes
and the CLI does not bound it. If your tool call has a time limit, or you
want one, bound the command yourself, for example
`timeout 300 timds publish --submission SUBMISSION_ID --yes --no-wait`.

## Read what it printed

The command prints two things, in this order:

1. `Submission <id>: <system> <version>`, followed by `Preview:` and
   `Changes:` lines. The check passed. Nothing has been requested yet.
2. `Publication <id>: <status> (submission <id>)`, followed by a `Check:`
   line that holds the `publication show` command for it. The host accepted
   the publication, and from here it runs without you.

With `--json`, both lines go to standard error. A successful command
writes one JSON document to standard output. Check the returned status.
Exit zero with `--no-wait` means acceptance. A successful
`publication show` means the receipt was read.

What you saw decides what you do:

| The command ended | What happened | What to do |
| --- | --- | --- |
| after the `Publication` line | The host accepted it. | Record the publication id and the submission id. You are done unless you were asked to follow the release. |
| before the `Submission` line, with the output intact (an error, or your own timeout such as exit 124) | Nothing was requested. | Fix what the error names, or allow more time, then run the same command again. |
| after the `Submission` line, with no `Publication` line | The host may have accepted it. | Do not run it again. Find the publication first, as below. |

If output was lost or truncated, treat acceptance as unknown even if you
saw neither line. Use the lost-ID procedure below.

Never run `timds publish` to find out how a publication went. It repeats
the check and, after a failure, queues the publication again.

## Check a publication

```bash
timds publication show PUBLICATION_ID
```

This reads the publication and changes nothing. The first line is
`Publication <id>: <status>` with the stage when there is one. Then come
the submission, version, error, public root, source and source commit, each
when known. `--json` gives the whole receipt. The status is the current
one, even after the host retried.

- `published` means the release was published. A later release or rollback
  may have changed what is live. Check the current version below.
- `superseded` means the attempt was replaced or abandoned. Record that
  outcome and stop.
- `queued`, `running` or `closing`: still in flight. `closing` means the
  release is committed and the session is being closed. Check again later
  and request nothing.
- `failed`: read the stage and the error. The host may still retry it by
  itself, so read the state again before acting. Request it again only once
  you understand the failure. When the work needs a fix, join the session
  again, update, recheck Rolling publish and follow the new submission's
  receipt. A manual retry requires publisher rights.

## When the publication id is lost

Check `timds submissions --system-id ID --json` for the matching submission
and its `publicationId`. For an older CLI or a submission no longer listed,
check recent events.

```bash
timds active-work --system-id ID --json
```

Look for your submission id. A `publication_queued`, `publication_stage`,
`publication_failed` or `published` row for it carries the publication id
in its `details_json`. Then check that publication as above.

The listing keeps a limited history, so a missing row does not prove that
nothing was requested. When you cannot tell, say so to whoever you work for
and leave the decision to them. Do not publish again to be safe.

## Verify the release and site

Read `timds publication show PUBLICATION_ID --json`. The receipt may
omit the commit. Read the system with a client that is already signed in:
the host's MCP `get_system` tool, or inside a system agent wake a fetch of
`GET /api/timds/design-systems/SOURCE_UUID` with API version 1, made the
way its `TOOLS.md` shows for submissions. Never copy the CLI's saved token into a command. Match `result.publication.version_id` from the receipt to
`currentVersion.id` or a row in `versions` and take that row's
`sourceCommit`. Only a match to `currentVersion.id` confirms that release
is current. History is bounded. A `published` event for the same
`details_json.publicationId` in `timds active-work --system-id ID --json`
can also supply `details_json.sourceCommit`. Report any gap in the evidence.

If there is a site, track its deployment separately by commit.

```bash
timds site show --source-id SOURCE_UUID --json
```

The source UUID is on the `Source:` line of `publication show`, and the `id`
of the system in `timds systems --json`. Compare `site.deployedCommit` with
the full source commit of your publication. When a newer commit has been
requested since, find your commit in `site.deployments`. Report the status,
stage and error for your commit only. A deployment may finish before the
publication finishes closing its session. When you are able to wait,
`timds site show --source-id SOURCE_UUID --wait --commit SHA` follows that commit to its end.

## Roll back

```bash
timds rollback VERSION --system-id ID --dry-run --json
timds rollback VERSION --system-id ID --expected-current-version-id CURRENT_ID --yes
```

Confirm the target version label and the dry run's `currentVersionId` before
the second command. To undo a specific release, first match that ID to
`result.publication.version_id` from its `timds publication show
PUBLICATION_ID --json` receipt. Use the reviewed ID for `CURRENT_ID`.
If the current release has changed, stop and report it.

## What to keep

Write down the submission id as soon as you submit and the publication id
as soon as it is printed, somewhere that outlasts this run. When assigned to follow a
publication in flight, keep a note that says so. A later run then checks
that publication and does not start a second one. Clear the note when the
status is `published` or `superseded`.
