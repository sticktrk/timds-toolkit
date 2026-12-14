import { createSession } from "./session.mjs";

// End-to-end tests. The host runs them through POST /_timds/app/test on the
// staging database, already migrated and seeded, before each release.
// Each test calls the real handler, cleans up what it creates, emits no
// events and calls no outside service. Keep messages free of secrets and
// personal data: they are reported back to the host.
class Failure extends Error {}
const check = (condition, message) => { if (!condition) throw new Failure(message); };

export const tests = [
  {
    name: "the public status reads",
    async run({ request }) {
      const response = await request("/api/status");
      check(response.status === 200, `GET /api/status returned ${response.status}`);
      check(["open", "closed"].includes((await response.json()).state), "GET /api/status returned an unknown state");
    },
  },
  {
    name: "a private write changes the public status",
    async run({ request, call, env }) {
      const before = await env.DB.prepare("SELECT state FROM app_status WHERE id = 1").first();
      const target = before?.state === "closed" ? "open" : "closed";
      try {
        const response = await call("set_status", { state: target });
        check(response.status === 200, `set_status returned ${response.status}`);
        check((await (await request("/api/status")).json()).state === target, "GET /api/status did not show the write");
      } finally {
        if (before) await env.DB.prepare("UPDATE app_status SET state = ? WHERE id = 1").bind(before.state).run();
        else await env.DB.prepare("DELETE FROM app_status WHERE id = 1").run();
      }
    },
  },
  {
    name: "profile routes refuse a request without a session",
    async run({ request, origin }) {
      check((await request("/api/me")).status === 403, "GET /api/me without a session was not refused");
      check((await request("/api/me", { method: "DELETE", headers: { Origin: origin } })).status === 403, "DELETE /api/me without a session was not refused");
    },
  },
  {
    name: "a session exports and erases its own person",
    async run({ request, env, origin }) {
      const id = "test-" + crypto.randomUUID();
      try {
        await env.DB.prepare("INSERT INTO app_people (id, display_name) VALUES (?, ?)").bind(id, "Test person").run();
        const headers = { Cookie: (await createSession(env, id)).split(";")[0], Origin: origin };
        const exported = await request("/api/me", { headers });
        check(exported.status === 200, `GET /api/me returned ${exported.status}`);
        check((await exported.json()).id === id, "GET /api/me exported another person");
        const erased = await request("/api/me", { method: "DELETE", headers });
        check(erased.status === 200, `DELETE /api/me returned ${erased.status}`);
        check(/Max-Age=0/.test(erased.headers.get("Set-Cookie") ?? ""), "DELETE /api/me did not clear the cookie");
        check((await request("/api/me", { headers })).status === 403, "the erased session still reads a profile");
        const left = await env.DB.prepare("SELECT (SELECT count(*) FROM app_people WHERE id = ?) + (SELECT count(*) FROM app_sessions WHERE person_id = ?) AS n").bind(id, id).first();
        check(left.n === 0, "erasure left the person or a session behind");
      } finally {
        await env.DB.prepare("DELETE FROM app_sessions WHERE person_id = ?").bind(id).run();
        await env.DB.prepare("DELETE FROM app_people WHERE id = ?").bind(id).run();
      }
    },
  },
];

/** Runs every test in order and returns the report the host reads. */
export async function runTests(worker, env, origin) {
  // Tests never see the event binding, so nothing they do is delivered.
  const quiet = { ...env, TIMDS: undefined };
  const request = (path, init) => worker.fetch(new Request(origin + path, init), quiet);
  const call = (name, args) => request("/_timds/app/mcp", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.TIMDS_TICK_SECRET, "X-TimDS-Principal-Id": "timds-app-test", "X-TimDS-Grants": "read,write" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  let passed = 0;
  const failures = [];
  for (const test of tests) {
    try {
      await test.run({ request, call, env: quiet, origin });
      passed++;
    } catch (error) {
      // Only messages written above are reported. Others could carry data.
      failures.push({ name: String(test.name).slice(0, 120), message: (error instanceof Failure ? error.message : `Unexpected ${error?.name || "error"}`).slice(0, 500) });
    }
  }
  return { ok: failures.length === 0 && passed > 0, passed, failed: failures.length, failures: failures.slice(0, 20) };
}
