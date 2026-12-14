import { config, operations } from "./operations.mjs";

const reads = operations.filter(op => op.path && op.access === "read" && !op.personalData);
const openapi = {
  openapi: "3.1.0",
  info: { title: "Workspace API", version: "1" },
  paths: Object.fromEntries(reads.map(op => [op.path, {
    get: { operationId: op.name, description: op.description, responses: { 200: { description: "OK" } } },
  }])),
};
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const denied = () => json({ error: "Forbidden" }, 403);

async function call(request, env) {
  const principal = request.headers.get("X-TimDS-Principal-Id");
  const grants = request.headers.get("X-TimDS-Grants")?.split(",");
  const { jsonrpc, id, method, params } = await request.json();
  const op = operations.find(item => item.name === params?.name);
  if (jsonrpc !== "2.0" || method !== "tools/call" || !principal || !op || !["read", "write"].includes(op.access) || !grants?.includes(op.access)) return denied();
  const args = params.arguments;
  if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).some(key => !Object.hasOwn(op.inputSchema.properties ?? {}, key))) return denied();
  const result = await op.run(env, args, { principal });
  return json({ jsonrpc, id, result: { content: [{ type: "text", text: JSON.stringify(result) }] } });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path.startsWith("/_timds/app/")) {
        if (!env.TIMDS_TICK_SECRET || request.headers.get("Authorization") !== "Bearer " + env.TIMDS_TICK_SECRET) return denied();
        if (path === "/_timds/app/health" && request.method === "GET") {
          const { results } = await env.DB.prepare("SELECT name, hash AS sha256 FROM _timds_migrations ORDER BY rowid").all();
          const secrets = config.secrets.map(item => item.name).filter(name => env[name]);
          return json({ ok: true, migrations: results, secrets });
        }
        if (path === "/_timds/app/tick" && request.method === "POST") return new Response(null, { status: 204 });
        if (path === "/_timds/app/mcp" && request.method === "POST") return await call(request, env);
      } else if (request.method === "GET") {
        if (path === "/api/openapi.json") return json(openapi);
        const op = reads.find(item => item.path === path);
        if (op) return json(await op.run(env, {}));
      }
      return json({ error: "Not found" }, 404);
    } catch {
      return json({ error: "Operation failed" }, 500);
    }
  },
};
