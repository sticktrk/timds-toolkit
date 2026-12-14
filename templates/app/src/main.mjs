import { config, operations } from "./operations.mjs";
import { clearSession, cookieName, sessionHash } from "./session.mjs";
import { runTests } from "./tests.mjs";

const routes = operations.filter(op => op.route && (op.route.authenticated || (op.route.method === "GET" && op.access === "read" && !op.personalData)));
const openapi = {
  openapi: "3.1.0",
  info: { title: "Workspace API", version: "1" },
  components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: cookieName } } },
  paths: {},
};
for (const { route, name, description } of routes) {
  const path = openapi.paths[route.path] ??= {};
  path[route.method.toLowerCase()] = {
    operationId: name, description, responses: { 200: { description: "OK" } },
    ...(route.authenticated ? { security: [{ session: [] }] } : {}),
  };
}
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const denied = () => json({ error: "Forbidden" }, 403);

async function call(request, env) {
  const principal = request.headers.get("X-TimDS-Principal-Id");
  const grants = request.headers.get("X-TimDS-Grants")?.split(",");
  const { jsonrpc, id, method, params } = await request.json();
  const op = operations.find(item => item.name === params?.name);
  if (jsonrpc !== "2.0" || method !== "tools/call" || !principal || !op || op.route?.authenticated || !["read", "write"].includes(op.access) || !grants?.includes(op.access)) return denied();
  const args = params.arguments;
  if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).some(key => !Object.hasOwn(op.inputSchema.properties ?? {}, key))) return denied();
  const result = await op.run(env, args, { principal });
  return json({ jsonrpc, id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } });
}

const worker = {
  async fetch(request, env) {
    const { pathname: path, origin } = new URL(request.url);
    try {
      if (path.startsWith("/_timds/app/")) {
        if (!env.TIMDS_TICK_SECRET || request.headers.get("Authorization") !== "Bearer " + env.TIMDS_TICK_SECRET) return denied();
        if (path === "/_timds/app/health" && request.method === "GET") {
          const { results } = await env.DB.prepare("SELECT name, hash AS sha256 FROM _timds_migrations ORDER BY rowid").all();
          const secrets = config.secrets.map(item => item.name).filter(name => env[name]);
          return json({ ok: true, migrations: results, secrets });
        }
        if (path === "/_timds/app/tick" && request.method === "POST") {
          await env.DB.prepare("DELETE FROM app_sessions WHERE token_hash IN (SELECT token_hash FROM app_sessions WHERE expires_at <= ? LIMIT 100)").bind(Date.now()).run();
          return new Response(null, { status: 204 });
        }
        if (path === "/_timds/app/mcp" && request.method === "POST") return await call(request, env);
        // Tests write to the database, so they run only on the staging copy.
        if (path === "/_timds/app/test" && request.method === "POST" && env.TIMDS_APP_STAGING === "1") return json(await runTests(worker, env, origin));
      }
      if (request.method === "GET" && path === "/api/openapi.json") return json(openapi);
      const op = routes.find(({ route }) => route.path === path && route.method === request.method);
      if (!op) return json({ error: "Not found" }, 404);
      if (!op.route.authenticated) return json(await op.run(env, {}));
      if (request.method !== "GET" && request.headers.get("Origin") !== origin) return denied();
      const session = await sessionHash(request);
      if (!session) return denied();
      const result = await op.run(env, {}, { session });
      if (!result) return denied();
      const response = json(result);
      if (op.name === "erase_me") response.headers.set("Set-Cookie", clearSession);
      return response;
    } catch {
      return json({ error: "Operation failed" }, 500);
    }
  },
};

export default worker;
