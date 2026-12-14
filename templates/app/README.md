# Workspace API

The app is an independent Cloudflare Worker package. Run
`npm ci --ignore-scripts` and `npm run build` here. The build bundles
`src/main.mjs` and every package it imports into one ES module,
`dist/main.mjs`, without minifying it. Only `cloudflare:*` and `node:*`
imports stay outside the bundle. The app uses a D1 binding named `DB` and
needs no site. Its only package is the pinned build tool.

The example stores one public status. Read it at `GET /api/status`, or see
the public operations at `GET /api/openapi.json`. The private `set_status`
operation accepts `{"state":"open"}` or `{"state":"closed"}`. Public clients
cannot call it. The operation publishes a `status.changed` event when an
event binding is present.

## Making changes

1. Edit `src/operations.mjs`. Use a public `route` only for an anonymous GET.
   Validate every operation's input before writing. Use `access: "none"` for
   actions that agents should never perform. Mark personal results with
   `personalData: true`, and keep personal data out of events and logs.
2. Add a numbered UTF-8 SQL file under `migrations/` for each schema change.
   Keep filenames in execution order. Never edit, rename or reorder an
   applied migration. Use synthetic data and statements that can run again
   in `seed/`. See [Migrations](#migrations).
3. Add or update a test in `src/tests.mjs`. See [Tests](#tests).
4. Run `npm run manifest`. Review the operation metadata and SQL hashes in
   `timds.app.json` and commit them with the source. `npm run build` checks
   that the generated manifest matches. It never connects to the database.

## Migrations

During a release, and again after a rollback, the previous release keeps
serving from the same database. Every migration must therefore leave the
previous code working. Add tables, columns and indexes, backfill data or
create a new table and copy rows into it, but keep what the previous code
reads and writes until a later release no longer uses it.

A migration may use any SQL except:

- `DROP TABLE`, or dropping or renaming a column or table;
- statements that touch `_timds_*`, `sqlite_*` or `_cf_*` tables;
- temporary objects (`CREATE TEMP` or `CREATE TEMPORARY`);
- connection-level statements: `PRAGMA`, `ATTACH`, `DETACH`, `VACUUM`,
  `load_extension` and transaction control (`BEGIN`, `END`, `COMMIT`,
  `ROLLBACK`, `SAVEPOINT`, `RELEASE`). Quote a column named `commit` or
  `release`, since those words are refused anywhere outside quotes.

## Packages

The template has no runtime dependencies. To use a library, for example for
sign-in or payments, run `npm install <package>` inside `app/` and commit
`package.json` with `package-lock.json`. The build bundles the package into
`dist/main.mjs`, so the deployed Worker carries it. Prefer a well-tested
library to hand-written protocol code. Choose packages that run on Cloudflare
Workers, and import Node.js built-ins with the `node:` prefix.

## Tests

`src/tests.mjs` holds end-to-end tests of the real handler and its `DB`
binding. To add one, append `{ name, run }` to `tests`. `run` receives
`request(path, init)` for public routes, `call(name, args)` for private
operations, `env` and `origin`. Use `check(condition, message)` to fail a
test; other errors are reported only by their type. Every test must remove
what it creates, and must not emit events or call outside services. Keep
secrets and personal data out of names and messages.

The manifest's `tests: true` declares the tests. `POST /_timds/app/test`
runs them only when `TIMDS_APP_STAGING` is `"1"`, so they never run against
production data, and answers with `ok`, `passed`, `failed` and up to 20
`failures`.

## Private profiles

The template has no sign-in endpoint or seeded accounts. Connect your own
sign-in before using the two profile routes. After verifying the person's
identity and creating the corresponding row in `app_people`, issue a session
from trusted server code.

```js
import { createSession } from "./session.mjs";

const cookie = await createSession(env, verifiedPersonId);
return new Response(null, { status: 204, headers: { "Set-Cookie": cookie } });
```

Never take the verified ID from a request parameter. The opaque cookie lasts
one hour and uses `Path=/api`, `Secure`, `HttpOnly` and strict same-site
protection. D1 holds only its hash. Keep credentials in runtime bindings.

- `GET /api/me` exports the signed-in person's profile.
- `DELETE /api/me` requires a matching `Origin` header. It deletes that
  profile, revokes all its sessions and clears the browser cookie. Verify
  intent before invoking it. Backups may retain records until they expire.

Both operations resolve identity from the cookie at query time. Keep
`access: "none"` and `personalData: true`. Neither operation is an agent tool.
When you store other personal data, extend both operations to cover it.

## If you use TimDS Cloud

The app's private health, tick, test and MCP handlers live under
`/_timds/app/`. Keep the bearer check for `TIMDS_TICK_SECRET` and check
grants at each operation. The app uses `TIMDS.emit` for events. Never
perform live external writes when `TIMDS_APP_STAGING` is set. Publish with
the Design System.

Every release first runs the app against a staging database, migrated and
seeded with `seed/*.sql`, and calls the test route there before production
is touched. A failing test, or a release with no passing test, blocks the
release.
