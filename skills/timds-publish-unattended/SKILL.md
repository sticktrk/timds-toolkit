---
name: timds-publish-unattended
description: Publish or roll back a Design System hosted on TimDS when nobody is watching the terminal, such as an agent working on its own, a scheduled job, or a tool call that may be cut off. Start the publication without waiting, tell from what the command printed whether the host accepted it, check a publication or its site deployment later, and find a publication whose id was lost. Use when publishing with --no-wait, when a publish command timed out or ended without a result, or when asked whether a release went live.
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

## Before you start

- The order is check, submit, publish. Publish right after you submit: a
  `timds update` after a `timds submit` withdraws the submission until you
  submit again.
- `timds publish --dry-run` shows the submission, its version, preview and
  changes, and publishes nothing. Publish only what you reviewed.
- Publishing needs the publisher's right on the system. A 403 that says so
  is final: report it, do not retry.

## Start the publication

From the session folder:

```bash
timds publish --yes --no-wait
```

From anywhere else, name the submission with `--submission SUBMISSION_ID`.
Without a terminal, `timds publish` and `timds rollback` stop unless you
pass `--yes`.

The command first checks the submission. That check can take a few minutes
and the CLI does not bound it. If your tool call has a time limit, or you
want one, bound the command yourself, for example
`timeout 300 timds publish --yes --no-wait`.

## Read what it printed

The command prints two things, in this order:

1. `Submission <id>: <system> <version>`, followed by `Preview:` and
   `Changes:` lines. The check passed. Nothing has been requested yet.
2. `Publication <id>: <status> (submission <id>)`, followed by a `Check:`
   line that holds the `publication show` command for it. The host accepted
   the publication, and from here it runs without you.

With `--json`, both go to standard error and standard output is one JSON
document.

What you saw decides what you do:

| The command ended | What happened | What to do |
| --- | --- | --- |
| after the `Publication` line | The host accepted it. | Record the publication id and the submission id. You are done unless you were asked to follow the release. |
| before the `Submission` line (an error, a timeout such as exit 124, a cut-off call) | Nothing was requested. | Fix what the error names, then run the command again. |
| after the `Submission` line, with no `Publication` line | The host may have accepted it. | Do not run it again. Find the publication first, as below. |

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

- `published`: the release is live. Record the version and the source
  commit.
- `superseded`: a newer publication took its place. Record that and do not
  retry.
- `queued`, `running` or `closing`: still in flight. `closing` means the
  release is committed and the session is being closed. Check again later
  and request nothing.
- `failed`: read the stage and the error. The host may still retry it by
  itself, so read the state again before acting. Request it again only once
  you understand the failure. When the work needs a fix, join the session
  again, update, submit, and publish the new submission.

## When the publication id is lost

```bash
timds active-work --system-id ID --json
```

Look for your submission id. A `publication_queued`, `publication_stage`,
`publication_failed` or `published` row for it carries the publication id
in its `details_json`. Then check that publication as above.

The listing keeps a limited history, so a missing row does not prove that
nothing was requested. When you cannot tell, say so to whoever you work for
and leave the decision to them. Do not publish again to be safe.

## The site

When the workspace has a site, the publication also deploys it. The
deployment is a separate step that ends after the publication does.

```bash
timds site show --source-id SOURCE_UUID --json
```

The source UUID is the `Source:` line of `publication show`, and the `id`
of the system in `timds systems --json`. Compare `site.deployedCommit` with
the full source commit of your publication. When a newer commit has been
requested since, find your commit in `site.deployments`. Report the status,
stage and error for your commit only. When you are able to wait,
`timds site show --wait --commit SHA` follows that commit to its end.

## Roll back

```bash
timds rollback VERSION --system-id ID --yes
```

This makes an earlier release live again, by its version label. `--dry-run`
in place of `--yes` shows what it would do and changes nothing. The hosted
skill explains the guard to add when you undo a release you published
yourself.

## What to keep

Write down the submission id as soon as you submit and the publication id
as soon as it is printed, somewhere that outlasts this run. While a
publication is in flight, keep a note that says so. A later run then checks
that publication and does not start a second one. Clear the note when the
status is `published` or `superseded`.
