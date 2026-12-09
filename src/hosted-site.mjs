import { setTimeout as delay } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";

export const SITE_CONTENT_USAGE = `  timds site content list [COLLECTION] [--cursor CURSOR] [--limit N]
  timds site content read|preview COLLECTION ENTRY
  timds site content draft COLLECTION [ENTRY] (--file PATH|--stdin)
  timds site content publish COLLECTION ENTRY (--file PATH|--stdin)
  Each accepts [--source-id UUID] [--root PATH] [--portal-url URL] [--json].`;
export const SITE_USAGE = `  timds site show [--source-id UUID] [--wait [--commit SHA] [--timeout-seconds N]] [--root PATH] [--portal-url URL] [--json]
  timds site retry [--source-id UUID] [--root PATH] [--portal-url URL] [--json]
${SITE_CONTENT_USAGE}`;
const siteUuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const siteCommit = /^[a-f\d]{40}$/;
const defaultTimeoutSeconds = 30 * 60;
const pollIntervalMs = 5_000;

export function siteTimeoutMs(seconds = String(defaultTimeoutSeconds)) {
  if (!/^[1-9]\d*$/.test(seconds) || Number(seconds) > 2_147_483) {
    throw new Error("--timeout-seconds must be a positive whole number of seconds (maximum 2147483).");
  }
  return Number(seconds) * 1000;
}

async function readSite(host, sourceId, signal = AbortSignal.timeout(30_000)) {
  const result = await host.site(sourceId, { signal });
  if (result.site !== null && (result.site?.sourceId !== sourceId || !Array.isArray(result.site?.deployments))) {
    throw new Error("The host returned an invalid site receipt.");
  }
  return result;
}

const removing = site => ["deleting", "deleted"].includes(site.status) || site.stage?.startsWith("delete");

async function retrySite(host, sourceId) {
  const { site } = await readSite(host, sourceId);
  if (!site || removing(site)) throw new Error("No hosted site deployment is available to retry.");
  if (!siteUuid.test(site.operationId ?? "")) throw new Error("The host did not return the recorded site operation ID.");
  return { ...await host.retrySite(sourceId, { operationId: site.operationId }), operationId: site.operationId };
}

const supersededSite = sourceCommit => ({
  sourceCommit, status: "superseded", error: "Site deployment was superseded.",
});

function observeSite(site, commit, { requested = false, earlierFailure } = {}) {
  const observation = { sourceCommit: commit ?? null };
  if (!site || removing(site)) return { ...observation, status: "unavailable", error: "No hosted site deployment is available." };
  const deployment = commit && site.deployments.find(item => item.sourceCommit === commit);
  const current = Boolean(commit && commit === site.sourceCommit);
  if (deployment?.status === "failed" && (!current || site.status === "failed")) {
    return { ...observation, status: "failed", stage: deployment.stage, error: deployment.error || "Site deployment failed." };
  }
  if (commit && site.deployedCommit === commit) return { ...observation, status: "ready" };
  if (!current && (deployment?.status === "superseded" || requested && site.sourceCommit)) return supersededSite(commit);
  if (!commit && !site.sourceCommit && site.status === "failed") {
    return { ...observation, status: "failed", stage: site.stage, error: site.error || "Hosted site failed before a commit was requested." };
  }
  if (current && site.status === "failed") {
    // The desired pointer can advance while the previous error is still in the
    // site receipt. A failure before a deployment exists is only recorded there.
    const inherited = entry => entry?.status === "failed" && entry.sourceCommit !== commit
      && entry.stage === site.stage && entry.error === site.error;
    if (!inherited(earlierFailure) && !site.deployments.some(inherited)) {
      return { ...observation, status: "failed", stage: site.stage, error: site.error || "Site deployment failed." };
    }
  }
  return { ...observation, status: "pending" };
}

function siteWait(timeoutMs = siteTimeoutMs()) {
  const deadline = performance.now() + timeoutMs;
  return {
    signal: AbortSignal.timeout(timeoutMs),
    remaining: () => Math.max(0, deadline - performance.now()),
    timeout: sourceCommit => ({ sourceCommit: sourceCommit ?? null, status: "timeout",
      error: `Timed out after ${timeoutMs / 1000} seconds waiting for the site deployment.` }),
  };
}

const releasesOf = source => [source.currentVersion, ...(source.versions ?? [])];

function sourceSupersededCommit(source, commit) {
  const current = source?.currentVersion?.sourceCommit;
  return siteCommit.test(current ?? "") && current !== commit
    && releasesOf(source).some(release => release?.sourceCommit === commit);
}

async function followSite(host, sourceId, { commit, initial, source, wait }) {
  let result = initial;
  let requested = false;
  let earlierFailure;
  while (!wait.signal.aborted && wait.remaining()) {
    try { result = initial ?? await readSite(host, sourceId, wait.signal); }
    catch (error) {
      if (!wait.signal.aborted) throw error;
      break;
    }
    initial = undefined;
    const site = result.site;
    commit ||= site?.sourceCommit || undefined;
    if (commit && site?.sourceCommit === commit) requested = true;
    if (site?.status !== "failed") earlierFailure = undefined;
    else if (site.sourceCommit !== commit) earlierFailure = site;
    const siteDeployment = observeSite(site, commit, { requested, earlierFailure });
    if (siteDeployment.status !== "pending") return { ...result, siteDeployment };
    if (commit && site.sourceCommit && !requested) {
      // The wait may start after the requested commit was skipped. Look for
      // publication evidence before treating a different site commit as newer.
      const signal = AbortSignal.any([wait.signal, AbortSignal.timeout(pollIntervalMs)]);
      const sourceView = source ?? await host.source(sourceId, { signal }).catch(() => null);
      if (sourceSupersededCommit(sourceView, commit)) return { ...result, siteDeployment: supersededSite(commit) };
    }
    source = undefined;
    await delay(Math.min(pollIntervalMs, wait.remaining()));
  }
  return { apiVersion: 1, ...result, siteDeployment: wait.timeout(commit) };
}

export async function requestSiteContent(request, sourceId, { action, collection, entryId, body, cursor, limit }) {
  if (!siteUuid.test(sourceId)) throw new Error("Invalid site source ID.");
  const prefix = `/${sourceId}/site/content`;
  if (collection !== undefined && !/^[a-z][a-z0-9_]{0,62}$/.test(collection)) throw new Error("Invalid collection name.");
  if (entryId !== undefined && !/^[a-zA-Z0-9_-]{1,128}$/.test(entryId)) throw new Error("Invalid entry ID.");
  const list = action === "list", draft = action === "draft", publish = action === "publish";
  if (!["list", "read", "preview", "draft", "publish"].includes(action) || (!list && !collection)
    || (!list && !draft && !entryId) || (list && entryId)) throw new Error(SITE_CONTENT_USAGE);
  const discovery = await request("GET", prefix, undefined, "sources");
  if (!discovery.available) throw new Error("Site content editing is unavailable.");
  if (discovery.version !== 1 || discovery.sourceId !== sourceId || !siteUuid.test(discovery.siteId) || !siteUuid.test(discovery.principalId)) {
    throw new Error("The host returned invalid site content discovery.");
  }
  let suffix = `${prefix}/${discovery.siteId}/collections`;
  if (collection) suffix += `/${collection}/entries`;
  if (entryId) suffix += `/${entryId}`;
  if (action === "preview" || publish) suffix += `/${action}`;
  const query = new URLSearchParams();
  if (cursor !== undefined) query.set("cursor", cursor);
  if (limit !== undefined) query.set("limit", String(limit));
  if (query.size) suffix += "?" + query;
  const method = draft ? (entryId ? "PATCH" : "POST") : publish ? "POST" : "GET";
  return request(method, suffix, body, "sources", { contentPrincipal: discovery.principalId });
}

export async function runSiteCommand(command, host, { sourceId, systemId, waitSite, commit, timeoutMs, siteContent }) {
  const wait = waitSite && command === "site-show" ? siteWait(timeoutMs) : undefined;
  const signal = wait?.signal ?? AbortSignal.timeout(30_000);
  try {
    const target = sourceId ?? (systemId ? (await host.source(systemId, { signal })).source?.id : undefined);
    if (!siteUuid.test(target ?? "")) throw new Error("Provide a valid --source-id UUID for this hosted source.");
    const id = target.toLowerCase();
    if (command === "site-content") return await host.siteContent(id, siteContent);
    if (command === "site-retry") return await retrySite(host, id);
    return wait ? await followSite(host, id, { commit, wait }) : await readSite(host, id, signal);
  } catch (error) {
    if (!wait?.signal.aborted) throw error;
    return { apiVersion: 1, siteDeployment: wait.timeout(commit) };
  }
}

export async function reportPublishedSite(host, publication, { waitSite, timeoutMs }) {
  const sourceId = publication.sourceId ?? publication.result?.sourceId;
  if (!siteUuid.test(sourceId ?? "")) {
    return { siteDeployment: { status: "unknown", error: "The publication did not return a source ID." } };
  }
  const wait = waitSite ? siteWait(timeoutMs) : null;
  const signal = wait?.signal ?? AbortSignal.timeout(30_000);
  let view;
  let commit;
  let siteError;
  try {
    try {
      view = await readSite(host, sourceId, signal);
      if (!view.site || view.site.status === "deleted") return { site: null };
    } catch (error) {
      if (error.status === 404 && error.details?.error === "Sites are not enabled") return { site: null };
      signal.throwIfAborted();
      siteError = error;
    }
    // The v1 publication receipt names the immutable release by ID. Reading
    // its commit from the release history also works after main advances.
    const source = await host.source(sourceId, { signal });
    const receipt = publication.result?.publication;
    const releaseId = receipt?.version_id ?? publication.id;
    const publishedCommit = releasesOf(source).find(release => release?.id === releaseId)?.sourceCommit;
    if (!siteCommit.test(publishedCommit ?? "")) throw new Error("The published commit was not found in the source's release history.");
    commit = publishedCommit;
    if (siteError) throw siteError;
    return wait ? await followSite(host, sourceId, { commit, initial: view, source, wait })
      : { ...view, siteDeployment: observeSite(view.site, commit) };
  } catch (error) {
    const siteDeployment = wait?.signal.aborted ? wait.timeout(commit)
      : { sourceCommit: commit ?? null, status: "unknown", error: (siteError ?? error).message };
    return { ...view, siteDeployment };
  }
}

const quotePortal = portal => "'" + portal.replaceAll("'", "'\\''") + "'";

export function siteFollowCommand(cli, sourceId, portal, commit) {
  if (!siteUuid.test(sourceId ?? "") || !siteCommit.test(commit ?? "")) return null;
  return `${cli} site show --source-id ${sourceId} --portal-url ${quotePortal(portal)} --wait --commit ${commit}`;
}

export const PUBLICATION_USAGE = "  timds publication show PUBLICATION_ID [--portal-url URL] [--json]";
export const isPublicationId = value => typeof value === "string" && /^[a-z0-9][a-z0-9_-]*$/i.test(value);

/** The read-only command that reports a publication's state later. */
export function publicationCheckCommand(cli, publicationId, portal) {
  if (!isPublicationId(publicationId)) {
    throw new Error("TimDS host returned an invalid publication ID");
  }
  return `${cli} publication show ${publicationId} --portal-url ${quotePortal(portal)}`;
}

/** The fields of a host publication answer that are present, one per line. */
export function describePublication(publication) {
  const result = publication.result && typeof publication.result === "object" ? publication.result : {};
  const lines = [`Publication ${publication.id}: ${publication.status ?? "unknown"}${publication.stage ? ` (${publication.stage})` : ""}`];
  for (const [label, value] of [
    ["Submission", publication.submissionId], ["Version", result.version], ["Error", publication.error],
    ["Public root", result.publicRoot], ["Source", publication.sourceId ?? result.sourceId],
    ["Source commit", publication.sourceCommit ?? result.sourceCommit],
  ]) if (value !== undefined && value !== null && value !== "") lines.push(`${label}: ${value}`);
  if (publication.siteFollowCommand) lines.push(`Follow: ${publication.siteFollowCommand}`);
  return lines.map(terminalText);
}

// Keep outside service text lossless in JSON without sending C1 controls to the terminal.
export const terminalJson = value => JSON.stringify(value, null, 2).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
  char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));

export const terminalText = value => stripVTControlCharacters(String(value)).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");

export function describeSite({ site, siteDeployment, operationId, siteFollowCommand }, { history = true } = {}) {
  const lines = [];
  if (operationId) lines.push(`Retry accepted for site operation ${operationId}.`);
  if (siteDeployment) {
    const { sourceCommit, status, stage, error } = siteDeployment;
    lines.push(`Site deployment${sourceCommit ? ` ${sourceCommit}` : ""}: ${status}${stage ? ` (${stage})` : ""}`);
    if (error) lines.push(error);
  }
  if (site) {
    lines.push(`Site: ${site.status}`, `URL: ${site.url || "—"}`, `Requested commit: ${site.sourceCommit || "—"}`,
      `Deployed commit: ${site.deployedCommit || "—"}`, `Stage: ${site.stage || "—"}`);
    if (site.error && site.error !== siteDeployment?.error) lines.push(`Error: ${site.error}`);
    const deployments = history ? site.deployments : site.deployments.filter(item => item.sourceCommit === siteDeployment?.sourceCommit);
    if (deployments.length) lines.push(history ? "Recent deployments:" : "Published commit's deployment:");
    for (const { sourceCommit, status, stage, updatedAt, error, buildOutput } of deployments) {
      lines.push(`  ${sourceCommit}  ${status}${stage ? ` (${stage})` : ""}${updatedAt ? `  ${updatedAt}` : ""}`);
      if (error) lines.push(`  ${error}`);
      if (status === "failed" && stage === "build" && buildOutput) lines.push("Build output:", buildOutput);
    }
  } else if (!siteDeployment) lines.push("No hosted site is provisioned for this source.");
  if (siteFollowCommand) lines.push(`Follow: ${siteFollowCommand}`);
  return lines.map(terminalText);
}

export function describeSessionDiagnostics({ state, startupError, dev, dependencyCache, siteDependencyCache, wakeStartedAt, wakePhases }) {
  const lines = [`Live runtime: ${state || "unknown"}`, `Site preview: ${dev?.site || "unreported"}`];
  if (startupError) lines.push(`Startup error: ${JSON.stringify(startupError)}`);
  if (dev?.state) lines.push(`Dev server: ${dev.state}${dev.reason ? ` (${dev.reason})` : ""}${dev.exitCode != null ? ` (exit ${dev.exitCode})` : ""}`);
  if (dependencyCache?.state) lines.push(`Dependency cache: ${dependencyCache.state}`);
  if (siteDependencyCache?.state) lines.push(`Site dependency cache: ${siteDependencyCache.state}`);
  if (wakeStartedAt) lines.push(`Last wake: ${wakeStartedAt}`);
  if (wakePhases && Object.keys(wakePhases).length) {
    lines.push("Wake phases:", ...Object.entries(wakePhases).map(([name, ms]) => `  ${name}: ${ms} ms`));
  }
  if (dev?.output) lines.push("Dev output:", dev.output);
  return lines.map(terminalText);
}
