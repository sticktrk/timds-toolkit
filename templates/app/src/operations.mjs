// Keep product decisions here. Only the public status is anonymous.
// The example write is available through the private MCP route.
export const config = {
  secrets: [],
  files: false,
  events: ["status.changed"],
  egress: [],
  smoke: [{ path: "/api/status", status: 200 }],
  // src/tests.mjs runs on the staging database before each release.
  tests: true,
  quietHour: 3,
};

// Check the session in the same statement as the read or deletion.
const self = " WHERE id = (SELECT person_id FROM app_sessions WHERE token_hash = ? AND expires_at > ?)";
const states = ["open", "closed"];
export const operations = [
  {
    name: "get_status",
    description: "Read the current public status.",
    route: { method: "GET", path: "/api/status" },
    inputSchema: { type: "object", additionalProperties: false },
    access: "read",
    personalData: false,
    async run({ DB }) {
      return await DB.prepare("SELECT state FROM app_status WHERE id = 1").first() ?? { state: "closed" };
    },
  },
  {
    name: "set_status",
    description: "Open or close the public status.",
    inputSchema: { type: "object", properties: { state: { enum: states } }, required: ["state"], additionalProperties: false },
    access: "write",
    personalData: false,
    async run(env, { state }) {
      if (!states.includes(state)) throw new Error("Invalid status");
      await env.DB.prepare("INSERT INTO app_status (id, state) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state").bind(state).run();
      // Delivery is best effort. A notification failure cannot undo the write.
      if (env.TIMDS && !env.TIMDS_APP_STAGING) {
        try { await env.TIMDS.emit({ type: "status.changed", id: crypto.randomUUID(), subject: "status", data: { state } }); }
        catch { /* Use a durable outbox when delivery must be retried. */ }
      }
      return { state };
    },
  },
  {
    name: "export_me",
    description: "Export my profile.",
    route: { method: "GET", path: "/api/me", authenticated: true },
    inputSchema: { type: "object", additionalProperties: false },
    access: "none",
    personalData: true,
    async run({ DB }, _, { session }) {
      return DB.prepare("SELECT id, display_name AS displayName FROM app_people" + self).bind(session, Date.now()).first();
    },
  },
  {
    name: "erase_me",
    description: "Erase my profile and revoke all my sessions.",
    route: { method: "DELETE", path: "/api/me", authenticated: true },
    inputSchema: { type: "object", additionalProperties: false },
    access: "none",
    personalData: true,
    async run({ DB }, _, { session }) {
      return DB.prepare("DELETE FROM app_people" + self + " RETURNING 1 AS erased").bind(session, Date.now()).first();
    },
  },
];
