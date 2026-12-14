# Workspace API

The app is an independent Cloudflare Worker package. Run `npm ci` and
`npm run build` here. The entry module is `dist/main.mjs`. It uses a D1
binding named `DB` and needs no site, bundler or external dependencies.

The example stores one public status. Read it at `GET /api/status`, or see
the public operations at `GET /api/openapi.json`. The private `set_status`
operation accepts `{"state":"open"}` or `{"state":"closed"}`. Public clients
cannot call it. The operation publishes a `status.changed` event when an
event binding is present.

## Making changes

1. Edit `src/operations.mjs`. Add a `path` only for an anonymous GET.
   Validate every operation's input before writing. Use `access: "none"` for
   actions that agents should never perform. Mark personal results with
   `personalData: true`, and keep personal data out of events and logs.
2. Add a numbered UTF-8 SQL file under `migrations/` for each schema change.
   Keep filenames in execution order. Use additive changes that work with
   older code. Never edit an applied migration. Use synthetic data and
   repeatable statements in `seed/`.
3. Run `npm run manifest`. Review the operation metadata and SQL hashes in
   `timds.app.json` and commit them with the source. `npm run build` checks
   that the generated manifest matches. It never connects to the database.

Keep application credentials in runtime bindings. If you add sign-in,
scope session cookies to `Path=/api`, set `Secure` and `HttpOnly`, and
authenticate each protected operation. The example has no user accounts.

## If you use TimDS Cloud

The app's private health, tick and MCP handlers live under `/_timds/app/`.
Keep the bearer check for `TIMDS_TICK_SECRET` and check grants at each
operation. The app uses `TIMDS.emit` for events. Never perform live external
writes when `TIMDS_APP_STAGING` is set. Publish with the Design System.
