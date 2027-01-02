// The public host contract. Storage, publication and credentials belong to the host.
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import ignore from "ignore";
import { cleanPortalUrl, resolveAccessToken, savedPortalUrl } from "./auth.mjs";
import { CHANGELOG_FILE, parseChangelog, readUnreleasedNotes } from "./changelog.mjs";
import { assertBinaryInstallation } from "./binary-installation.mjs";
import { hostedCliCommand } from "./executable.mjs";
import { isLineagePath } from "./offshoot-contract.mjs";
import { findWorkspaceSite, isLocalAppPath } from "./workspace-site.mjs";
import { isPublicationId, publicationCheckCommand, reportPublishedSite, runSiteCommand, requestSiteContent, siteFollowCommand, terminalText } from "./hosted-site.mjs";

export const HOST_API_VERSION = 1;
export const SESSION_FILE = ".timds/session.json";
const PENDING_START_FILE = ".timds/start.json";
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_SNAPSHOT_BYTES = 50 * 1024 * 1024;
const MAX_CHANGESET_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 4000;
const MAX_TOUCHED_PATHS = 400;
const HOST_RETRY_WINDOW_MS = 5 * 60 * 1000;
const HOST_RETRY_ATTEMPTS = 6;
const SESSION_BUSY_MESSAGE = "This session is busy; retry when its current operation finishes";
const retryClock = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
const NO_HOST = "No TimDS host configured. Run timds auth login --portal-url https://YOUR-HOST --oauth, or pass --portal-url URL to timds start.";
const JOIN_NEEDS_EMPTY = "Join requires an empty --root destination; this folder already has files. Pass --root ./NEW-FOLDER.";
const JOIN_OTHER_SESSION = "Choose an empty --root for a different session; this workspace already holds another one. Pass --root ./NEW-FOLDER.";
const RESERVED = new Set([".git", ".github", "node_modules", "dist", ".env", ".env.server"]);

export function hostedPath(value) {
  if (typeof value !== "string" || !value || value.includes("\\") || /[\x00-\x1f\x7f]/.test(value) || path.posix.isAbsolute(value) || /^[A-Za-z]:/.test(value)) throw new Error("Invalid session file path");
  const parts = value.split("/");
  if (isLocalAppPath(value) || parts.some((part) => !part || part === "." || part === ".." || RESERVED.has(part.toLowerCase()) || (part.toLowerCase().startsWith(".env.") && part.toLowerCase() !== ".env.example")) || /^\.timds\/(?:session|auth|start)(?:[./]|$)/i.test(value) || /\.(?:pem|key|p12|pfx)$/i.test(value)) throw new Error(`Unsafe session file path: ${value}`);
  return value;
}

export function normalizeProvider(value, invalid) {
  if (value === undefined || value === null) return null;
  const provider = typeof value === "string" ? { kind: value } : value;
  const fail = invalid ?? (message => new Error(message));
  if (!provider || !["local", "git", "hosted"].includes(provider.kind)) throw fail("timds.json provider.kind must be local, git, or hosted", "kind");
  if (provider.kind !== "hosted") return { kind: provider.kind };
  if (!provider.url) throw fail(NO_HOST, "url");
  try { return { kind: "hosted", url: cleanPortalUrl(provider.url), apiVersion: HOST_API_VERSION }; }
  catch (error) { throw invalid ? invalid(error.message, "url") : error; }
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

/** A Studio invite link names both the session and the host that owns it. */
export function sessionReference(value) {
  if (!/^https?:\/\//i.test(String(value || ""))) return { sessionId: value };
  let url;
  try { url = new URL(value); } catch { throw new Error("That Studio link is not a valid URL"); }
  const sessionId = new URLSearchParams(url.hash.slice(1)).get("session") || url.searchParams.get("session");
  if (!sessionId) throw new Error("That Studio link names no session; copy the link from the session's Invite dialog.");
  return { sessionId, portalUrl: cleanPortalUrl(url.href) };
}

export async function findHostedRoot(start = process.cwd()) {
  let current = path.resolve(start);
  while (true) {
    if (await readJson(path.join(current, SESSION_FILE))) return current;
    if (await readJson(path.join(current, "timds.json"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(start);
    current = parent;
  }
}

export async function workspaceProvider(root) {
  const selected = await findHostedRoot(root);
  const manifest = await readJson(path.join(selected, "timds.json"));
  const state = await readJson(path.join(selected, SESSION_FILE));
  // An open session records the host it was started on. timds.json is source
  // content stamped when the system was created, so it can name an origin the
  // host has since moved away from.
  return normalizeProvider(state?.provider || manifest?.provider);
}

function validateAutoPublish(autoPublish) {
  if (autoPublish !== undefined && typeof autoPublish !== "boolean") throw new Error("autoPublish must be true or false when supplied.");
}

// Older hosts can ignore includeSubmissions. Keep the same small response
// for both clients even when histories and review diffs arrive on the wire.
function briefActiveWork({ apiVersion, sourceId, canPublish, sessions, drafts = [] }) {
  const summary = ({ id, systemId, kind, name, status, draftSessionId, ownerPrincipalId, baseRevision,
    lastActivityAt, currentSubmissionId, reviewState, runner, queueLength, members, claims }) => ({
    id, systemId, kind, name, status, draftSessionId, ownerPrincipalId, baseRevision,
    lastActivityAt, currentSubmissionId, reviewState, runner: runner && { state: runner.state }, queueLength,
    members: members?.map(({ principalId, name, type, role }) => ({ principalId, name, type, role })),
    claims: claims?.map(({ id, principalId, name, kind, patterns, note, expiresAt }) => ({ id, principalId, name, kind, patterns, note, expiresAt })),
  });
  return { apiVersion, sourceId, canPublish, sessions: sessions.map(summary), drafts: drafts.map(summary) };
}

// Only a fixed receipt leaves a company write, even if the host echoes the key.
function companyReceipt(status, payload, { url, remove }) {
  if (status !== 200) {
    const reason = {
      400: "invalid company connection", 403: "company connection refused", 404: "company connection unavailable for this agent or host",
      409: "company connection conflicts with existing settings. Check timds agent tools before retrying",
    }[status] ?? "company connection failed";
    throw Object.assign(new Error(`TimDS host returned ${status}: ${reason}`), { status });
  }
  const mismatch = new Error("The host did not confirm the company connection change.");
  if (payload?.apiVersion !== HOST_API_VERSION || !Array.isArray(payload.keys) || !Array.isArray(payload.servers)) throw mismatch;
  const keys = payload.keys.filter(key => key?.name === "company");
  const servers = payload.servers.filter(server => server?.name === "company" || server?.key === "company");
  const [server] = servers;
  if (remove) {
    if (keys.length || servers.length) throw mismatch;
  } else if (keys.length !== 1 || servers.length !== 1 || server.name !== "company" || server.key !== "company" ||
    server.url !== url || !Array.isArray(server.tools) || server.tools.length !== 1 || server.tools[0] !== "call") throw mismatch;
  return { apiVersion: HOST_API_VERSION, configured: !remove };
}

export function createHostProvider({ url, token, resolveToken, fetchImpl = fetch, retryClock: clock = retryClock }) {
  const origin = cleanPortalUrl(url);
  if (!token && !resolveToken) throw new Error("A TimDS token is required; run timds login or set TIMDS_ACCESS_TOKEN.");
  async function request(method, suffix, body, resource = 'sessions', { signal, versionInHeader = false, contentPrincipal, agentKeyName, agentCompany } = {}) {
    // Update and both submit routes recover a completed request by its original
    // change set. Serialize once: a retry must never reread or append local edits.
    const recoverable = method === "POST" && resource === "sessions" && /\/(?:update|submit|submit-with-options)$/.test(suffix);
    const deadline = clock.now() + HOST_RETRY_WINDOW_MS;
    let authRetried = false;
    const requestOptions = {
      method, redirect: "error",
      headers: { Accept: "application/json", "Content-Type": "application/json", "X-TimDS-API-Version": String(HOST_API_VERSION) },
      ...(body ? { body: JSON.stringify({ ...body, apiVersion: HOST_API_VERSION }) } : {}),
    };
    for (let attempt = 1; ; attempt++) {
      const accessToken = resolveToken ? await (signal ? resolveToken({ signal }) : resolveToken()) : token;
      signal?.throwIfAborted();
      if (!accessToken) throw new Error("A TimDS token is required; run timds login or set TIMDS_ACCESS_TOKEN.");
      const response = await fetchImpl(`${origin}/api/timds/${resource}${suffix}`, {
        ...requestOptions,
        headers: { ...requestOptions.headers, ...(contentPrincipal ? { "X-TimDS-Content-Principal": contentPrincipal } : {}), Authorization: `Bearer ${accessToken}` },
        ...(recoverable ? { signal: AbortSignal.timeout(Math.max(1, deadline - clock.now())) } : signal ? { signal } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401 && resolveToken && !authRetried) {
        authRetried = true;
        // Auth rejected this request. Reuse its exact serialized payload only
        // after the locked credential resolver supplies a different bearer.
        const refreshed = await resolveToken({ rejectedToken: accessToken, ...(signal ? { signal } : {}) });
        if (refreshed && refreshed !== accessToken) continue;
      }
      // A host that echoes its input on success or failure must never print a key.
      if (agentCompany) return companyReceipt(response.status, payload, body);
      if (agentKeyName !== undefined) {
        if (!response.ok) {
          const reason = { 400: "invalid agent key request", 403: "agent key write refused", 404: "agent key route unavailable",
            409: "agent key change conflicts with current state", 503: "agent key storage unavailable" }[response.status] ?? "agent key request failed";
          throw Object.assign(new Error(`TimDS host returned ${response.status}: ${reason}`), { status: response.status });
        }
        if (payload?.apiVersion !== HOST_API_VERSION || !Array.isArray(payload.keys) || !payload.keys.some(key => key?.name === agentKeyName)) {
          throw new Error("The host did not confirm the agent key was set.");
        }
        return { apiVersion: HOST_API_VERSION, configured: true };
      }
      const siteSecrets = suffix.endsWith("/site/secrets");
      const conflict = !siteSecrets && response.status === 409 && Array.isArray(payload.conflicts);
      const busy = response.status === 409 && !conflict && (payload.code === "operation_busy" || payload.error === SESSION_BUSY_MESSAGE);
      if (recoverable && attempt < HOST_RETRY_ATTEMPTS && ([502, 524].includes(response.status) || busy)) {
        const delay = Math.min(2000 * 2 ** (attempt - 1), 30_000);
        if (clock.now() + delay < deadline) { await clock.sleep(delay); continue; }
      }
      if (!response.ok && !conflict) {
        const error = new Error(`TimDS host returned ${response.status}: ${String(siteSecrets ? "site secret request failed" : payload.error || "request failed")}`);
        error.status = response.status;
        if (!siteSecrets) error.details = payload;
        throw error;
      }
      // Session diagnostics v1 identifies its response only in the header.
      if (versionInHeader && payload.apiVersion === undefined && typeof payload.state === "string" && response.headers.get("X-TimDS-API-Version") === String(HOST_API_VERSION)) {
        return { ...payload, apiVersion: HOST_API_VERSION };
      }
      if (payload.apiVersion !== HOST_API_VERSION) throw new Error("Unsupported TimDS host API version; update the CLI and host together.");
      return payload;
    }
  }
  const outsideName = name => {
    if (typeof name !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(name)) throw new Error("Invalid agent server or key name.");
    return name;
  };
  const toolsPath = (id, key) => `/${encodeURIComponent(id)}/agents/${outsideName(key)}/tools`;
  const siteSecretsPath = (id) => `/${encodeURIComponent(id)}/site/secrets`;
  const sitePath = (id) => `/${encodeURIComponent(id)}/site`;
  const siteContactPath = (id, operation) => `/${encodeURIComponent(id)}/site/contact/${operation}`;
  const sessionPath = (id) => `/${encodeURIComponent(id)}`;
  const webmasterPath = id => `/${encodeURIComponent(id)}/webmaster`;
  const memoryPath = id => {
    if (blankTarget(id) || [".", ".."].includes(id)) throw new Error("Provide a design system for team memory.");
    return `/${encodeURIComponent(id)}/team-memory`;
  };
  return {
    me: () => request("GET", "", undefined, 'me'),
    systems: () => request("GET", "", undefined, 'design-systems'),
    source: (id, options) => request("GET", sessionPath(id), undefined, "design-systems", options),
    site: (id, options) => request("GET", sitePath(id), undefined, "sources", options),
    siteContent: (id, options) => requestSiteContent(request, id, options),
    retrySite: (id, input) => request("POST", `${sitePath(id)}/retry`, input, "sources"),
    siteSecrets: (id) => request("GET", siteSecretsPath(id), undefined, "sources"),
    changeSiteSecret: (id, input) => request("POST", siteSecretsPath(id), input, "sources"),
    siteWebhook: (id) => request("GET", siteContactPath(id, "webhook"), undefined, "sources"),
    changeSiteWebhook: (id, input) => request("POST", siteContactPath(id, "webhook"), input, "sources"),
    siteContactStatus: (id) => request("GET", siteContactPath(id, "status"), undefined, "sources"),
    redriveSiteContact: (id, job) => request("POST", siteContactPath(id, "redrive"), { job }, "sources"),
    consumers: (id) => request("GET", `/${encodeURIComponent(id)}/consumers`, undefined, 'sources'),
    registerConsumer: (id, input) => request("POST", `/${encodeURIComponent(id)}/consumers`, input, 'sources'),
    consumer: (id, consumerId) => request("GET", `/${encodeURIComponent(id)}/consumers/${encodeURIComponent(consumerId)}`, undefined, 'sources'),
    consumerUpdates: (id, consumerId) => request("GET", `/${encodeURIComponent(id)}/consumers/${encodeURIComponent(consumerId)}/updates`, undefined, 'sources'),
    consumerUpdate: (id, consumerId, label) => request("GET", `/${encodeURIComponent(id)}/consumers/${encodeURIComponent(consumerId)}/updates/${encodeURIComponent(label)}`, undefined, 'sources'),
    consumerInstall: (consumerId) => request("GET", `/app/install?consumerId=${encodeURIComponent(consumerId)}`, undefined, 'github'),
    releaseSource: (id, version = 'latest') => request("GET", `/${encodeURIComponent(id)}/releases/${encodeURIComponent(version)}/source`, undefined, 'design-systems'),
    principals: (id) => request("GET", `/${encodeURIComponent(id)}/principals`, undefined, 'design-systems'),
    rollback: (id, input) => request("POST", `/${encodeURIComponent(id)}/rollback`, input, 'design-systems'),
    async activeWork(id, { brief = false } = {}) {
      const work = await request("GET", `/${encodeURIComponent(id)}/active-work${brief ? "?includeSubmissions=false" : ""}`, undefined, 'design-systems');
      return brief ? briefActiveWork(work) : work;
    },
    submissions: (id) => request("GET", `/${encodeURIComponent(id)}/submissions?current=true`, undefined, 'design-systems'),
    claim: (id, input) => request("POST", `${sessionPath(id)}/claims`, input),
    join: (id, input = {}) => request("POST", `${sessionPath(id)}/join`, input),
    draftCreate: (id, input) => request("POST", `/${encodeURIComponent(id)}/drafts`, input, 'design-systems'),
    draftList: (id) => request("GET", `/${encodeURIComponent(id)}/drafts`, undefined, 'design-systems'),
    draftClose: (id, ref) => request("POST", `/${encodeURIComponent(id)}/drafts/${encodeURIComponent(ref)}/close`, {}, 'design-systems'),
    draftSnapshot: (id, ref) => request("GET", `/${encodeURIComponent(id)}/drafts/${encodeURIComponent(ref)}/snapshot`, undefined, 'design-systems'),
    agentFleet: limit => request("GET", limit === undefined ? "" : `?limit=${encodeURIComponent(limit)}`, undefined, "agents"),
    agentTools: (id, key) => request("GET", toolsPath(id, key), undefined, "design-systems"),
    setAgentServers: (id, key, servers) => request("POST", toolsPath(id, key) + "/servers", { servers }, "design-systems"),
    changeAgentCompany: async (id, key, input) => {
      const { url, value, remove } = input ?? {};
      const endpoint = typeof url === "string" && URL.canParse(url) && new URL(url);
      if (!endpoint || endpoint.href !== url || endpoint.protocol !== "https:" || !endpoint.hostname.includes(".") ||
        endpoint.username || endpoint.password || endpoint.port || /[?#]/.test(url)) {
        throw new Error("Provide a canonical public HTTPS company URL without credentials, port, query or fragment.");
      }
      if (remove === true ? value !== undefined : remove !== undefined || typeof value !== "string" || !/^[!-~]{1,4096}$/.test(value)) {
        throw new Error("Provide a company agent key of 1 to 4096 visible ASCII characters, or request removal.");
      }
      return request("POST", toolsPath(id, key) + "/company", remove ? { url, remove } : { url, value }, "design-systems", { agentCompany: true });
    },
    setAgentGateway: (id, key, gateway) => request("POST", toolsPath(id, key) + "/gateway", { gateway }, "design-systems"),
    setAgentKey: (id, key, name, value) => request("POST", toolsPath(id, key) + "/keys/" + outsideName(name), { value }, "design-systems", { agentKeyName: name }),
    removeAgentKey: (id, key, name) => request("POST", toolsPath(id, key) + "/keys/" + outsideName(name) + "/deletion", {}, "design-systems"),
    listAgentTools: (id, key, server) => request("GET", toolsPath(id, key) + "/servers/" + outsideName(server) + "/tools", undefined, "design-systems"),
    callAgentTool: (id, key, server, tool, args) => request("POST", toolsPath(id, key) + "/servers/" + outsideName(server) + "/call", { tool, arguments: args }, "design-systems"),
    agentInbox: () => request("GET", "", undefined, "agent-inbox"),
    agents: (id) => request("GET", `/${encodeURIComponent(id)}/agents`, undefined, 'design-systems'),
    agentDecisions: async (systemId, { all = false, key, ...filters } = {}) => {
      if (key !== undefined) throw new Error("Decisions span agents. Omit agent.key.");
      if (all === true ? systemId !== undefined : all !== false || typeof systemId !== "string" || !systemId.trim() || [".", ".."].includes(systemId)) {
        throw new Error("Select a design system or use all: true, never both.");
      }
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (!["to", "status", "id", "initiativeId", "limit", "cursor"].includes(name)) throw new Error("Invalid decision filter.");
        if (value !== undefined) query.set(name, value);
      }
      const suffix = query.size ? `?${query}` : "";
      const page = all ? await request("GET", suffix, undefined, "decisions")
        : await request("GET", `/${encodeURIComponent(systemId)}/decisions${suffix}`, undefined, "design-systems");
      if (!Array.isArray(page.items) || (page.nextCursor !== null && (typeof page.nextCursor !== "string" || !page.nextCursor || page.nextCursor === filters.cursor))
        || (page.incomplete !== undefined && page.incomplete !== true)) throw new Error("The host returned an invalid decision page.");
      return page;
    },
    agentInitiatives: async (id, offset = 0) => {
      if (!Number.isInteger(offset) || offset < 0 || offset > 999999999) throw new Error("Invalid initiative offset.");
      const path = `/${encodeURIComponent(id)}/initiatives` + (offset ? `?offset=${offset}` : "");
      const { items, total } = await request("GET", path, undefined, "design-systems");
      if (!Array.isArray(items) || !Number.isSafeInteger(total) || total < 0) throw new Error("The host returned an invalid initiative list.");
      return { items, total, offset };
    },
    agentMemory: async (id, filters = {}) => {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters)) {
        if (!["kind", "q", "before"].includes(name)) throw new Error("Invalid memory filter.");
        if (value !== undefined) query.set(name, value);
      }
      const page = await request("GET", memoryPath(id) + (query.size ? `?${query}` : ""), undefined, "design-systems");
      const last = Array.isArray(page.items) && page.items.at(-1)?.id;
      if (!Array.isArray(page.items) || typeof page.hasMore !== "boolean" || (page.unresolved !== undefined && !Array.isArray(page.unresolved))
        || (page.hasMore && (!Number.isSafeInteger(last) || last < 1 || last >= (filters.before ?? Infinity)))) throw new Error("The host returned an invalid memory page.");
      return page;
    },
    changeAgentMemory: async (systemId, input) => {
      const fields = input?.action === "add" ? ["body", "operationId"]
        : input?.action === "share" ? ["agentId", "eventSeq", "operationId"]
        : input?.action === "withdraw" ? ["id"] : null;
      if (!fields || Object.keys(input).some(key => key !== "action" && !fields.includes(key))
        || (input.action !== "withdraw" && !uuid.test(input.operationId))) throw new Error("Invalid team memory change.");
      const { apiVersion, sourceId, id } = await request("POST", memoryPath(systemId), input, "design-systems");
      if (!Number.isSafeInteger(id) || id < 1 || (input.action === "withdraw" && id !== input.id)) throw new Error("The host did not confirm the memory change.");
      return { apiVersion, sourceId, id };
    },
    webmaster: id => request("GET", webmasterPath(id), undefined, "design-systems"),
    configureWebmaster: async (id, input) => {
      checkWebmasterCommand(input);
      return request("POST", webmasterPath(id), input, "design-systems");
    },
    createAgent: async (id, input) => {
      const result = await request("POST", `/${encodeURIComponent(id)}/agents`, input, 'design-systems');
      if (input.role === "client" && result.agent?.role !== "client") throw new Error("The host did not confirm the client role. Check the agent list before resuming anyone.");
      return result;
    },
    saveWorkstream: (id, key, input) => {
      checkAgentKey(key);
      return request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/workstream`, input, "design-systems");
    },
    retireWorkstream: (id, key) => {
      checkAgentKey(key);
      return request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/retirement`, {}, "design-systems");
    },
    deleteAgent: (id, key) => request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/deletion`, {}, 'design-systems'),
    agentStatus: (id, key) => request("GET", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}`, undefined, 'design-systems'),
    agentEvents: (id, key, { after = 0, limit } = {}) => request("GET", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/events?after=${encodeURIComponent(after)}${limit === undefined ? "" : `&limit=${encodeURIComponent(limit)}`}`, undefined, 'design-systems'),
    appendAgentEvent: async (id, key, input) => {
      checkAgentKey(key);
      const approval = input?.outcome !== undefined;
      const messagesId = input?.messagesId;
      if (messagesId !== undefined && (typeof messagesId !== "string" || !uuid.test(messagesId) || approval ||
          !["note", "answer", "sent"].includes(input.kind))) {
        throw new Error("Provide the current Messages connection ID only for a relay note, answer or receipt.");
      }
      if (approval && [url, id, key].some(blankTarget)) throw new Error("An approval target cannot be blank.");
      // Compare the receipt with the values sent, even if the caller reuses its input.
      const eventId = input?.eventId;
      const askSeq = input?.refs?.askSeq;
      if (approval && (typeof eventId !== "string" || !uuid.test(eventId))) {
        throw new Error("Provide a UUID as eventId and reuse it for an identical approval retry.");
      }
      if (approval && (input.outcome !== "approved" || input.kind !== "answer" || input.voice !== undefined ||
          typeof input.body !== "string" || !input.body.trim() || !Number.isSafeInteger(askSeq) || askSeq < 1)) {
        throw new Error("Approval requires a direct answer with text, the private question sequence and no voice.");
      }
      const result = await request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/events`, input, 'design-systems');
      const event = result.event;
      if (messagesId !== undefined && event?.data?.messagesId !== messagesId) {
        throw new Error("The host did not confirm the Messages connection. Check the event before retrying.");
      }
      if (approval && (event?.kind !== "answer" || event.writer !== "owner" || event.id !== eventId.toLowerCase() ||
          event.refs?.askSeq !== askSeq || event.data?.outcome !== "approved" || event.data.voice !== undefined)) {
        throw new Error("The host did not confirm approval. Check the decision before retrying.");
      }
      return result;
    },
    redactAgentEvent: (id, key, seq) => request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/events/${encodeURIComponent(seq)}/redaction`, {}, 'design-systems'),
    renameAgent: (id, key, input) => request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/name`, input, 'design-systems'),
    agentSnapshot: (id, key) => request("GET", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/snapshot`, undefined, 'design-systems'),
    setAgentSpecies: (id, key, species) => request("POST", `/${encodeURIComponent(id)}/agents/${encodeURIComponent(key)}/species`, { species }, 'design-systems'),
    agentTree: () => request("GET", "", undefined, "agent-tree"),
    agentTreeVersion: version => request("GET", `/${encodeURIComponent(checkTreeVersion(version))}`, undefined, "agent-tree"),
    publishAgentTree: input => request("POST", "", input, "agent-tree"),
    activateAgentTree: (version, expectedCurrent) => request("POST", `/${encodeURIComponent(checkTreeVersion(version))}/activate`, { expectedCurrent }, "agent-tree"),
    agentSettings: () => agentSettingsRequest(request),
    updateAgentSettings: (changes) => agentSettingsRequest(request, changes ?? {}),
    streamEvents: (id, { after = 0, limit } = {}) => request("GET", `/${encodeURIComponent(id)}/stream?after=${encodeURIComponent(after)}${limit === undefined ? "" : `&limit=${encodeURIComponent(limit)}`}`, undefined, 'design-systems'),
    streamSenders: (id) => request("GET", `/${encodeURIComponent(id)}/stream/senders`, undefined, 'design-systems'),
    createStreamSender: (id, input) => request("POST", `/${encodeURIComponent(id)}/stream/senders`, input, 'design-systems'),
    deleteStreamSender: (id, key) => request("POST", `/${encodeURIComponent(id)}/stream/senders/${encodeURIComponent(key)}/deletion`, {}, 'design-systems'),
    start: (input) => request("POST", "", input),
    pull: (id) => request("GET", sessionPath(id)),
    async submit(id, input) {
      validateAutoPublish(input.autoPublish);
      // Older hosts ignore unknown fields on /submit. A review-only choice
      // must never reach that route, including during retries.
      if (input.autoPublish === undefined) return request("POST", `${sessionPath(id)}/submit`, input);
      try { return await request("POST", `${sessionPath(id)}/submit-with-options`, input); }
      catch (error) {
        if (error.status === 404 && error.details?.error === "Route not found") {
          error.message = "This host does not support a publication choice on submit. Keep the choice when retrying after a host update.";
        }
        throw error;
      }
    },
    update: (id, input) => request("POST", `${sessionPath(id)}/update`, input),
    status: (id) => request("GET", `${sessionPath(id)}/status`),
    diagnostics: (id) => request("GET", `${sessionPath(id)}/diagnostics`, undefined, "sessions", { versionInHeader: true }),
    history: (id) => request("GET", `${sessionPath(id)}/history`),
    close: (id) => request("POST", `${sessionPath(id)}/close`, {}),
    publish: (id, input) => request("POST", `${sessionPath(id)}/publish`, input, 'submissions'),
    publication: (id) => request("GET", sessionPath(id), undefined, 'publications'),
  };
}

function decodeFiles(files) {
  if (!Array.isArray(files) || files.length > MAX_FILES) throw new Error("TimDS host returned an invalid file snapshot");
  const decoded = new Map();
  const portablePaths = new Set();
  let total = 0;
  for (const file of files) {
    const name = hostedPath(file.path);
    const portablePath = name.normalize("NFC").toLowerCase();
    if (portablePaths.has(portablePath)) throw new Error(`Session paths collide on this filesystem: ${name}`);
    portablePaths.add(portablePath);
    if (decoded.has(name) || file.encoding !== "base64" || typeof file.content !== "string" || file.content.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw new Error(`Invalid session file: ${name}`);
    const bytes = Buffer.from(file.content, "base64");
    if (bytes.toString("base64") !== file.content) throw new Error(`Invalid session file encoding: ${name}`);
    bytes.mode = file.mode || "100644";
    if (!["100644", "100755", "120000"].includes(bytes.mode)) throw new Error(`Invalid session file mode: ${name}`);
    if (bytes.mode === "120000") safeLinkTarget(name, bytes.toString("utf8"));
    total += bytes.length;
    if (bytes.length > MAX_FILE_BYTES || total > MAX_SNAPSHOT_BYTES) throw new Error("Session snapshot exceeds the supported file size");
    decoded.set(name, bytes);
  }
  for (const name of decoded.keys()) {
    const parts = name.split("/");
    while (parts.length > 1) { parts.pop(); if (portablePaths.has(parts.join("/").normalize("NFC").toLowerCase())) throw new Error(`Conflicting session file path: ${name}`); }
  }
  validateLinks(decoded);
  return decoded;
}

function safeLinkTarget(name, target) {
  if (!target || target.includes("\0") || target.includes("\\") || path.posix.isAbsolute(target) || /^[A-Za-z]:/.test(target)) throw new Error(`Unsafe session symlink: ${name}`);
  const segments = target.split("/");
  if (segments.includes(".") || segments.includes("") || segments.findIndex((part) => part !== "..") < segments.lastIndexOf("..")) throw new Error(`Unsafe session symlink: ${name}`);
  if (name.toLowerCase() === ".timds") throw new Error("Session metadata directory cannot be a symlink");
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(name), target));
  hostedPath(resolved);
  return resolved;
}

function validateLinks(files) {
  for (const [name, bytes] of files) if (bytes.mode === "120000") resolveSnapshotPath(files, name);
}

function resolveSnapshotPath(files, name) {
  let target = name;
  const visited = new Set();
  while (true) {
    const parts = target.split("/");
    let linked = false;
    for (let index = 1; index <= parts.length; index++) {
      const candidate = parts.slice(0, index).join("/");
      const entry = files.get(candidate);
      if (entry?.mode !== "120000") continue;
      if (visited.has(candidate)) throw new Error(`Cyclic session symlink: ${name}`);
      visited.add(candidate);
      target = path.posix.join(safeLinkTarget(candidate, entry.toString("utf8")), ...parts.slice(index));
      hostedPath(target);
      linked = true;
      break;
    }
    if (!linked) return target;
  }
}

function encodeFiles(files) { return [...files].sort(([a], [b]) => a.localeCompare(b)).map(([name, bytes]) => ({ path: name, encoding: "base64", content: bytes.toString("base64"), mode: bytes.mode || "100644" })); }
function same(a, b) { return a === undefined ? b === undefined : b !== undefined && a.equals(b) && (a.mode || "100644") === (b.mode || "100644"); }

async function safeDestination(root, name, allowFinalLink = false, removing = new Set()) {
  hostedPath(name);
  let current = root;
  for (const segment of ["", ...name.split("/")]) {
    current = segment ? path.join(current, segment) : current;
    if (removing.has(path.relative(root, current).split(path.sep).join("/"))) break;
    try { const info = await fs.lstat(current); if (info.isSymbolicLink() && !(allowFinalLink && current === path.join(root, name))) throw new Error(`Session paths cannot traverse symbolic links: ${name}`); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  return path.join(root, name);
}

async function ignoredMatcher(root) {
  const rules = [];
  async function walk(directory, prefix = "") {
    let entries;
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch (error) { if (error.code === "ENOENT") return; throw error; }
    const file = entries.find((entry) => entry.name === ".gitignore" && entry.isFile());
    if (file) rules.push({ prefix, matcher: ignore().add(await fs.readFile(path.join(directory, file.name), "utf8")) });
    for (const entry of entries) {
      if (!entry.isDirectory() || [".git", "node_modules", "dist", ".timds", "media-local", "video-local"].includes(entry.name)) continue;
      const name = `${prefix}${entry.name}/`;
      if (!isLocalAppPath(name)) await walk(path.join(directory, entry.name), name);
    }
  }
  await walk(root);
  return (name) => {
    let ignored = false;
    for (const rule of rules) {
      if (!name.startsWith(rule.prefix) || name === rule.prefix) continue;
      const result = rule.matcher.test(name.slice(rule.prefix.length));
      if (result.ignored) ignored = true;
      if (result.unignored) ignored = false;
    }
    return ignored;
  };
}

export async function sessionIgnoredMatcher(root) {
  const state = await readJson(path.join(root, SESSION_FILE));
  const manifest = await readJson(path.join(root, "timds.json"));
  if (!state && normalizeProvider(manifest?.provider)?.kind !== "hosted") return () => false;
  const tracked = new Set((state?.files || []).map((file) => file.path));
  const ignored = await ignoredMatcher(root);
  return (name) => isLocalAppPath(name) || (!tracked.has(name) && ignored(name));
}

async function localFiles(root, base) {
  const files = new Map();
  const ignored = await ignoredMatcher(root);
  async function walk(directory, prefix = "") {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const name = `${prefix}${entry.name}`;
      if (isLocalAppPath(name)) continue;
      if (name === SESSION_FILE || RESERVED.has(entry.name.toLowerCase()) || /\.(?:pem|key|p12|pfx)$/i.test(entry.name) || entry.name.toLowerCase().startsWith(".env.") && entry.name.toLowerCase() !== ".env.example") continue;
      if (entry.isSymbolicLink()) {
        if (ignored(name) && !base.has(name)) continue;
        await safeDestination(root, name, true);
        const bytes = Buffer.from(await fs.readlink(path.join(directory, entry.name)));
        safeLinkTarget(name, bytes.toString("utf8"));
        bytes.mode = "120000";
        files.set(name, bytes);
        continue;
      }
      if (entry.isDirectory()) {
        if (ignored(`${name}/`) && ![...base.keys()].some((key) => key.startsWith(`${name}/`))) continue;
        await walk(path.join(directory, entry.name), `${name}/`);
      } else if (entry.isFile()) {
        if (ignored(name) && !base.has(name)) continue; // Same tracked-file exception as consumer gitIgnoredPaths.
        const destination = await safeDestination(root, name);
        const info = await fs.stat(destination);
        if (info.size > MAX_FILE_BYTES) throw new Error(`Session file exceeds 10 MiB: ${name}`);
        const bytes = await fs.readFile(destination);
        bytes.mode = info.mode & 0o111 ? "100755" : "100644";
        files.set(name, bytes);
      }
    }
  }
  await walk(root);
  validateLinks(files);
  if (files.size > MAX_FILES || [...files.values()].reduce((total, bytes) => total + bytes.length, 0) > MAX_SNAPSHOT_BYTES) throw new Error("Session snapshot exceeds 4000 files or 50 MiB");
  return files;
}

export async function sessionChanges(root, state, note) {
  const base = decodeFiles(state.files);
  const files = await localFiles(root, base);
  return { files, changes: changesBetween(base, files, state.session, note) };
}

function changesBetween(base, files, session, note) {
  const grouped = files.has(".timds/contract-layout.json");
  const changed = new Map([...files].filter(([name, bytes]) => !(grouped && ["tokens.json", "media.json"].includes(name)) && !same(base.get(name), bytes)));
  // A session may receive the immutable ancestry in its source snapshot, but
  // only shoot/feed/sever or host provisioning may change that record.
  // Case aliases reach the same record on case-insensitive filesystems.
  const lineagePaths = new Set([...base.keys(), ...files.keys()].filter(isLineagePath));
  if ([...lineagePaths].some(name => !same(base.get(name), files.get(name)))) throw new Error('.timds/parent.json is protected lineage; sessions cannot create, edit or delete it');
  if ([...changed.values()].reduce((total, bytes) => total + bytes.length, 0) > MAX_CHANGESET_BYTES) throw new Error("Change set exceeds 10 MiB; upload media to the asset store");
  return { baseRevision: session.baseRevision, lastUpdateHash: session.lastUpdateHash ?? session.baseRevision, changedFiles: encodeFiles(changed), deletedPaths: [...base.keys()].filter((name) => !files.has(name)).sort(), ...(note ? { note } : {}) };
}

async function writeState(root, state) {
  // Metadata never carries a token. Refuse a linked metadata directory before writing.
  await safeDestination(root, ".timds/session-check");
  await fs.mkdir(path.join(root, ".timds"), { recursive: true });
  const destination = path.join(root, SESSION_FILE);
  try { if ((await fs.lstat(destination)).isSymbolicLink()) throw new Error("Session metadata cannot be a symbolic link"); } catch (error) { if (error.code !== "ENOENT") throw error; }
  // The paths this workspace has sent stay with the session across every
  // rewrite of its state: a host answer replaces the files, never that list.
  const previous = state.touched === undefined ? await readJson(destination).catch(() => null) : null;
  const touched = state.touched ?? (previous?.session?.id === state.session?.id ? previous.touched : undefined);
  await fs.writeFile(destination, `${JSON.stringify(Array.isArray(touched) && touched.length ? { ...state, touched } : state, null, 2)}\n`, { mode: 0o600 });
}

function changedPaths(changes) { return [...changes.changedFiles.map((file) => file.path), ...changes.deletedPaths]; }

/**
 * The paths this workspace has worked on in its session: everything it sent
 * with update or submit, plus its unsent edits. Preview links name the pages
 * these paths show (preview-links.mjs). Local metadata only; never sent.
 */
export async function sessionWorkPaths(root) {
  const state = await readJson(path.join(root, SESSION_FILE));
  if (!state?.session || !Array.isArray(state.files)) return [];
  const touched = Array.isArray(state.touched) ? state.touched : [];
  // An edit the session would refuse (protected lineage, an oversized change
  // set) is update's to report; what was already sent still counts.
  const unsent = await sessionChanges(root, state).then(({ changes }) => changedPaths(changes), () => []);
  return [...new Set([...touched, ...unsent])];
}

function validateSession(session) {
  if (!session || typeof session.id !== "string" || !session.id || typeof session.baseRevision !== "string" || !session.baseRevision) throw new Error("TimDS host returned an invalid session");
  return session;
}

async function applySnapshot(root, snapshot, previous, provider, { sent, baseline = snapshot.files } = {}) {
  const session = validateSession(snapshot.session);
  const remote = decodeFiles(snapshot.files);
  try {
    return await syncWorkspace(root, snapshot, previous, provider, { sent, baseline, session, remote });
  } catch (error) {
    // The host has already accepted this write. Preserve the receipt even
    // when a later filesystem change makes local synchronization unsafe.
    if (!sent || snapshot.stale) throw error;
    return { ...snapshot, applied: false, localSyncError: error.message };
  }
}

async function syncWorkspace(root, snapshot, previous, provider, { sent, baseline, session, remote }) {
  // For a write the common ancestor is what we sent. Only a later edit can
  // conflict with the host's merge. Include new tracked paths even if ignored.
  const base = sent ?? (previous ? decodeFiles(previous.files) : new Map());
  // An unchanged response needs no disk writes or second workspace scan.
  const unchanged = sent && remote.size === sent.size && [...sent].every(([name, bytes]) => same(bytes, remote.get(name)));
  let local = base;
  if (previous && !unchanged) local = await localFiles(root, sent ? new Set([...base.keys(), ...remote.keys()]) : base);
  const conflicts = new Map((snapshot.conflicts || []).map(value => [typeof value === "string" ? value : `${value.path}#${value.key || ""}`, value]));
  const writes = [];
  for (const name of new Set([...base.keys(), ...remote.keys(), ...local.keys()])) {
    const before = base.get(name), ours = local.get(name), theirs = remote.get(name);
    if (same(ours, theirs)) continue;
    if (same(ours, before)) writes.push([name, theirs]);
    else if (!same(theirs, before)) conflicts.set(name, sent ? name : { path: name, base: before?.toString("utf8") ?? null, mine: ours?.toString("utf8") ?? null, theirs: theirs?.toString("utf8") ?? null });
  }
  // A local collision is not a rejected host operation. Keep its receipt and
  // the original workspace baseline so a later save cannot undo remote edits.
  const localConflict = paths => ({ ...snapshot, localConflicts: paths, applied: false });
  if (sent && conflicts.size) return localConflict([...conflicts.keys()]);
  if (conflicts.size) return { ...snapshot, conflicts: [...conflicts.values()], applied: false };
  // Validate the complete transition before changing any file. Never remove an
  // untracked file to make room for a directory/file shape change.
  const removing = new Set(writes.filter(([, bytes]) => bytes === undefined).map(([name]) => name));
  const emptyDirectories = [];
  async function removableDirectory(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) { if (!await removableDirectory(absolute)) return false; }
      else if (!removing.has(path.relative(root, absolute).split(path.sep).join("/"))) {
        if (sent) return false;
        throw new Error(`Snapshot would overwrite a local path: ${path.relative(root, absolute)}`);
      }
    }
    emptyDirectories.push(directory);
    return true;
  }
  for (const [name, bytes] of writes) {
    // A local addition can block an incoming directory or replace a path
    // through a case alias even when no exact file name collided above.
    if (sent && !base.has(name)) {
      let parent = path.posix.dirname(name);
      while (parent !== ".") {
        if (local.has(parent) && !removing.has(parent)) return localConflict([name]);
        parent = path.posix.dirname(parent);
      }
    }
    await safeDestination(root, name, base.get(name)?.mode === "120000" || local.get(name)?.mode === "120000", removing);
    if (bytes !== undefined) {
      const info = await fs.lstat(path.join(root, name)).catch((error) => { if (["ENOENT", "ENOTDIR"].includes(error.code)) return null; throw error; });
      if (info?.isDirectory()) {
        if (!await removableDirectory(path.join(root, name))) return localConflict([name]);
      } else if (sent && info && !base.has(name)) return localConflict([name]);
    }
  }
  await safeDestination(root, ".timds/session-check");
  for (const name of removing) await fs.rm(path.join(root, name), { force: true });
  for (const directory of emptyDirectories) await fs.rmdir(directory);
  for (const [name, bytes] of writes.filter(([, bytes]) => bytes !== undefined)) {
    const destination = path.join(root, name);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    if (local.get(name)?.mode === "120000") await fs.rm(destination, { force: true });
    if (bytes.mode === "120000") { await fs.rm(destination, { force: true }); await fs.symlink(bytes.toString("utf8"), destination); }
    else { await fs.writeFile(destination, bytes); await fs.chmod(destination, bytes.mode === "100755" ? 0o755 : 0o644); }
  }
  await writeState(root, { apiVersion: HOST_API_VERSION, provider, session, files: baseline });
  return { ...snapshot, conflicts: [], applied: true };
}

const SYSTEM_AGENT_COMMANDS = ["agent-tools", "agent-servers", "agent-company", "agent-gateway", "agent-key-set", "agent-key-remove", "agent-tool-list", "agent-tool-call", "agent-list", "agent-create", "agent-workstream", "agent-retire", "agent-delete", "agent-rename", "agent-status", "agent-snapshot", "agent-events", "agent-append", "agent-redact", "agent-species", "agent-initiatives", "agent-memory", "agent-memory-change", "agent-decisions", "agent-webmaster", "agent-webmaster-configure", "stream-senders", "stream-add", "stream-remove", "stream-events"];
// The host-wide settings for system agents. The host's settings
// answer also holds other settings and a secret's state; only these leave it.
// Each is optional: a host older than agentEffort answers without it.
const AGENT_SETTINGS = ["agentSoul", "clientCharter", "agentModel", "agentEffort", "agentWakeMinSeconds", "agentWakeMaxSeconds"];
const AGENT_SETTINGS_COMMANDS = ["agent-settings", "agent-settings-update"];
// The agent family tree is host-wide, like the agent settings.
const AGENT_TREE_COMMANDS = ["agent-tree", "agent-tree-version", "agent-tree-publish", "agent-tree-activate"];

function agentSettingsView(answer) {
  if (!Number.isSafeInteger(answer.revision) || answer.revision < 0) throw new Error("The host returned no settings revision.");
  const settings = {};
  for (const name of AGENT_SETTINGS) {
    if (!Object.hasOwn(answer.settings ?? {}, name)) continue;
    const { value, default: fallback, effective } = answer.settings[name] ?? {};
    if ([value, fallback, effective].some(field => field !== null && typeof field !== "string")) throw new Error(`The host returned an invalid ${name} setting.`);
    settings[name] = { value, default: fallback, effective };
  }
  if (!Object.keys(settings).length) throw new Error("This host does not offer agent settings; it may need an update.");
  return { apiVersion: answer.apiVersion, revision: answer.revision, updatedAt: typeof answer.updatedAt === "string" ? answer.updatedAt : null, settings };
}

/** Read or change the agent settings. A change names only the fields it sets
 * and carries the revision just read, so a change made in the meantime is
 * refused rather than overwritten; the caller runs it again. */
async function agentSettingsRequest(request, changes) {
  const entries = changes === undefined ? null : Object.entries(changes);
  if (entries && (!entries.length || entries.some(([name, value]) => !AGENT_SETTINGS.includes(name) || (value !== null && typeof value !== "string")))) {
    throw new Error("Provide agent settings as named text values or null.");
  }
  try {
    const current = agentSettingsView(await request("GET", "/host-settings", undefined, "admin"));
    if (!entries) return current;
    for (const [name] of entries) {
      if (!Object.hasOwn(current.settings, name)) throw new Error(`This host does not offer the ${name} setting; it may need an update.`);
    }
    const body = { expectedRevision: current.revision, settings: Object.fromEntries(entries) };
    return agentSettingsView(await request("PATCH", "/host-settings", body, "admin"));
  } catch (error) {
    if (error.status === 409) throw Object.assign(new Error("The agent settings changed in the meantime; nothing was saved. Run the command again."), { status: 409 });
    if (error.status === 404 && error.details?.error === "Route not found") throw Object.assign(new Error("This host does not offer agent settings; it may need an update."), { status: 404 });
    throw error;
  }
}

function checkTreeVersion(version) {
  if (typeof version !== "string" || ["", ".", ".."].includes(version)) throw new Error("Invalid agent tree version.");
  return version;
}

/** The agent family tree: read it or one version, publish a version, or
 * activate one. Activation sends the active version the caller saw as
 * expectedCurrent: given, or else read first and passed to onCurrent, which
 * may throw to stop before anything changes. */
async function agentTreeRequest(command, host, { version, tree, note, expectedCurrent, onCurrent } = {}) {
  try {
    if (command === "agent-tree") return await host.agentTree();
    if (command === "agent-tree-version") return await host.agentTreeVersion(version);
    if (command === "agent-tree-publish") {
      if (!tree || typeof tree !== "object" || Array.isArray(tree)) throw new Error("Provide the agent tree as a JSON object.");
      return await host.publishAgentTree({ tree, ...(note === undefined ? {} : { note }) });
    }
    checkTreeVersion(version);
    if (expectedCurrent !== null && expectedCurrent !== undefined) checkTreeVersion(expectedCurrent);
    let current = expectedCurrent === undefined ? undefined : expectedCurrent === null ? null : { id: expectedCurrent };
    if (current === undefined) {
      const overview = await host.agentTree();
      current = overview.current ?? null;
      if (current !== null && typeof current.id !== "string") throw new Error("The host returned no active agent tree version.");
    }
    await onCurrent?.(current);
    return await host.activateAgentTree(version, current?.id ?? null);
  } catch (error) {
    // An unknown version is the host's own 404; any other means no tree routes.
    if (error.status !== 404 || error.details?.error === "Agent tree version not found") throw error;
    const off = error.details?.error === "System agents are not enabled on this host";
    throw Object.assign(new Error(off ? "This host has no agent tree: its system agents are not enabled." : "This host has no agent tree; it may need an update."), { status: 404 });
  }
}

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function blankTarget(value) {
  return typeof value !== "string" || !value.trim();
}

function checkAgentKey(key) {
  if (typeof key !== "string" || ["", ".", ".."].includes(key)) throw new Error("Invalid agent key.");
}

// Keep unrelated fields out of a private request. The host checks eligibility,
// contact details and the assignment or connected manager the caller saw.
function checkWebmasterCommand(input) {
  const action = input?.action;
  const targets = action === "activate" ? ["lead", "editor", "standalone"].filter(key => Object.hasOwn(input, key)) : [];
  if (action === "activate" && targets.length !== 1) {
    throw new Error("For activation, choose exactly one of lead, editor or standalone.");
  }
  const [assignment] = targets;
  const slack = assignment === "lead" && input.channel === "slack";
  const multi = (assignment === "lead" || assignment === "standalone") && input.channel === "multi";
  const fields = {
    activate: ["manager", assignment, "channel", "generation", ...(slack ? ["slack"] : [])],
    workstreamRoute: ["generation", "workstreamId", "workstreamGeneration", "enabled", "expectedRoute"],
    upgrade: ["manager", "editor", "channel", "inviteId", "managerSeq"],
    enableChannels: ["generation"],
    connectSlack: ["generation", "slack", "appRevision"],
    verifyEmail: ["generation", "email", "timeZone", "clientName"],
    addEmail: ["generation", "email", "timeZone", "clientName"],
    disconnectSlack: ["generation", "connectionId"],
    disconnectMessages: ["generation", "connectionId"],
    disconnectEmail: ["generation", "connectionId"],
    invite: ["generation", "email", "timeZone"],
    reconcile: ["generation", "messageId", "outcome", ...(input?.outcome === "sent" ? ["messageTs"] : ["ownerCopyRevision", "channel"])],
    lead: ["generation", "lead"],
    revoke: ["generation"],
  };
  if (typeof action !== "string" || !Object.hasOwn(fields, action)) {
    throw new Error("Choose a supported webmaster action. See timds agent --help.");
  }
  if ((input.apiVersion !== undefined && input.apiVersion !== HOST_API_VERSION)
    || Object.keys(input).some(key => !["action", "apiVersion", ...fields[action]].includes(key))) {
    throw new Error("Unexpected fields or API version for this webmaster action.");
  }
  if (action === "workstreamRoute" || (assignment === "standalone" && input.generation !== undefined)) {
    if (typeof input.generation !== "string" || !uuid.test(input.generation)) throw new Error("Use the current assignment.generation UUID.");
  }
  if (action === "workstreamRoute") {
    if (typeof input.workstreamId !== "string" || !uuid.test(input.workstreamId)) throw new Error("Use the Workstream's agent.id UUID for workstreamId.");
    if (!Number.isSafeInteger(input.workstreamGeneration) || input.workstreamGeneration < 0) {
      throw new Error("Use workstream.generation from the Workstream's status as a nonnegative safe integer.");
    }
    if (typeof input.enabled !== "boolean") throw new Error("Set enabled to true or false for this Workstream route.");
    if (input.enabled ? input.expectedRoute !== null : typeof input.expectedRoute !== "string" || !uuid.test(input.expectedRoute)) {
      throw new Error("Set expectedRoute to null when connecting or the current route generation UUID when disconnecting.");
    }
    return;
  }
  for (const key of fields[action]) {
    if (action === "activate" && key === "generation" && input.generation === undefined) continue;
    // An explicit null disconnects the lead. A missing key is a mistake.
    if (action === "lead" && key === "lead" && input.lead === null) continue;
    if (key === "standalone") {
      if (input.standalone !== true || !multi) throw new Error('Use standalone: true only with channel "multi".');
    } else if (action === "reconcile" && key === "channel") {
      if (input.channel !== undefined && input.channel !== "email") throw new Error('Use channel "email" only to reconcile email delivery.');
    } else if (key === "slack") {
      const target = input.slack;
      if (!target || Object.keys(target).some(name => !["teamId", "channelId"].includes(name))
        || typeof target.teamId !== "string" || !/^T[A-Z0-9]{2,31}$/.test(target.teamId)
        || (Object.hasOwn(target, "channelId") && (typeof target.channelId !== "string" || !/^[CG][A-Z0-9]{2,31}$/.test(target.channelId)))) {
        throw new Error("Provide a Slack teamId. Add channelId only for a dedicated client channel.");
      }
    } else if (key === "appRevision") {
      if (input.appRevision === undefined || input.appRevision === null) continue;
      if (typeof input.appRevision !== "string" || !uuid.test(input.appRevision) || input.slack.channelId !== undefined) {
        throw new Error("For a customer Slack app, use the confirmed workspace's appRevision UUID and omit channelId.");
      }
    } else if (key === "clientName") {
      if (input.clientName === undefined) continue;
      const name = typeof input.clientName === "string" ? input.clientName.trim() : "";
      if (!name || name.length > 80 || /[\p{C}\p{Zl}\p{Zp}]/u.test(name)) throw new Error("Use a clientName of 1 to 80 characters on one line.");
    } else if (key === "messageTs") {
      if (input.messageTs !== undefined && (typeof input.messageTs !== "string" || !/^\d{10}\.\d{6}$/.test(input.messageTs))) {
        throw new Error('Use the sent Slack message timestamp as a string such as "1733000123.000456".');
      }
    } else if (key === "ownerCopyRevision") {
      if (input[key] === undefined) continue;
      if (input.outcome !== "unsent" || !Number.isSafeInteger(input[key]) || input[key] < 0) {
        throw new Error("Use ownerCopyRevision only for unsent mail with a reviewed nonnegative host settings revision.");
      }
    } else if (key === "managerSeq") {
      if (!Number.isSafeInteger(input.managerSeq) || input.managerSeq < 1) throw new Error("Use the manager's latestSeq as a positive integer for managerSeq.");
    } else if (typeof input[key] !== "string" || !input[key].trim()) throw new Error(`Provide ${key} for webmaster ${action}.`);
  }
  if (action === "activate" && !slack && !multi && !["messages", "email"].includes(input.channel)) {
    throw new Error("Choose messages or email. A direct lead can also use slack or multi.");
  }
  if (action === "upgrade") {
    if (input.channel !== "messages") throw new Error("Only a connected Messages manager can upgrade.");
    if (!uuid.test(input.inviteId)) throw new Error("Provide the redeemed invite's UUID as inviteId.");
  }
  if (action === "reconcile") {
    if (!["accepted", "sent", "unsent"].includes(input.outcome)) throw new Error("Specify accepted for email, sent for Slack, or unsent.");
    if (!uuid.test(input.messageId)) throw new Error("Use the current delivery.messageId UUID from slack, mail, clientEmail or the matching entry in additionalEmails.");
  }
}

function soleAgent({ agents }) {
  if (!Array.isArray(agents)) throw new Error("The host returned no agent list.");
  if (!agents.length) throw new Error("This design system has no agents. Create one with timds agent create KEY --name NAME.");
  if (agents.some(agent => typeof agent?.key !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(agent.key))) throw new Error("The host returned an invalid agent key.");
  // A client manager always needs an explicit key. Its presence leaves
  // existing commands against the system's sole ordinary agent unchanged.
  const ordinary = agents.filter(agent => agent.role !== "client" && agent.workstream?.state !== "retired");
  if (ordinary.length === 1) return ordinary[0].key;
  if (!ordinary.length && agents.length === 1 && agents[0].role === "client") throw new Error(`This system has only a client manager. Pass --agent ${agents[0].key} to select it.`);
  throw new Error([`This design system has ${agents.length} agents. Pass --agent KEY to choose one:`,
    ...agents.map(agent => `  ${terminalText(agent.key)}  ${terminalText(agent.name)}`)].join("\n"));
}

/** The system agent routes. A system has several agents, each found by its
 * key, and one event stream with its senders. The log follows hasMore unless
 * onePage is requested. The stream and decisions always read one page. */
async function systemAgentRequest(command, host, system, agent = {}) {
  let { key, name, role, servers, company, gateway, server, tool, arguments: args, value, kind, after = 0, limit, offset, onePage = false, event, seq, species, webmaster, onAgentSelected } = agent;
  try {
    if (command === "stream-senders") return await host.streamSenders(system);
    if (command === "stream-add") return await host.createStreamSender(system, { key, kind });
    if (command === "stream-remove") return await host.deleteStreamSender(system, key);
    if (command === "stream-events") {
      const page = await host.streamEvents(system, { after, limit });
      if (!Array.isArray(page.events)) throw new Error("The host returned no stream event list.");
      return page;
    }
    if (command === "agent-fleet") return await host.agentFleet(limit);
    if (command === "agent-inbox") return await host.agentInbox();
    if (command === "agent-list") return await host.agents(system);
    if (command === "agent-decisions") return await host.agentDecisions(system, agent);
    if (command === "agent-memory-change" && agent.memory?.action === "share") {
      const { memory, onMemoryPreview } = agent;
      const { agentId, eventSeq } = memory;
      if (!Number.isSafeInteger(eventSeq) || eventSeq < 1) throw new Error("Provide a positive event sequence.");
      if (key === undefined ? !uuid.test(agentId) : agentId !== undefined || blankTarget(key)) throw new Error("Provide one agent key or UUID.");
      // A retry by UUID needs no lookup. Otherwise pin the same row for preview and write.
      if (key === undefined && !onMemoryPreview) return await host.changeAgentMemory(system, memory);
      const { agents, sourceId } = await host.agents(system);
      const selected = Array.isArray(agents) && agents.find(row => key === undefined ? row?.id === agentId : row?.key === key);
      if (!selected || typeof selected.id !== "string" || !uuid.test(selected.id)
        || typeof selected.key !== "string" || !/^[a-z][a-z0-9-]{0,31}$/.test(selected.key)
        || agents.some(row => row !== selected && (row?.id === selected.id || row?.key === selected.key))) {
        throw new Error("Check the agent key or UUID with timds agent list --json.");
      }
      key = selected.key;
      if (onMemoryPreview) {
        const page = await host.agentEvents(system, key, { after: eventSeq - 1, limit: 1 });
        const entry = page.events?.[0];
        if (page.sourceId !== sourceId || entry?.seq !== eventSeq || entry.writer !== "owner" || blankTarget(entry.body)) {
          throw new Error("Could not preview that owner event. Check the agent log and event sequence.");
        }
        await onMemoryPreview({ key, agentId: selected.id, body: entry.body });
      }
      return await host.changeAgentMemory(system, { ...memory, agentId: selected.id });
    }
    if (command === "agent-memory" || command === "agent-memory-change") {
      if (key !== undefined) throw new Error("Team memory belongs to the system. Omit agent.key.");
      if (command === "agent-memory-change") return await host.changeAgentMemory(system, agent.memory);
      return await host.agentMemory(system, agent.memory);
    }
    if (command === "agent-initiatives") {
      if (key !== undefined) throw new Error("Initiatives belong to the system. Omit agent.key.");
      return await host.agentInitiatives(system, offset);
    }
    if (command === "agent-webmaster" || command === "agent-webmaster-configure") {
      if (key !== undefined) throw new Error("A webmaster assignment belongs to the system. Omit agent.key.");
      if (command === "agent-webmaster-configure") return await host.configureWebmaster(system, webmaster);
      return await host.webmaster(system);
    }
    if (key !== undefined) checkAgentKey(key);
    if (command === "agent-company" && key === undefined) throw new Error("Provide agent.key to change a company connection.");
    if ((["agent-delete", "agent-rename", "agent-workstream", "agent-retire"].includes(command) || (command === "agent-create" && role !== "client")) && !key) throw new Error("Name the agent to manage.");
    if (command === "agent-create") return await host.createAgent(system, { key, name, role });
    if (command === "agent-workstream") return await host.saveWorkstream(system, key, agent.workstream);
    if (command === "agent-retire") return await host.retireWorkstream(system, key);
    if (command === "agent-delete") return await host.deleteAgent(system, key);
    if (command === "agent-rename") return await host.renameAgent(system, key, { name });
    if (key === undefined && command === "agent-append" && event?.outcome !== undefined) {
      throw new Error("Provide agent.key to approve a founder decision.");
    }
    // Always name the agent receiving a team permission, even on a one-agent system.
    if (key === undefined && command === "agent-append" && ["team_limit", "team_management"].includes(event?.kind)) {
      throw new Error("Provide agent.key to select the agent whose team permissions will change.");
    }
    // Discovery selects an ordinary agent. Never send client text or receipts there.
    const clientEvent = event?.messagesId !== undefined || event?.voice === "client" || event?.kind === "sent" || (event?.kind === "paused" && event.body === "Client opted out");
    if (key === undefined && (role === "client" || (command === "agent-append" && clientEvent))) {
      throw new Error("Provide agent.key to select the client manager.");
    }
    // Discovery and the operation use the same resolved host and design system.
    if (key === undefined) key = soleAgent(await host.agents(system));
    await onAgentSelected?.(key);
    if (command === "agent-tools") return await host.agentTools(system, key);
    if (command === "agent-servers") return await host.setAgentServers(system, key, servers);
    if (command === "agent-company") return await host.changeAgentCompany(system, key, company);
    if (command === "agent-gateway") return await host.setAgentGateway(system, key, gateway);
    if (command === "agent-key-set") return await host.setAgentKey(system, key, name, value);
    if (command === "agent-key-remove") return await host.removeAgentKey(system, key, name);
    if (command === "agent-tool-list") return await host.listAgentTools(system, key, server);
    if (command === "agent-tool-call") return await host.callAgentTool(system, key, server, tool, args);
    if (command === "agent-status") return await host.agentStatus(system, key);
    if (command === "agent-species") {
      if (species !== null && typeof species !== "string") throw new Error("Provide agent.species as a species key, or null to clear it.");
      return await host.setAgentSpecies(system, key, species);
    }
    if (command === "agent-snapshot") {
      const snapshot = await host.agentSnapshot(system, key);
      if (!snapshot.files || typeof snapshot.files !== "object" || Array.isArray(snapshot.files) || Object.values(snapshot.files).some(text => typeof text !== "string")) throw new Error("The host returned no snapshot files.");
      return snapshot;
    }
    if (command === "agent-append") return await host.appendAgentEvent(system, key, event);
    if (command === "agent-redact") return await host.redactAgentEvent(system, key, seq);
    let page = await host.agentEvents(system, key, { after, limit });
    const events = [];
    while (true) {
      if (!Array.isArray(page.events)) throw new Error("The host returned no agent event list.");
      events.push(...page.events);
      if (!page.hasMore) return { ...page, events };
      const next = page.events.at(-1)?.seq;
      if (!Number.isSafeInteger(next) || next <= after) throw new Error("The host returned an agent event cursor that does not advance.");
      if (onePage) return page;
      after = next;
      page = await host.agentEvents(system, key, { after, limit });
    }
  } catch (error) {
    if (command === "agent-create" && role === "client" && error.status === 400 && error.details?.error === "An agent needs a key and a name") {
      throw Object.assign(new Error("This host does not offer client managers. It may need an update."), { status: 400, cause: error });
    }
    if (error.status !== 404) throw error;
    // Any other 404 (an unknown system, sender, ask or entry) is shown as the host gave it.
    const missing = error.details?.error;
    const feature = {
      "agent-workstream": "Workstreams", "agent-retire": "Workstream retirement",
      "agent-inbox": "the agent inbox", "agent-fleet": "the cross-system agent list", "agent-rename": "agent renaming",
      "agent-tools": "outside agent servers", "agent-servers": "outside agent servers", "agent-key-remove": "outside agent keys",
      "agent-gateway": "the tool gateway",
      "agent-initiatives": "initiatives", "agent-decisions": "decisions",
      "agent-memory": "team memory", "agent-memory-change": "team memory",
      "agent-webmaster": "client manager assignments", "agent-webmaster-configure": "client manager assignments",
      "agent-tool-list": "listing an outside server's tools", "agent-tool-call": "calling an outside server's tools",
    }[command] ?? (command.startsWith("stream-") ? "the system event stream" : command === "agent-snapshot" && key !== undefined ? "agent snapshots" : "system agents");
    const message = missing === "Agent not found" && command === "agent-webmaster-configure" ? "Check the assignment's agent keys with timds agent list. The host could not find an agent."
      : missing === "Agent not found" ? `This design system has no agent "${key}"; run timds agent list to see its agents.`
      : missing === "System agents are not enabled on this host" ? "The system agent is not enabled on this host."
      : command === "agent-species" && missing === "Route not found" ? "This host has no agent tree; it may need an update."
      : missing === "Route not found" ? `This host does not offer ${feature}; it may need an update.` : null;
    if (!message) throw error;
    const mapped = new Error(message);
    mapped.status = 404;
    throw mapped;
  }
}

function authenticatedHost(url, { token, credentialsPath, fetchImpl }) {
  return createHostProvider({
    url,
    fetchImpl,
    resolveToken: options => resolveAccessToken(url, { token, credentialsPath, fetchImpl, ...options }),
  });
}

/** The same implementation is called by the CLI and the editing MCP server. */
export async function runHostedCommand(command, { root = process.cwd(), fixedRoot = false, systemId, sourceId, note, autoPublish, on, patterns, brief, draft, name, from = "main", version, expectedCurrentVersionId, sessionId, principalId, portalUrl, token, fetchImpl, credentialsPath, dryRun = false, resolve = [], idempotencyKey, submission, kitApprovalId, yes = false, noWait = false, publicationId, confirm, onSummary, onAccepted, onPublished, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), pollIntervalMs = 2000, timeoutMs = 30 * 60_000, staleRetries = 1, reportSite = false, waitSite = false, siteTimeoutMs, siteCommit, siteContent, agent = {} } = {}) {
  if (autoPublish !== undefined && command !== "submit") throw new Error("autoPublish applies only to submit.");
  validateAutoPublish(autoPublish);
  // Capture the event before workspace discovery or onAgentSelected can change it.
  if (command === "agent-append") agent = { ...agent, event: structuredClone(agent.event) };
  if (command === "agent-memory-change") {
    if (blankTarget(systemId) || [portalUrl, root, credentialsPath].some(part => part !== undefined && blankTarget(part))) {
      throw new Error("Provide an explicit systemId and nonblank targets to change team memory.");
    }
    agent = { ...agent, memory: structuredClone(agent.memory) };
  }
  const approval = command === "agent-append" && agent.event?.outcome !== undefined;
  // An empty shell variable must never redirect a grant or approval to a default target.
  if ((command === "agent-company" || approval) && [portalUrl, systemId, root, credentialsPath].some(
    part => part !== undefined && blankTarget(part)
  )) throw new Error(approval ? "An approval target cannot be blank." : "A company connection target cannot be blank.");
  if (command === "publication-show") {
    if (!isPublicationId(publicationId)) throw new Error("publication show requires a valid publication ID");
    const url = portalUrl || process.env.TIMDS_PORTAL_URL || (await workspaceProvider(root))?.url || await savedPortalUrl({ credentialsPath });
    if (!url) throw new Error(NO_HOST);
    const portal = cleanPortalUrl(url);
    const host = authenticatedHost(portal, { token, credentialsPath, fetchImpl });
    const answer = await host.publication(publicationId);
    const publication = answer.publication || answer;
    if (publication.id !== publicationId) throw new Error("TimDS host returned a different publication ID than requested");
    const commit = publication.sourceCommit ?? publication.result?.sourceCommit;
    const source = publication.sourceId ?? publication.result?.sourceId;
    return { ...publication, apiVersion: HOST_API_VERSION, siteFollowCommand: siteFollowCommand(hostedCliCommand(), source, portal, commit) ?? undefined };
  }
  if (command === "join") {
    // A link's origin selects the host only when nothing explicit does.
    const reference = sessionReference(sessionId);
    sessionId = reference.sessionId; portalUrl ||= reference.portalUrl;
  }
  // Materialization destinations are literal, even inside another repository.
  // Inviting a principal still acts on the current enclosing session.
  const destination = fixedRoot || command === "start" || command === "join" && !principalId;
  const selected = destination ? path.resolve(root) : await findHostedRoot(root);
  const manifest = await readJson(path.join(selected, "timds.json"));
  const allDecisions = command === "agent-decisions" && agent.all === true;
  if (allDecisions && systemId !== undefined) throw new Error("Omit systemId when reading decisions across all systems.");
  const identityOnly = allDecisions || ["whoami", "systems", "agent-inbox", "agent-fleet", ...AGENT_SETTINGS_COMMANDS, ...AGENT_TREE_COMMANDS].includes(command);
  // Empty start/join destinations and identity lookups have no selected
  // workspace. Every operation on an existing workspace shares the CLI guard.
  if (manifest && !identityOnly && command !== "principals") await assertBinaryInstallation(selected);
  const state = await readJson(path.join(selected, SESSION_FILE));
  const configured = destination
    ? normalizeProvider(state?.provider || manifest?.provider)
    : await workspaceProvider(selected);
  const pending = command === "start" ? await readJson(path.join(selected, PENDING_START_FILE)) : null;
  // A command that acts on a design system named by --system-id (or by the
  // enclosing hosted workspace) is run from anywhere, the way the hosted
  // skill does before a workspace exists, so it falls back to the saved
  // login the way start, join, whoami and systems do.
  const systemScoped = ["active-work", "submissions", "principals", "draft-create", "draft-list", "draft-close", "rollback", ...SYSTEM_AGENT_COMMANDS].includes(command);
  const siteCommand = ["site-show", "site-retry", "site-content"].includes(command);
  const explicitSite = siteCommand && sourceId !== undefined;
  const explicitTarget = explicitSite || command === "publish" && Boolean(submission);
  if (siteCommand && !explicitSite && !state && configured?.kind !== "hosted") {
    throw new Error("Provide --source-id UUID or run inside a hosted workspace.");
  }
  const url = portalUrl || process.env.TIMDS_PORTAL_URL || configured?.url || pending?.provider?.url || (destination || identityOnly || systemScoped || explicitTarget ? await savedPortalUrl({ credentialsPath }) : null);
  if (!url || !identityOnly && !explicitTarget && configured && configured.kind !== "hosted") throw new Error(NO_HOST);
  const provider = normalizeProvider({ kind: "hosted", url });
  if (!identityOnly && !explicitSite && state && state.provider.url !== provider.url) throw new Error("Session belongs to a different TimDS host");
  const host = authenticatedHost(provider.url, { token, credentialsPath, fetchImpl });
  const selectedSystem = systemId || state?.session?.systemId || state?.session?.sourceId || manifest?.systemId;
  if (siteCommand) {
    return runSiteCommand(command, host, {
      sourceId: sourceId ?? (state?.session?.sourceId || undefined), systemId: selectedSystem,
      waitSite, commit: siteCommit, timeoutMs: siteTimeoutMs, siteContent,
    });
  }
  if (command === "rollback") {
    if (!selectedSystem || !version) throw new Error("rollback requires VERSION and a design system (--system-id)");
    const summary = await host.rollback(selectedSystem, { version, dryRun: true, expectedCurrentVersionId });
    if (expectedCurrentVersionId !== undefined && summary.currentVersionId !== expectedCurrentVersionId) {
      throw new Error("The host did not confirm the expected current release. Check which release is live before rolling back.");
    }
    onSummary?.(summary);
    if (dryRun) return summary;
    if (!yes && !(confirm && await confirm(summary))) throw new Error("Rollback cancelled; review --dry-run and pass --yes to confirm");
    return host.rollback(selectedSystem, { version, expectedCurrentVersionId: summary.currentVersionId });
  }
  // The identity a session owner needs before inviting this caller.
  if (command === "whoami") return { ...await host.me(), portal: provider.url };
  // Every design system this principal can see, so an agent can move between them.
  if (command === "systems") return { ...await host.systems(), portal: provider.url };
  if (command === "agent-inbox" || command === "agent-fleet" || allDecisions) return systemAgentRequest(command, host, undefined, agent);
  if (command === "agent-settings") return host.agentSettings();
  if (command === "agent-settings-update") return host.updateAgentSettings(agent?.settings);
  if (AGENT_TREE_COMMANDS.includes(command)) return agentTreeRequest(command, host, agent);
  if (SYSTEM_AGENT_COMMANDS.includes(command)) {
    if (!selectedSystem) throw new Error("Provide --system-id or run inside a hosted design system");
    return systemAgentRequest(command, host, selectedSystem, agent);
  }
  if (["active-work", "submissions", "principals", "draft-create", "draft-list", "draft-close"].includes(command)) {
    if (!selectedSystem) throw new Error("Provide --system-id or run inside a hosted design system");
    if (command === "active-work") return host.activeWork(selectedSystem, { brief });
    if (command === "submissions") {
      const { apiVersion, canPublish, rollingPublish, rollingPublishDefault, rollingPublishOverride, submissions } = await host.submissions(selectedSystem);
      // Keep diffs and publication logs out of the CLI and MCP status check.
      return { apiVersion, canPublish, rollingPublish, rollingPublishDefault, rollingPublishOverride, submissions: submissions.map(({ id, sessionId, status, autoPublish, publication, publicationId }) =>
        ({ id, sessionId, status, autoPublish, publicationId: publication?.id ?? publicationId })) };
    }
    if (command === "principals") return host.principals(selectedSystem);
    if (command === "draft-list") return host.draftList(selectedSystem);
    if (command === "draft-close") return host.draftClose(selectedSystem, sessionId || name);
    if (!name) throw new Error("draft create requires a name");
    return host.draftCreate(selectedSystem, { name, from, idempotencyKey });
  }
  if (command === "join") {
    if (!principalId && state && state.session.id !== sessionId) throw new Error(JOIN_OTHER_SESSION);
    if (!principalId && !state && (await fs.readdir(selected).catch(() => [])).length) throw new Error(JOIN_NEEDS_EMPTY);
    if (!sessionId) throw new Error("join requires a session identifier");
    const result = await host.join(sessionId, principalId ? { principalId } : {});
    if (principalId) return result;
    if (state && state.session.id !== sessionId) throw new Error(JOIN_OTHER_SESSION);
    if (!state && (await fs.readdir(selected).catch(() => [])).length) throw new Error(JOIN_NEEDS_EMPTY);
    const snapshot = result.files ? result : await host.pull(sessionId);
    return applySnapshot(selected, snapshot, state, provider);
  }
  if (command === 'publish') {
    let selectedSubmission = submission;
    if (!selectedSubmission) {
      if (!state?.session?.id) throw new Error('No TimDS session here; provide --submission ID or run timds start first.');
      const status = await host.status(state.session.id);
      selectedSubmission = status.submissions?.find(item => ['submitted', 'publishing', 'published'].includes(item.status))?.id;
      if (!selectedSubmission) throw new Error(`This session has no submission to publish. Check Rolling publish with ${hostedCliCommand()} submissions. If it is on, submitting to main can release the whole session.`);
    }
    const kit = kitApprovalId === undefined ? {} : { kitApprovalId };
    const checked = await host.publish(selectedSubmission, { preflight: !dryRun, dryRun, ...kit });
    const summary = checked.preflight || checked;
    if (kitApprovalId !== undefined && summary.kitApprovalId !== kitApprovalId) throw new Error("The host did not confirm the kit approval for this submission.");
    onSummary?.(summary);
    if (dryRun) return { ...summary, apiVersion: HOST_API_VERSION };
    if (!yes && !(confirm && await confirm(summary))) throw new Error('Publication cancelled; use --yes after reviewing the submission to publish without a prompt.');
    const response = await host.publish(selectedSubmission, { dryRun: false, ...kit });
    let publication = response.publication || response;
    const publicationId = publication.id;
    const checkCommand = publicationCheckCommand(hostedCliCommand(), publicationId, provider.url);
    // The id comes out before any waiting, so a caller cut off later still has it.
    onAccepted?.({ ...publication, submissionId: publication.submissionId ?? selectedSubmission, checkCommand });
    if (noWait) {
      if (publication.status === 'published' && state && summary.sessionId === state.session.id) await writeState(selected, { ...state, session: { ...state.session, status: 'closed' } });
      return { ...publication, submissionId: publication.submissionId ?? selectedSubmission, apiVersion: HOST_API_VERSION };
    }
    const deadline = Date.now() + timeoutMs;
    let pollsRemaining = Math.max(1, Math.ceil(timeoutMs / Math.max(1, pollIntervalMs)));
    while (!['published', 'failed', 'superseded'].includes(publication.status)) {
      if (Date.now() >= deadline || pollsRemaining-- <= 0) {
        const pending = publication.status === 'closing'
          ? `is committed; session cleanup ${publication.error ? `failed on its latest attempt: ${publication.error}; cleanup is still pending` : 'is still pending'}`
          : 'is still running';
        throw new Error(`Publication ${publicationId} ${pending}.\nCheck: ${checkCommand}`);
      }
      await wait(pollIntervalMs);
      const polled = await host.publication(publicationId);
      publication = polled.publication || polled;
      if (publication.id !== publicationId) throw new Error('TimDS host returned a different publication ID');
    }
    if (publication.status !== 'published') throw new Error(publication.error || 'TimDS publication failed; update the session or retry the submission.');
    if (state && summary.sessionId === state.session.id) await writeState(selected, { ...state, session: { ...state.session, status: 'closed' } });
    const result = { ...publication, apiVersion: HOST_API_VERSION };
    onPublished?.(result);
    if (!reportSite && !waitSite) return result;
    const report = await reportPublishedSite(host, publication, { waitSite, timeoutMs: siteTimeoutMs });
    const follow = report.siteDeployment && siteFollowCommand(hostedCliCommand(), publication.sourceId ?? publication.result?.sourceId, provider.url, report.siteDeployment.sourceCommit);
    return { ...result, ...report, ...(follow ? { siteFollowCommand: follow } : {}) };
  }
  if (command === "start") {
    if (!systemId) throw new Error("start requires a design-system identifier");
    const entries = await fs.readdir(selected).catch((error) => { if (error.code === "ENOENT") return []; throw error; });
    const pendingOnly = pending && entries.length === 1 && entries[0] === ".timds" && (await fs.readdir(path.join(selected, ".timds"))).join() === "start.json";
    if (entries.length && !pendingOnly) throw new Error("Start requires an empty destination; choose --root PATH (use --idempotency-key to recover an interrupted start there)");
    if (pending && ((pending.draft || null) !== (draft || null) || pending.systemId !== systemId || pending.provider?.url !== provider.url || idempotencyKey && idempotencyKey !== pending.idempotencyKey)) throw new Error("An interrupted start here belongs to another system, host, or idempotency key");
    const key = pending?.idempotencyKey || idempotencyKey || randomUUID();
    if (typeof key !== "string" || !key.trim() || key.length > 200) throw new Error("idempotency-key must contain 1–200 characters");
    await safeDestination(selected, ".timds/start-check");
    if (pending && (await fs.lstat(path.join(selected, PENDING_START_FILE))).isSymbolicLink()) throw new Error("Pending session metadata cannot be a symbolic link");
    await fs.mkdir(path.join(selected, ".timds"), { recursive: true });
    await fs.writeFile(path.join(selected, PENDING_START_FILE), `${JSON.stringify({ apiVersion: HOST_API_VERSION, systemId, draft: draft || null, provider, idempotencyKey: key }, null, 2)}\n`, { mode: 0o600 });
    const snapshot = await host.start({ systemId, idempotencyKey: key, ...(draft ? { draft } : {}), ...(on ? { on: Array.isArray(on) ? on : on.split(",").map(value => value.trim()).filter(Boolean) } : {}), ...(note ? { note } : {}) });
    decodeFiles(snapshot.files); validateSession(snapshot.session);
    const result = await applySnapshot(selected, snapshot, null, provider);
    await fs.rm(path.join(selected, PENDING_START_FILE));
    return result;
  }
  if (!state || state.apiVersion !== HOST_API_VERSION) throw new Error("No compatible TimDS session here; run timds start first.");
  if (command === "claim") return host.claim(state.session.id, { patterns: patterns || (Array.isArray(on) ? on : String(on || "").split(",").filter(Boolean)), note });
  if (command === "history" || command === "diagnostics") return host[command](state.session.id);
  if (command === "status") {
    const result = await host.status(state.session.id);
    if (!result.session?.liveUrl || !findWorkspaceSite(selected)) return result;
    return { ...result, sitePreviewUrl: new URL("/site/", result.session.liveUrl).href };
  }
  if (command === "close") {
    const result = await host.close(state.session.id);
    await writeState(selected, { ...state, session: { ...state.session, status: "closed" } });
    return result;
  }
  if (state.session.status === "closed") throw new Error("This TimDS session is closed; start a new session.");
  if (command === "pull") return applySnapshot(selected, await host.pull(state.session.id), state, provider);
  let { files, changes } = await sessionChanges(selected, state, note);
  if (!dryRun) {
    // Remember what this workspace sends before the base moves past it.
    const touched = [...new Set([...(Array.isArray(state.touched) ? state.touched : []), ...changedPaths(changes)])].slice(-MAX_TOUCHED_PATHS);
    if (touched.length !== (state.touched?.length ?? 0)) { state.touched = touched; await writeState(selected, state); }
  }
  if (command === "update") {
    const resolvedPaths = typeof resolve === "string" ? [resolve] : resolve;
    if (resolvedPaths.length) {
      if (!state.pendingConflicts?.mainRevision) throw new Error("Run timds update to identify conflicts before resolving paths.");
      for (const resolution of resolvedPaths) {
        const match = /^(.*)#(.+)=(mine|theirs)$/.exec(resolution);
        const name = hostedPath(match ? match[1] : resolution);
        if (!state.pendingConflicts.paths.some(conflict => typeof conflict === "string" ? conflict === name : conflict.path === name && (!match || conflict.key === match[2]))) throw new Error(`No pending conflict for ${resolution}`);
      }
      changes.resolvedPaths = resolvedPaths;
      changes.mainRevision = state.pendingConflicts.mainRevision;
    }
  } else if (command !== "submit") throw new Error(`Unknown hosted command: ${command}`);
  let result;
  for (;;) {
    if (command === "submit") {
      // Validate the exact snapshot being submitted, including on a retry.
      // Keep the initial check for an ignored local changelog.
      const log = files.get(resolveSnapshotPath(files, CHANGELOG_FILE));
      let unreleased = null;
      if (log) unreleased = parseChangelog(log.toString("utf8")).unreleased;
      else if (files.has(CHANGELOG_FILE)) throw new Error("The CHANGELOG.md link target is missing from the session.");
      else if (!result) unreleased = await readUnreleasedNotes(selected);
      if (unreleased !== null && !unreleased.length) {
        throw new Error("CHANGELOG.md has no note under ## Unreleased. Add one line saying what changed and where, then submit again.");
      }
      if (autoPublish !== undefined) changes.autoPublish = autoPublish;
      if (dryRun) return { apiVersion: HOST_API_VERSION, dryRun: true, ...changes };
    }
    result = await host[command](state.session.id, changes);
    if (result.session && validateSession(result.session).id !== state.session.id) throw new Error("TimDS host returned a different session");
    if (!result.stale || result.conflicts?.length || !result.rebasedChanges || staleRetries <= 0) break;
    staleRetries--;

    // Reconstruct only the host's rebase of the original request. Rescanning
    // the working tree for a retry could submit new, unreviewed edits.
    const remote = decodeFiles(result.files), desired = new Map(remote);
    for (const [name, bytes] of decodeFiles(result.rebasedChanges.changedFiles || [])) desired.set(name, bytes);
    for (const name of result.rebasedChanges.deletedPaths || []) desired.delete(hostedPath(name));
    changes = changesBetween(remote, desired, validateSession(result.session), note);
    const applied = await applySnapshot(selected, { ...result, files: encodeFiles(desired) }, state, provider, { sent: files, baseline: result.files });
    if (!applied.applied) return { ...result, applied: false, localConflicts: applied.localConflicts };
    if (desired.has("timds.json")) await assertBinaryInstallation(selected);
    state.session = result.session;
    state.files = result.files;
    files = desired;
  }
  if (result.conflicts?.length || result.stale) {
    for (const conflict of result.conflicts || []) hostedPath(typeof conflict === "string" ? conflict : conflict.path);
    await writeState(selected, { ...state, pendingConflicts: { paths: result.conflicts || [], mainRevision: result.mainRevision, session: result.session, files: result.files } });
    return { ...result, applied: false };
  }
  if (command === "submit" && !result.files) {
    // A recovered receipt can name a newer fork without returning its files.
    // Never pair that revision with our old tree, which could revert a peer.
    if (validateSession(result.session).status === "closed") await writeState(selected, { ...state, session: { ...state.session, status: "closed" } });
    result = { ...result, applied: false };
  } else {
    result = await applySnapshot(selected, result, state, provider, { sent: files });
  }
  const id = result.submission?.publicationId;
  return id ? { ...result, checkCommand: publicationCheckCommand(hostedCliCommand(), id, provider.url) } : result;
}

/** Public snapshot materializer reused by the read-only draft consumer. */
export async function materializeHostedSnapshot(root, snapshot, provider) {
  return applySnapshot(root, snapshot, null, provider);
}
