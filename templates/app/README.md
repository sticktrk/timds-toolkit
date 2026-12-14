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

1. Edit `src/operations.mjs`. Use a public `route` only for an anonymous GET.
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

The app's private health, tick and MCP handlers live under `/_timds/app/`.
Keep the bearer check for `TIMDS_TICK_SECRET` and check grants at each
operation. The app uses `TIMDS.emit` for events. Never perform live external
writes when `TIMDS_APP_STAGING` is set. Publish with the Design System.
