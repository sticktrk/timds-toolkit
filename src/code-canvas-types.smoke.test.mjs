import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

test("a TypeScript canvas client can use the packed session and render APIs", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "timds-canvas-types-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { stdout } = await exec("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", directory], {
    cwd: packageRoot, maxBuffer: 10 * 1024 * 1024,
  });
  const installed = path.join(directory, "node_modules/@dtconcepts/timds");
  await mkdir(installed, { recursive: true });
  await exec("tar", ["-xzf", path.join(directory, JSON.parse(stdout)[0].filename), "-C", installed, "--strip-components=1"]);
  // Reuse the locked dependency installation. Both tsc and Node resolve the toolkit from the tarball.
  await symlink(path.join(packageRoot, "node_modules"), path.join(installed, "node_modules"), "dir");
  await symlink(path.join(packageRoot, "node_modules/@types"), path.join(directory, "node_modules/@types"), "dir");
  const client = path.join(directory, "canvas.mts");
  await writeFile(client, `
import { cleanPortalUrl, loginWithHost, resolveAccessToken } from "@dtconcepts/timds/auth";
import { createHostProvider, materializeHostedSnapshot, runHostedCommand, type HostedCommandOptions, type HostedFile, type SnapshotRevision } from "@dtconcepts/timds/hosted";
import { renderSite } from "@dtconcepts/timds/viewer";
import { renderDesigns } from "@dtconcepts/timds/designs";

export async function signIn(portal: string, notify: (url: string, redirect: string) => void) {
  return loginWithHost(portal, { flow: "oauth", onAuthorization: auth => notify(auth.verificationUrl, auth.redirectUri) });
}

interface CachedDraft { apiVersion: 1; session: SnapshotRevision; files: HostedFile[] }

export async function reopen(root: string, snapshot: CachedDraft, url: string) {
  const restored = await materializeHostedSnapshot(root, snapshot, { kind: "hosted", apiVersion: 1, url });
  return restored.session.baseRevision;
}

export async function join(portalUrl: string, root: string, sessionId: string): Promise<string> {
  const joined = await runHostedCommand("join", { portalUrl, root, sessionId });
  return joined.session.id;
}

export async function readActiveWork(portalUrl: string, systemId: string, token: string) {
  const host = createHostProvider({ url: portalUrl, token });
  await host.activeWork(systemId, { brief: true });
  return runHostedCommand("active-work", { portalUrl, systemId, token, brief: true });
}

export async function readPage(portalUrl: string, systemId: string, key: string, after: number) {
  const page = await runHostedCommand("agent-events", { portalUrl, systemId, agent: { key, after, onePage: true } });
  const last: number = page.events.at(-1)?.seq ?? after;
  return { last, more: page.hasMore };
}

export async function addManager(portalUrl: string, systemId: string, token: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const { agent } = await host.createAgent(systemId, { name: "Manager", role: "client" });
  const paused: boolean | undefined = agent.paused;
  const result = await runHostedCommand("agent-create", { portalUrl, systemId, agent: { name: "Manager", role: "client" } });
  // @ts-expect-error Ordinary agents still require a key.
  await host.createAgent(systemId, { name: "Writer" });
  // @ts-expect-error The same rule applies to the command adapter.
  await runHostedCommand("agent-create", { portalUrl, systemId, agent: { name: "Writer" } });
  return { paused, key: result.agent.key };
}

export async function enableRecruitment(portalUrl: string, systemId: string, key: string, eventId: string) {
  const status = await runHostedCommand("agent-status", { portalUrl, systemId, agent: { key } });
  if (status.team?.limit !== 0 || status.team.used !== 0) return;
  const event = { eventId, kind: "team_limit", body: "1" } as const;
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { key, event } });
  // @ts-expect-error A recruitment grant needs the recipient's key.
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { event } });
}

export async function companyTools(portalUrl: string, systemId: string, key: string, url: string, value: string) {
  const company = { url, value };
  const receipt = await runHostedCommand("agent-company", { portalUrl, systemId, agent: { key, company } });
  const configured: boolean = receipt.configured;
  // @ts-expect-error A company connection must target one explicitly named agent.
  await runHostedCommand("agent-company", { portalUrl, systemId, agent: { company } });
  const host = createHostProvider({ url: portalUrl, token: "synthetic" });
  await host.changeAgentCompany(systemId, key, { url, remove: true });
  // @ts-expect-error Disconnect never carries a key value.
  await host.changeAgentCompany(systemId, key, { url, value, remove: true });
  return configured;
}

export async function checkTeam(portalUrl: string, systemId: string, key: string, eventId: string) {
  const options = { portalUrl, systemId, agent: { key } };
  const status = await runHostedCommand("agent-status", options);
  const archivedBy: string | undefined = status.archivedBy;
  const management: boolean | undefined = status.team?.management;
  const tools = await runHostedCommand("agent-tools", options);
  const contactSummary: true | undefined = tools.contactSummary;
  const event = { eventId, kind: "team_management", body: "off" } as const;
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { key, event } });
  // @ts-expect-error Management changes must name the agent.
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { event } });
  return { archivedBy, management, contactSummary };
}

export async function answerClient(portalUrl: string, systemId: string, key: string, eventId: string, body: string,
  target: { sourceId: string; id: string; generation?: string; askSeq: number }) {
  const status = await runHostedCommand("agent-status", { portalUrl, systemId, agent: { key } });
  const paused: boolean = status.paused;
  if (status.sourceId !== target.sourceId || status.held) return;
  if (status.agent?.role !== "client" || status.agent.id !== target.id || status.pausedBy === "webmaster" || paused) return;
  const pair = status.webmaster;
  if (pair?.generation !== target.generation) return;
  if (pair && (pair.channel !== "messages" || pair.role !== "manager" || !pair.enabled)) return;
  const ask = status.openAsks?.find(row => row.to === "client" && row.seq === target.askSeq);
  if (pair && (ask?.delivery !== "sent" || !ask.sentAt)) return;
  if (ask) await runHostedCommand("agent-append", { portalUrl, systemId, agent: { key,
    event: { eventId, kind: "answer", voice: "client", refs: { askSeq: ask.seq }, body },
  } });
  // @ts-expect-error A client's words cannot be sent to an inferred ordinary agent.
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { event: { eventId, kind: "note", voice: "client", body } } });
  // @ts-expect-error A delivery receipt also needs the manager's key.
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { event: { eventId, kind: "sent", refs: { messageSeq: 3 } } } });
  // @ts-expect-error Opting out must target the manager explicitly.
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { event: { eventId, kind: "paused", body: "Client opted out" } } });
}

export async function readInitiatives(portalUrl: string, systemId: string, token: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const page = await host.agentInitiatives(systemId);
  const ideas: string[] = page.items.map(item => item.idea);
  const offset = page.offset + page.items.length;
  const next = await runHostedCommand("agent-initiatives", { portalUrl, systemId, token, agent: { offset } });
  const item: (typeof next.items)[number] = { id: "example", revision: 1, createdAt: "2026-12-01T10:00:00Z", idea: "Weekend visits" };
  // @ts-expect-error Initiative history belongs to the system.
  await runHostedCommand("agent-initiatives", { portalUrl, systemId, token, agent: { key: "lead" } });
  return { ideas, item, feedback: next.items[0]?.feedback };
}

export async function readDecisions(portalUrl: string, systemId: string, token: string, eventId: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const { items, nextCursor } = await host.agentDecisions(systemId, { to: "client", status: "open" });
  const all = await runHostedCommand("agent-decisions", { portalUrl, token, agent: { all: true, limit: 10 } });
  const cursor: string | null = all.nextCursor;
  const outcome: "approved" | undefined = all.items[0]?.outcome;
  if (nextCursor) await runHostedCommand("agent-decisions", { portalUrl, systemId, token, agent: { to: "client", status: "open", cursor: nextCursor } });
  const decision = items[0];
  if (!decision) return;
  const key = decision.agent.key;
  const event = { eventId, kind: "expired", refs: { askSeq: decision.seq } } as const;
  const receipt = await runHostedCommand("agent-append", { portalUrl, systemId, token, agent: { key, event } });
  // @ts-expect-error A decision withdrawal does not carry a client voice.
  await host.appendAgentEvent(systemId, key, { ...event, voice: "client" });
  // @ts-expect-error Decision pages span agents.
  await runHostedCommand("agent-decisions", { portalUrl, systemId, agent: { key } });
  return { cursor, outcome, message: decision.ask?.status, withdrawn: receipt.event.refs.askSeq };
}

export async function answerDecision(portalUrl: string, systemId: string, key: string, token: string, eventId: string, askSeq: number, approve: boolean) {
  const host = createHostProvider({ url: portalUrl, token });
  const answer = { eventId, kind: "answer", body: "Wait.", refs: { askSeq } } as const;
  const approval = { ...answer, body: "Proceed.", outcome: "approved" } as const;
  const event = approve ? approval : answer;
  const receipt = await runHostedCommand("agent-append", { portalUrl, systemId, token, agent: { key, event } });
  await runHostedCommand("agent-append", { portalUrl, systemId, token, agent: { event: answer } });
  // @ts-expect-error Explicit approval must name the agent.
  await runHostedCommand("agent-append", { portalUrl, systemId, token, agent: { event: approval } });
  // @ts-expect-error A conditional answer may still be an approval.
  await runHostedCommand("agent-append", { portalUrl, systemId, token, agent: { event } });
  // @ts-expect-error A coordinator cannot approve on behalf of an administrator.
  await host.appendAgentEvent(systemId, key, { ...approval, voice: "coordinator" });
  // @ts-expect-error A note cannot approve a decision.
  await host.appendAgentEvent(systemId, key, { ...approval, kind: "note" });
  const outcome: string | undefined = receipt.event.data?.outcome;
  return outcome;
}

export async function connectLead(portalUrl: string, systemId: string, token: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const input = { action: "activate", manager: "contact", lead: "lead", channel: "messages" } as const;
  // @ts-expect-error A direct line and a website editor are separate activation choices.
  await host.configureWebmaster(systemId, { ...input, editor: "editor" });
  const status = await host.configureWebmaster(systemId, input);
  if (status.assignment?.editor !== null || !status.lead?.ready) return;
  return (await host.agentStatus(systemId, status.assignment.manager)).webmaster?.direct;
}

export async function connectSlack(portalUrl: string, systemId: string, token: string, mentionsOnly: boolean) {
  const host = createHostProvider({ url: portalUrl, token });
  const input = { action: "activate", manager: "contact", channel: "slack" } as const;
  const slack = { teamId: "TEXAMPLE", channelId: "CEXAMPLE" };
  // @ts-expect-error Slack requires a workspace.
  await host.configureWebmaster(systemId, { ...input, lead: "lead" });
  // @ts-expect-error Slack is available only on direct lead assignments.
  await host.configureWebmaster(systemId, { ...input, editor: "editor", slack });
  const status = await host.webmaster(systemId);
  if (!status.assignment) {
    if (mentionsOnly) return host.configureWebmaster(systemId, { ...input, lead: "lead", slack: { teamId: slack.teamId } });
    return host.configureWebmaster(systemId, { ...input, lead: "lead", slack });
  }
  if (status.assignment.channel !== "slack" || !status.slack?.delivery) return;
  if (status.slack.delivery.state === "retry") return "wait";
  if (status.slack.delivery.state === "failed") return "check app access";
  if (status.slack.delivery.state !== "uncertain") return;
  const { events } = await host.agentEvents(systemId, status.assignment.manager);
  const event = events.find(item => item.seq === status.slack?.delivery?.messageSeq);
  const noteSeq: number | undefined = event?.data?.slack?.noteSeq ?? event?.refs.noteSeq;
  const thread: string | undefined = events.find(item => item.seq === noteSeq)?.data?.slack?.threadTs;
  if (status.slack.channelId === null && !thread) return;
  const sent = { action: "reconcile", generation: status.assignment.generation, messageId: status.slack.delivery.messageId, outcome: "sent", messageTs: "1733000123.000456" } as const;
  // @ts-expect-error An unsent message has no Slack timestamp.
  await host.configureWebmaster(systemId, { ...sent, outcome: "unsent" } as const);
  // @ts-expect-error Owner copy revisions are for unsent email.
  await host.configureWebmaster(systemId, { ...sent, ownerCopyRevision: 1 });
  return host.configureWebmaster(systemId, sent);
}

export async function connectWebmaster(portalUrl: string, systemId: string, token: string, email: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const { assignment } = await host.webmaster(systemId);
  if (!assignment) return host.configureWebmaster(systemId, { action: "activate", manager: "contact", editor: "editor", channel: "email" });
  const status = await runHostedCommand("agent-webmaster", { portalUrl, systemId, token });
  const generation: string = assignment.generation;
  if (status.assignment?.generation !== generation || !status.editor?.ready || status.mail?.state !== "unlinked") return;
  const manager = await host.agentStatus(systemId, assignment.manager);
  const charter: string | undefined = manager.charter?.webmaster;
  if (manager.webmaster?.generation !== generation || !charter) return;
  const webmaster = { action: "invite", generation, email, timeZone: "UTC" } as const;
  const invited = await runHostedCommand("agent-webmaster-configure", { portalUrl, systemId, token, agent: { webmaster } });
  // @ts-expect-error Revocation requires the generation the owner saw.
  await host.configureWebmaster(systemId, { action: "revoke" });
  // @ts-expect-error A configuration write requires an explicit operation.
  await runHostedCommand("agent-webmaster-configure", { portalUrl, systemId, token });
  return { handoff: invited.mail?.delivery?.messageId, review: invited.review?.status, question: invited.question?.delivery };
}

export async function requeueConfirmedUnsent(portalUrl: string, systemId: string, token: string, generation: string, messageId: string, ownerCopyRevision: number) {
  const host = createHostProvider({ url: portalUrl, token });
  const input = { action: "reconcile", generation, messageId, ownerCopyRevision } as const;
  // @ts-expect-error A confirmed handoff cannot change recipients.
  await host.configureWebmaster(systemId, { ...input, outcome: "accepted" } as const);
  return host.configureWebmaster(systemId, { ...input, outcome: "unsent" } as const);
}

export async function upgradeMessages(portalUrl: string, systemId: string, token: string, inviteId: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const manager = await host.agentStatus(systemId, "contact");
  const webmaster = { action: "upgrade", channel: "messages", manager: "contact", editor: "editor", inviteId, managerSeq: manager.latestSeq } as const;
  const direct = { ...webmaster, lead: "lead" };
  // @ts-expect-error Upgrading a connected Messages manager requires a website pair without a lead.
  await host.configureWebmaster(systemId, direct);
  // @ts-expect-error The first assignment has no previous generation.
  await host.configureWebmaster(systemId, { ...webmaster, generation: "previous" });
  // @ts-expect-error An upgrade preserves a Messages connection.
  await host.configureWebmaster(systemId, { ...webmaster, channel: "email" });
  return runHostedCommand("agent-webmaster-configure", { portalUrl, systemId, token, agent: { webmaster } });
}

export function dispatch<C extends string>(command: C, options: HostedCommandOptions) {
  return runHostedCommand(command, options);
}

export async function readSpend(portalUrl: string, systemId: string, key: string, token: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const status = await host.agentStatus(systemId, key);
  const current: number | undefined = status.wake?.spend?.usd?.low;
  const worker = status.lastWake?.spend?.assignments?.[0];
  const workerHigh: number | undefined = worker?.spend?.usd?.high;
  const task = status.openTasks?.[0].cost;
  const priced: number | undefined = task?.pricedWakes;
  const total: number | undefined = task?.usd?.high;
  const page = await host.agentEvents(systemId, key);
  const latest = page.events.findLast(event => event.kind === "wake_ended");
  const partial: boolean | undefined = latest?.data?.spend?.partial;
  return { current, workerHigh, priced, total, partial };
}

export async function publishTree(portalUrl: string, systemId: string, key: string, token: string) {
  const host = createHostProvider({ url: portalUrl, token });
  const { tree, current } = await runHostedCommand("agent-tree", { portalUrl });
  if (!tree || !current) return;
  const receipt = await runHostedCommand("agent-tree-publish", { portalUrl, agent: { tree, note: "Reviewed" } });
  const version = receipt.version.id;
  const saved = await runHostedCommand("agent-tree-version", { portalUrl, agent: { version } });
  const activated = await runHostedCommand("agent-tree-activate", { portalUrl, agent: { version, expectedCurrent: current.id } });
  const species = saved.tree.species[0].key;
  const assigned = await runHostedCommand("agent-species", { portalUrl, systemId, agent: { key, species } });
  const status = await host.agentStatus(systemId, key);
  const inherited: string | null | undefined = status.species?.text;
  const gatewayDefault: true | undefined = (await host.agentTools(systemId, key)).gatewayDefault;
  await host.setAgentSpecies(systemId, key, null);
  // @ts-expect-error An activation must identify a published version.
  await runHostedCommand("agent-tree-activate", { portalUrl, agent: { expectedCurrent: current.id } });
  // @ts-expect-error Clearing a species requires explicit null.
  await runHostedCommand("agent-species", { portalUrl, systemId, agent: { key } });
  return { inherited, gatewayDefault, species: assigned.agent.species, changed: activated.changed, genome: status.lastWake?.genome };
}

export async function writeToAgent(command: "agent-create" | "agent-rename", portalUrl: string, systemId: string, eventId: string) {
  const result = await runHostedCommand(command, { portalUrl, systemId, agent: { key: "writer", name: "Writer" } });
  await runHostedCommand("agent-append", { portalUrl, systemId, agent: { event: { eventId, kind: "note", body: "Review the colors." } } });
  return result.agent.key;
}

export async function preview(url: string, id: string, root: string) {
  const portal = cleanPortalUrl(url);
  const host = createHostProvider({ url: portal, resolveToken: options => resolveAccessToken(portal, options) });
  const snapshot = await host.pull(id);
  const draft = await host.draftSnapshot(snapshot.session.systemId, "draft");
  const rolling: boolean | undefined = (await host.submissions(snapshot.session.systemId)).rollingPublish;
  const current = await runHostedCommand("submissions", { root, portalUrl: portal });
  const hostDefault: boolean | undefined = current.rollingPublishDefault;
  const override: boolean | null | undefined = current.rollingPublishOverride;
  const changes = await runHostedCommand("submit", { root, autoPublish: false, dryRun: true });
  const review: boolean | undefined = changes.autoPublish;
  const queued = await host.submit(id, { ...changes, autoPublish: true });
  const choice: boolean | undefined = queued.submission?.autoPublish;
  const selected: boolean | undefined = current.submissions[0]?.autoPublish;
  // @ts-expect-error Only a boolean can override automatic publication.
  await host.submit(id, { ...changes, autoPublish: "false" });
  const publication: string | undefined = current.submissions[0]?.publicationId;
  const draftSystem: string | undefined = draft.session.systemId;
  const diagnostics = await host.diagnostics(id);
  const apiVersion: 1 = diagnostics.apiVersion;
  const revision: string = snapshot.session.baseRevision;
  const encoding: "base64" = snapshot.files[0].encoding;
  // @ts-expect-error File content is encoded text.
  const invalid: Uint8Array = snapshot.files[0].content;
  const applied = await materializeHostedSnapshot(root, snapshot, { kind: "hosted", url: portal, apiVersion: 1 });
  if (!applied.applied) throw new Error("Could not apply " + revision);
  const published = await renderSite(root);
  const pages: Map<string, string> = published.files;
  const tokenLabel: string | undefined = published.tokens.color?.ink?.label;
  const site = await renderSite(root, { sourceMap: true });
  const designs = await renderDesigns({ designSystemRoot: root, sourceMap: true });
  const entries = Object.values(site.sourceMap.entries);
  if (designs) entries.push(...Object.values(designs.sourceMap.entries));
  const substring = (source: string) => source.slice(entries[0].start, entries[0].end);
  // @ts-expect-error Source offsets are numbers.
  const badOffset: string = entries[0].end;
  return { pages, entries, substring, encoding, draftSystem, apiVersion, tokenLabel };
}

if (cleanPortalUrl("https://example.test/path") !== "https://example.test") throw new Error("Unexpected portal");
`);
  await exec(process.execPath, [
    require.resolve("typescript/bin/tsc"), "--strict", "--module", "NodeNext",
    "--target", "ES2023", "--types", "node", client,
  ], { cwd: directory });
  await exec(process.execPath, ["canvas.mjs"], { cwd: directory });
});
