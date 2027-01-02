import type { Buffer } from "node:buffer";

export const HOST_API_VERSION: 1;
export const SESSION_FILE: ".timds/session.json";

export interface HostedProviderConfig {
  kind: "hosted";
  url: string;
  apiVersion: 1;
}
export type WorkspaceProvider = HostedProviderConfig | { kind: "local" | "git" };

export interface HostedFile {
  path: string;
  encoding: "base64";
  content: string;
  mode?: "100644" | "100755" | "120000";
}

/** Drafts are materialized from a session-shaped revision that may omit the system identity. */
export interface SnapshotRevision {
  id: string;
  systemId?: string;
  baseRevision: string;
  status?: string;
  lastUpdateHash?: string | null;
  sourceId?: string;
  liveUrl?: string | null;
  expiresAt?: string | null;
}

export interface HostedSession extends SnapshotRevision {
  systemId: string;
  status: string;
}

export type HostedConflict = string | { path: string; key?: string; base?: unknown; mine?: unknown; theirs?: unknown };

/** Versioned responses may contain additional fields supplied by the host. */
export interface HostResponse {
  apiVersion: 1;
  [field: string]: unknown;
}

export interface HostedSnapshot<S extends SnapshotRevision = HostedSession> extends HostResponse {
  session: S;
  files: HostedFile[];
  conflicts?: HostedConflict[];
}

export type AppliedSnapshot<S extends SnapshotRevision = HostedSession> = HostedSnapshot<S> & { applied: boolean; conflicts: HostedConflict[] };

export interface HostedChanges {
  baseRevision: string;
  lastUpdateHash: string;
  changedFiles: HostedFile[];
  deletedPaths: string[];
  note?: string;
  mainRevision?: string;
  resolvedPaths?: string[];
}

export interface HostedSubmitInput extends HostedChanges {
  /** Override Rolling publish for this submission to main. Omit to inherit. */
  autoPublish?: boolean;
}

export interface HostedChangeResult extends HostResponse {
  session?: HostedSession;
  files?: HostedFile[];
  submission?: { id: string; previewUrl?: string | null; autoPublish?: boolean; publicationId?: string };
  checkCommand?: string;
  conflicts?: HostedConflict[];
  mainRevision?: string;
  stale?: boolean;
  applied?: boolean;
  /** Paths edited locally while the host processed the request. A returned submission still stands. */
  localConflicts?: string[];
  /** An accepted save could not be fully applied to the local folder. */
  localSyncError?: string;
}

export interface HostPrincipal {
  id: string;
  name: string;
  type: string;
  admin?: boolean;
  /** On /me when personal Designer Request runners are available. */
  personalRunners?: true;
  runnerOrigin?: string;
  /** When pairing is disabled, sources where this user can still disconnect. */
  pairedRunnerSources?: string[];
}
export interface HostedSystem {
  id: string;
  systemId: string;
  name: string;
  stage?: string;
}

type HostObject = Record<string, unknown>;
type SiteContentOptions = {
  action: "list" | "read" | "draft" | "preview" | "publish";
  collection?: string;
  entryId?: string;
  body?: HostObject;
  cursor?: string;
  limit?: number;
};
type AgentServer = { name: string; url: string; key: string; tools?: string[] };
type AgentCompanyChange = { url: string } & ({ value: string; remove?: never } | { remove: true; value?: never });
type AgentCompanyReceipt = HostResponse & { configured: boolean };
/** An agent's use of the host's tool gateway. execute cannot be combined with pathPrefixes. */
type AgentGatewayPolicy = { enabled: boolean; execute?: boolean; pathPrefixes?: string[] };
type AgentToolsResponse = HostResponse & {
  sourceId: string;
  servers: AgentServer[];
  keys: { name: string; updatedAt: string }[];
  /** Present while the host offers the tool gateway, or while this agent is still opted in. */
  gateway?: AgentGatewayPolicy;
  gatewayDefault?: true;
  /** The agent has stored grants. Check list_apps for live accounts. */
  openconnector?: true;
  /** @deprecated Only older hosts report company Executor grants. */
  executor?: true;
  contactSummary?: true;
};
type SignalOptions = { signal?: AbortSignal };
type CurrentSubmissions = HostResponse & {
  /** Whether this principal may publish manually. */
  canPublish: boolean;
  /** Effective publish-on-submit default. Older hosts may omit these settings. */
  rollingPublish?: boolean;
  /** The host-wide default. */
  rollingPublishDefault?: boolean;
  /** This system's override, or null to inherit the host-wide default. */
  rollingPublishOverride?: boolean | null;
  submissions: Array<{ id: string; sessionId: string; status: string; autoPublish?: boolean; publicationId?: string; publication?: { id: string } | null }>;
};
type SessionStatus = HostResponse & {
  session: Omit<HostedSession, "baseRevision"> & { baseRevision?: string };
  submissions?: Array<{ id: string; status: string; previewUrl?: string | null; autoPublish?: boolean; publicationId?: string }>;
};
type EventPageOptions = { after?: number; limit?: number };
type SessionDiagnostics = HostResponse & {
  /** The provider normalizes the version header into apiVersion for header-only responses. */
  state: string;
  dev?: { state?: string; site?: string; reason?: string; exitCode?: number | null; output?: string } | null;
  dependencyCache?: { state: string } | null;
  siteDependencyCache?: { state: string } | null;
  wakeStartedAt?: string | null;
  wakePhases?: Record<string, number> | null;
};
type WorkstreamResponsibility = {
  /** One line safe for teammate rosters, up to 240 characters. */
  purpose: string;
  cadenceSeconds?: number | null;
};
type LegacyWorkstreamDetails = { objective: string; measure: string; evidenceSource: string };
type WorkstreamInput = WorkstreamResponsibility & { name?: string; reviewAccess?: "read" | "edit" | "publish" } & (
  /** Omit charter to preserve it on edits. Transfer review requires an explicit value, even when empty. */
  | ({ objective?: never; measure?: never; evidenceSource?: never } & (
    | { charter?: string; reviewGeneration?: never }
    | { charter: string; reviewGeneration: number }
  ))
  | (LegacyWorkstreamDetails & { charter?: never; reviewGeneration?: number })
);
type Workstream = WorkstreamResponsibility & LegacyWorkstreamDetails & {
  /** Authoritative private guidance, even when empty. Only older hosts omit it. */
  charter?: string;
  state: "active" | "suspended" | "retiring" | "retired";
  /** Current registration generation for private Client Agent routes. Older hosts omit it. */
  generation?: number;
  reviewGeneration?: number;
  remaining: ("execution" | "initiatives" | "source" | "company")[];
  nextCheckAt?: string | null;
  lastAssessment?: { at: string; body: string | null; blocker: boolean } | null;
};
type HostAgent = { workstream?: Workstream; sourceAccess?: "read" | "edit" | "publish"; id: string; key: string; handle?: string; name: string; role?: "client" | null; paused?: boolean; createdAt?: string; createdBy?: string | null; openAskCount?: number; openTaskCount?: number; oldestAskAt?: string | null; species?: string | null };
/** A new client manager starts paused. Slack and multi-channel activation start it immediately. */
type AgentCreateInput = { name: string } & ({ key: string; role?: "client" } | { key?: string; role: "client" });
type InitiativeAggregate = { count: number; costCents?: number };
type AgentInitiative = {
  workstreamId?: string | null; expectedEffect?: string; assignmentPending?: boolean; reviewAt?: string | null;
  lastVerdict?: {
    at: string; outcome: "improved" | "unchanged" | "worse" | "inconclusive" | "blocked";
    baseline?: InitiativeAggregate; observed?: InitiativeAggregate; nextReviewAt?: string;
  };
  id: string; revision: number; createdAt: string; idea: string;
  feedback?: "prepare" | "later" | "decline"; reason?: string; feedbackAt?: string;
};
type InitiativePage = { items: AgentInitiative[]; total: number; offset: number };
type AgentMemoryFilters = { kind?: "guidance" | "finding"; q?: string; before?: number };
export type AgentMemoryPage = HostResponse & {
  sourceId: string;
  items: Array<{ id: number; kind: "guidance" | "finding"; at: string; body: string; agentKey?: string; eventSeq?: number }>;
  hasMore: boolean;
  unresolved?: Array<{ id: number; agentKey: string; eventSeq: number; at: string; status: "unavailable" | "lapsed" }>;
};
export type AgentMemoryChange =
  | { action: "add"; operationId: string; body: string }
  | { action: "share"; operationId: string; agentId: string; eventSeq: number }
  | { action: "withdraw"; id: number };
type AgentMemoryReceipt = HostResponse & { sourceId: string; id: number };
type AgentMemoryShareByKey = { action: "share"; operationId: string; eventSeq: number; agentId?: never };
export type AgentDecision = {
  id: string; seq: number; to: "founder" | "client"; status: "open" | "decided" | "withdrawn";
  question: string | null; answer?: string | null; createdAt: string; updatedAt: string; updatedBy?: string;
  /** Explicit founder approval, visible only while both the question and answer are visible. */
  outcome?: "approved";
  taskSeq?: number; initiativeId?: string; clientSeq?: number;
  /** The latest outgoing question. Answer or withdraw the private decision using the outer seq. */
  ask?: { seq: number; status: "open" | "answered" | "expired"; delivery: ClientDelivery; sentAt: string | null };
  sourceId: string; systemId: string; systemName: string; agent: Pick<HostAgent, "id" | "key" | "name">;
};
type AgentDecisionFilters = Partial<Pick<AgentDecision, "to" | "status" | "id" | "initiativeId">> & { limit?: number; cursor?: string };
export type AgentDecisionPage = HostResponse & { items: AgentDecision[]; nextCursor: string | null; incomplete?: true };
type AgentSpendRange = { low: number; high: number };
type AgentModelSpend = {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  cacheWriteTokens?: number;
  cacheWrite1hTokens?: number;
  reasoningTokens?: number;
  modelCalls?: number;
  failedCalls?: number;
  tools?: Record<"shell" | "view_image" | "plan" | "mcp_list" | "mcp_call", number> & { delegate?: number };
  partial: boolean;
  pricing: "pi" | "catalog" | "unpriced";
  usd: (AgentSpendRange & { input: number; cacheRead: number; cacheWrite: number; output: number }) | null;
};
/** The total includes measured worker costs. A missing breakdown can leave tokens without a price. */
type AgentWakeSpend = AgentModelSpend & {
  incompleteSplit?: true;
  direct?: AgentModelSpend;
  assignments?: Array<{
    index: number;
    kind?: "inspect" | "edit" | "verify" | "summarize";
    model: string;
    outcome: "running" | "ok" | "failed" | "timeout" | "turn_limit" | "interrupted";
    spend: AgentModelSpend | null;
  }>;
};
type AgentWake = HostObject & {
  /** API spending and the team's subscription wake allowance are separate. Older hosts may omit this field. */
  funding?: "api" | "subscription";
  /** API billing selected at admission. Older records and refusals before selection can omit it. */
  billing?: { mode: "default" | "byok"; revision: number };
  /** On a failed wake, billing_key can hold it before dispatch. billing_changed permits a fresh retry. */
  modelError?: { kind: string; status: number | null; count: number } | null;
  /** Native execution harness. Absent on Pi and possibly on older hosts. */
  harness?: "codex" | "claude";
  model?: string | null;
  effort?: string | null;
  spend?: AgentWakeSpend;
};
type AgentTaskCost = {
  wakeCount: number;
  measuredWakes: number;
  /** Included in wakeCount. Omitted when zero or on older hosts. */
  subscriptionWakes?: number;
  pricedWakes?: number;
  partialWakes?: number;
  partial?: boolean;
  usd?: AgentSpendRange | null;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
};
/** The agent's own choice (value), the event that set or cleared it and the configured value (effective) before timer routing. An explicit effort wins. Otherwise effort follows the model source for agents with a species, or the host setting for agents without one. Older hosts can omit source. */
type AgentChoice = { value: string | null; seq: number | null; at: string | null; effective: string | null; source?: "agent" | "species" | "host" | null };
/** An agent's species: the active tree version, the line from the root, the inherited sections and their text. When the tree cannot be read, every field but key is null. */
type AgentSpecies = {
  key: string;
  name: string | null;
  treeVersion: string | null;
  lineage: Array<{ key: string; name: string }> | null;
  sections: Array<{ name: string; from: string; conserved: boolean }> | null;
  text: string | null;
};
type AgentTreeSection = { name: string; text: string; conserved?: boolean };
type AgentTreeSpecies = { key: string; name: string; parent: string | null; about?: string; soul?: string; model?: string; effort?: string; sections?: AgentTreeSection[] };
/** The agent family tree document, as published and downloaded. */
export type AgentTree = { species: AgentTreeSpecies[] };
type AgentTreeVersion = { id: string; note: string; createdAt: string; createdBy: string };
type AgentTreeCurrent = { id: string; activatedAt: string };
type AgentTreeOverview = HostResponse & { current: AgentTreeCurrent | null; tree: AgentTree | null; versions: Array<AgentTreeVersion & { current: boolean }> };
type AgentTreeVersionRead = HostResponse & { version: AgentTreeVersion; tree: AgentTree };
/** changed lists the species whose resolved soul, model, effort or sections differ from the active version. */
type AgentTreePublishReceipt = HostResponse & { version: AgentTreeVersion; created: boolean; changed: string[] };
type AgentTreeActivation = HostResponse & { current: AgentTreeCurrent; changed: string[] };
type InviteChannel = "messages" | "email";
type WebmasterChannel = InviteChannel | "slack" | "multi";
type ClientContact = { name: string; email: string | null };
type SlackTarget = { teamId: string; channelId?: string };
type ClientDelivery = "queued" | "sent" | "stalled";
type WebmasterQuestion = { seq: number; delivery: ClientDelivery | "retry" | "failed" | "uncertain"; sentAt: string | null };
type WebmasterAgent = { ready: boolean; paused: boolean; held: boolean; lastWakeAt: string | null; nextWakeAt: string | null };
/** The id identifies the Workstream. The generation UUID identifies its private route. */
export type ClientWorkstreamRoute = {
  id: string; key: string; handle: string; name: string; purpose: string;
  generation: string; paused: boolean; held: boolean;
};
type ClientAssignmentCommand =
  | { action: "activate"; manager: string; editor: string; lead?: never; standalone?: never; channel: InviteChannel; slack?: never; generation?: string }
  /** Connect an ordinary lead directly, without a website editor. */
  | { action: "activate"; manager: string; lead: string; editor?: never; standalone?: never; channel: InviteChannel | "multi"; slack?: never; generation?: string }
  /** Omit channelId for app mentions only. A dedicated channel accepts every human message. */
  | { action: "activate"; manager: string; lead: string; editor?: never; standalone?: never; channel: "slack"; slack: SlackTarget; generation?: string }
  /** Start the Client Agent alone. Workstream routes require separate opt-in. */
  | { action: "activate"; manager: string; standalone: true; lead?: never; editor?: never; channel: "multi"; slack?: never; generation?: string }
  /** Keep the current relay and history. Use the redeemed invite.id UUID and the manager's latestSeq. */
  | { action: "upgrade"; manager: string; editor: string; channel: "messages"; inviteId: string; managerSeq: number; generation?: never; lead?: never; standalone?: never; slack?: never }
  /** Add independent channels to an existing direct assignment. */
  | { action: "enableChannels"; generation: string }
  /** Pass the confirmed workspace's appRevision for customer apps. Only a fixed host installation accepts channelId. */
  | { action: "connectSlack"; generation: string; slack: { teamId: string; channelId?: never }; appRevision?: string | null }
  | { action: "connectSlack"; generation: string; slack: SlackTarget; appRevision?: null }
  | { action: "disconnectMessages" | "disconnectSlack" | "disconnectEmail"; generation: string; connectionId: string }
  | { action: "invite"; generation: string; email: string; timeZone: string }
  | { action: "verifyEmail"; generation: string; email: string; timeZone: string; clientName?: string }
  /** Challenge another mailbox without replacing the original one. */
  | { action: "addEmail"; generation: string; email: string; timeZone: string; clientName?: string }
  | { action: "reconcile"; generation: string; messageId: string; outcome: "accepted"; channel?: "email"; ownerCopyRevision?: never; messageTs?: never }
  /** Use the Slack attempt's messageId UUID. The host requires messageTs for sent client questions. */
  | { action: "reconcile"; generation: string; messageId: string; outcome: "sent"; channel?: never; ownerCopyRevision?: never; messageTs?: string }
  /** Confirm changed recipients only after reviewing agentMailOwnerEmail at this host settings revision. */
  | { action: "reconcile"; generation: string; messageId: string; outcome: "unsent"; channel?: "email"; ownerCopyRevision?: number; messageTs?: never }
  /** Website pairs only. Connect an ordinary agent outside the pair, or null to disconnect it. */
  | { action: "lead"; generation: string; lead: string | null }
  | { action: "revoke"; generation: string };
/** Omit generation for a first activation or a connected Messages upgrade. */
export type WebmasterCommand = { apiVersion?: 1 } & (
  | (ClientAssignmentCommand & { enabled?: never; expectedRoute?: never })
  /** Pin the assignment UUID, Workstream ID and workstream.generation. To disconnect, also pin the route UUID. */
  | ({ action: "workstreamRoute"; generation: string; workstreamId: string; workstreamGeneration: number } &
    ({ enabled: true; expectedRoute: null } | { enabled: false; expectedRoute: string }))
);
export type WebmasterStatus = HostResponse & {
  assignment: {
    enabled: boolean;
    generation: string;
    channel: WebmasterChannel;
    manager: string;
    managerId?: string;
    /** A multi-channel Client Agent without a lead or editor. */
    standalone?: true;
    routes?: ClientWorkstreamRoute[];
    /** Null on a direct assignment or after the assigned agent was deleted. */
    editor: string | null;
    /** The agent connected to the client manager. Older hosts omit it. */
    lead?: string | null;
    changedAt: string | null;
    stalledAt: string | null;
    retiredAt: string | null;
  } | null;
  /** The public identity can be reserved while the manager is still paused. */
  contact?: ClientContact | null;
  inbox?: { enabled: boolean; ready: boolean; pending: number; uncertain: number; failed: number };
  messages?: { connected: boolean; connectionId: string | null };
  /** Includes the original phone link and any additional links, including pending invitations. */
  messageLinks?: Array<{ connectionId: string; connected: boolean; clientName: string | null; expiresAt: string; redeemedAt: string | null }>;
  slackSetup?: {
    oauth: boolean;
    static: boolean;
    customAllowed?: boolean;
    hostOAuth?: boolean;
    callbackUrl?: string;
    customerApp?: { revision: string; eventsUrl: string } | null;
    installations: Array<{ teamId: string; teamName: string; appRevision?: string }>;
  };
  /** On an active direct assignment, the administrator who can change Slack and email. */
  canManageChannels?: boolean;
  /** Whether the activating administrator can change the lead in Studio, subject to readiness checks. */
  canChangeLead?: boolean;
  clientEmail?: WebmasterStatus["mail"];
  additionalEmails?: Array<NonNullable<WebmasterStatus["mail"]>>;
  manager?: WebmasterAgent;
  editor?: WebmasterAgent;
  /** Present on an enabled direct assignment with a lead. */
  lead?: WebmasterAgent;
  slack?: {
    connectionId?: string;
    teamId: string;
    /** Null for app mentions only. */
    channelId: string | null;
    /** Only uncertain Slack deliveries need reconciliation. A retry is automatic and a failure ends the send. */
    delivery: { messageId: string; messageSeq: number; state: "sending" | "retry" | "failed" | "uncertain" | "sent" } | null;
  };
  /** Open client questions on an enabled assignment, oldest first. Older hosts omit this field. */
  questions?: WebmasterQuestion[];
  /** The oldest open client question, or null if none are open. */
  question?: WebmasterQuestion | null;
  review?: { status: "pending" | "approved" | "dispatching" | "watching" | "finished" | "suppressed"; askSeq: number | null } | null;
  mail?: {
    connectionId?: string | null;
    clientName?: string;
    configured: boolean;
    state: "unconfigured" | "unlinked" | "pending" | "verified" | "stopped" | "revoked" | "expired" | "blocked";
    verifiedAt: string | null;
    /** Only the previously verified mailbox may reconnect, including during a retry. */
    mailboxPinned?: boolean;
    pendingInbound: number;
    delivery: {
      messageId: string;
      kind: "challenge" | "welcome" | "ask" | "tell" | "reply";
      messageSeq: number | null;
      state: "queued" | "sending" | "retry" | "uncertain" | "failed" | "accepted" | "recorded";
      attempts: number;
      at: string | null;
    } | null;
  };
};
type AgentStatus = HostResponse & {
  sourceId: string;
  agent?: HostAgent;
  workstream?: Workstream;
  canConvertToWorkstream?: true;
  /** The retained team-wide daily API cap upon conversion, in USD and Eastern time. */
  conversionDailyBudget?: { limit: number; resetHour: 0 | 10 };
  webmaster?: {
    channel: WebmasterChannel; role: "manager" | "editor"; enabled: boolean; generation: string; direct?: true; standalone?: true;
    /** Match the redeemed connection against messagesIds when present, otherwise messagesId. */
    messagesIds?: string[]; messagesId?: string | null; priorMessagesId?: string | null; priorThrough?: number | null;
    deliveryPaused?: boolean;
  };
  paused: boolean;
  pausedBy: "default" | "owner" | "agent" | "webmaster" | null;
  held?: boolean;
  /** Key of the managing agent for the current archive. Absent for a self-pause. */
  archivedBy?: string;
  pausedReason: string | null;
  latestSeq: number;
  charter?: { source?: "own" | "default"; seq: number | null; at: string | null; text: string | null; webmaster?: string } | null;
  openAsks?: Array<{
    seq: number; at: string; body: string | null; to?: "owner" | "client"; messagesId?: string;
    /** True for a formal review, false for ordinary client questions. Absent for owner questions and older hosts. */
    review?: boolean;
    delivery?: ClientDelivery; sentAt?: string | null;
  }>;
  /** Lifetime recruitment allowance. Usage includes pending requests and all successful recruits. Absent for client managers, webmaster editors and older hosts. */
  team?: { used: number; limit: number; management?: boolean };
  model?: AgentChoice;
  effort?: AgentChoice;
  /** null for an agent without a species; an older host omits it. */
  species?: AgentSpecies | null;
  wake?: AgentWake | null;
  /** The scheduled timer or the next check during a subscription or budget wait. */
  nextWake?: (HostObject & { at: string; reason: string | null; requestedAt?: string | null }) | null;
  /** treeVersion and genome are null when the wake did not record them; an older host omits them. */
  lastWake?: (AgentWake & { treeVersion?: string | null; genome?: string | null }) | null;
  /** Present when the host could not read its host-wide settings or the agent's species; a null effective then means unknown. */
  hostSettingsUnavailable?: true;
  openTasks?: Array<{
    seq: number; at: string; writer: "owner" | "agent" | "host"; body: string | null;
    refs: { noteSeq?: number; streamSeq?: number; initiativeId?: string }; cost: AgentTaskCost;
    dueAt?: string; overdue?: boolean; checkPending?: boolean;
  }>;
  tasksWithoutNextWake?: boolean;
  /** Standing source access on hosts that support ordinary agent permissions. */
  sourceAccess?: "read" | "edit" | "publish";
  /** Present when the host offers the tool gateway. */
  toolGatewayAvailable?: true;
};
type AgentResponse = HostResponse & { sourceId: string; agent: HostAgent; contact?: ClientContact };
type AgentEventInput = { eventId: string; delivery?: "now" | "later" } & (
  | { kind: string; body?: string; refs?: HostObject; voice?: "coordinator" | "client"; outcome?: never; messagesId?: never }
  | { kind: "answer"; body: string; refs: { askSeq: number }; voice?: never; outcome: "approved"; messagesId?: never }
  | { kind: "note"; body: string; refs?: HostObject; voice?: "client"; messagesId: string; outcome?: never }
  | { kind: "answer"; body: string; refs: { askSeq: number }; voice: "client"; messagesId: string; outcome?: never }
  | { kind: "sent"; refs: { messageSeq: number }; voice?: never; messagesId: string; outcome?: never }
);
type AgentEventWrite<E extends AgentEventInput> = E & (E extends { kind: "expired" } ? { refs: { askSeq: number }; body?: never; voice?: never } : unknown);
type AgentEventRequiringKey = { messagesId: string } | { voice: "client" } | { outcome: "approved" } |
  { kind: "paused"; body: "Client opted out" } | { kind: "sent" | "team_limit" | "team_management" };
/** Require the key if any possible event needs an explicit recipient. */
type AgentAppendInput<E extends AgentEventInput> = { event: AgentEventWrite<E> } &
  (Extract<E, AgentEventRequiringKey> extends never ? { key?: string } : { key: string });
// Keep generic command dispatchers callable. These commands must match their
// specific overloads instead of falling through to the optional options below.
type FallbackCommand = { [command: string]: string; "agent-create": never; "agent-workstream": never; "agent-retire": never; "agent-append": never; "agent-company": never; "agent-initiatives": never; "agent-memory": never; "agent-memory-change": never; "agent-decisions": never; "agent-webmaster-configure": never; "agent-species": never; "agent-tree-version": never; "agent-tree-publish": never; "agent-tree-activate": never };
type EventPage<T = HostObject> = HostResponse & { events: Array<T & { seq: number }>; latestSeq: number; hasMore: boolean };
type AgentEvent = HostObject & {
  id: string; seq: number; kind: string; writer: "owner" | "host" | "agent"; at: string; body: string | null;
  refs: HostObject & { askSeq?: number; noteSeq?: number; taskSeq?: number; initiativeId?: string; clientSeq?: number; answerSeq?: number; messageSeq?: number };
  data?: (AgentWake & {
    /** On a founder answer, "approved" indicates explicit approval. Other events have their own outcomes. */
    outcome?: string;
    /** Match an initiative_result to a Workstream outbox operation. Accepted results include the revision. */
    operationId?: string; action?: string; revision?: number;
    /** On wake_ended after the host prepared the ordinary agent's folder. */
    guidanceIds?: number[]; guidanceHash?: string;
    deferredRetry?: true; webmaster?: true; clientAskSeq?: number; generation?: string;
    messagesId?: string; clientEmail?: string;
    slack?: { generation: string; noteSeq?: number; channelId?: string; userId?: string; ts?: string; threadTs?: string };
    decider?: "client"; decisionId?: string; reported?: true; voice?: "coordinator" | "client"; to?: string;
  }) | null;
  cost?: AgentTaskCost;
};
type AgentEventPage = EventPage<AgentEvent>;
type AgentEventReceipt = HostResponse & { sourceId: string; event: AgentEvent };
type AgentSnapshot = HostResponse & { sourceId: string; seq: number | null; at?: string | null; redactedAt?: string | null; files: Record<string, string> };
type AgentSettings = Partial<Record<"agentSoul" | "clientCharter" | "agentModel" | "agentEffort" | "agentWakeMinSeconds" | "agentWakeMaxSeconds", string | null>>;
type SettingsResponse = HostResponse & { revision: number; updatedAt: string | null; settings: Partial<Record<keyof AgentSettings, { value: string | null; default: string | null; effective: string | null }>> };

export interface HostProvider {
  me(): Promise<HostResponse & { principal: HostPrincipal }>;
  systems(): Promise<HostResponse & { systems: HostedSystem[] }>;
  source(id: string, options?: SignalOptions): Promise<HostResponse & { source?: { id: string; systemId?: string; name?: string }; currentVersion?: HostObject | null; versions?: HostObject[] }>;
  site(id: string, options?: SignalOptions): Promise<HostResponse>;
  siteContent(id: string, options: SiteContentOptions): Promise<HostResponse>;
  retrySite(id: string, input: { operationId: string }): Promise<HostResponse>;
  siteSecrets(id: string): Promise<HostResponse>;
  changeSiteSecret(id: string, input: HostObject): Promise<HostResponse>;
  siteWebhook(id: string): Promise<HostResponse>;
  changeSiteWebhook(id: string, input: HostObject): Promise<HostResponse>;
  siteContactStatus(id: string): Promise<HostResponse>;
  redriveSiteContact(id: string, job: string): Promise<HostResponse>;
  consumers(id: string): Promise<HostResponse>;
  registerConsumer(id: string, input: HostObject): Promise<HostResponse>;
  consumer(id: string, consumerId: string): Promise<HostResponse>;
  consumerUpdates(id: string, consumerId: string): Promise<HostResponse>;
  consumerUpdate(id: string, consumerId: string, label: string): Promise<HostResponse>;
  consumerInstall(consumerId: string): Promise<HostResponse & { installUrl: string }>;
  releaseSource(id: string, version?: string): Promise<HostResponse & { parent: { systemId: string; sourceId: string; version: string; commit: string }; files: HostedFile[] }>;
  principals(id: string): Promise<HostResponse & { principals: HostPrincipal[] }>;
  rollback(id: string, input: { version: string; dryRun?: boolean; expectedCurrentVersionId?: string }): Promise<HostResponse>;
  activeWork(id: string, options?: { brief?: boolean }): Promise<HostResponse>;
  submissions(id: string): Promise<CurrentSubmissions>;
  claim(id: string, input: { patterns: string[]; note?: string }): Promise<HostResponse>;
  join(id: string, input?: { principalId?: string }): Promise<HostResponse & { session?: HostedSession; files?: HostedFile[] }>;
  draftCreate(id: string, input: { name: string; from?: string; idempotencyKey?: string }): Promise<HostResponse>;
  draftList(id: string): Promise<HostResponse>;
  draftClose(id: string, ref: string): Promise<HostResponse>;
  draftSnapshot(id: string, ref: string): Promise<HostedSnapshot<SnapshotRevision>>;
  agentFleet(limit?: number): Promise<HostResponse & { agents: Array<HostAgent & HostObject>; hasMore?: true; incomplete?: true }>;
  agentTools(id: string, key: string): Promise<AgentToolsResponse>;
  setAgentServers(id: string, key: string, servers: AgentServer[]): Promise<AgentToolsResponse>;
  changeAgentCompany(id: string, key: string, input: AgentCompanyChange): Promise<AgentCompanyReceipt>;
  setAgentGateway(id: string, key: string, gateway: AgentGatewayPolicy): Promise<AgentToolsResponse>;
  setAgentKey(id: string, key: string, name: string, value: string): Promise<HostResponse & { configured: true }>;
  removeAgentKey(id: string, key: string, name: string): Promise<AgentToolsResponse>;
  listAgentTools(id: string, key: string, server: string): Promise<HostResponse & { tools: HostObject[] }>;
  callAgentTool(id: string, key: string, server: string, tool: string, args: HostObject): Promise<HostResponse & { result: HostObject }>;
  agentInbox(): Promise<HostResponse & { agents: Array<HostAgent & { sourceId: string; systemId: string }>; incomplete?: true }>;
  agents(id: string): Promise<HostResponse & { sourceId: string; agents: HostAgent[] }>;
  agentInitiatives(id: string, offset?: number): Promise<InitiativePage>;
  agentMemory(id: string, filters?: AgentMemoryFilters): Promise<AgentMemoryPage>;
  changeAgentMemory(id: string, input: AgentMemoryChange): Promise<AgentMemoryReceipt>;
  agentDecisions(systemId: string, filters?: AgentDecisionFilters & { all?: false }): Promise<AgentDecisionPage>;
  agentDecisions(systemId: undefined, filters: AgentDecisionFilters & { all: true }): Promise<AgentDecisionPage>;
  webmaster(id: string): Promise<WebmasterStatus>;
  configureWebmaster(id: string, input: WebmasterCommand): Promise<WebmasterStatus>;
  createAgent(id: string, input: AgentCreateInput): Promise<AgentResponse>;
  saveWorkstream(id: string, key: string, input: WorkstreamInput): Promise<AgentResponse>;
  retireWorkstream(id: string, key: string): Promise<AgentResponse>;
  deleteAgent(id: string, key: string): Promise<AgentResponse>;
  agentStatus(id: string, key: string): Promise<AgentStatus>;
  agentEvents(id: string, key: string, options?: EventPageOptions): Promise<AgentEventPage>;
  appendAgentEvent<const E extends AgentEventInput>(id: string, key: string, input: AgentEventWrite<E>): Promise<AgentEventReceipt>;
  redactAgentEvent(id: string, key: string, seq: number): Promise<HostResponse>;
  renameAgent(id: string, key: string, input: { name: string }): Promise<AgentResponse>;
  agentSnapshot(id: string, key: string): Promise<AgentSnapshot>;
  agentSettings(): Promise<SettingsResponse>;
  updateAgentSettings(changes: AgentSettings): Promise<SettingsResponse>;
  /** Set or clear the species. Check agentTools for changes to default Executor access. */
  setAgentSpecies(id: string, key: string, species: string | null): Promise<AgentResponse>;
  agentTree(): Promise<AgentTreeOverview>;
  agentTreeVersion(version: string): Promise<AgentTreeVersionRead>;
  publishAgentTree(input: { tree: AgentTree; note?: string }): Promise<AgentTreePublishReceipt>;
  /** expectedCurrent is the active version id the caller saw, or null when none is active. */
  activateAgentTree(version: string, expectedCurrent: string | null): Promise<AgentTreeActivation>;
  streamEvents(id: string, options?: EventPageOptions): Promise<EventPage>;
  streamSenders(id: string): Promise<HostResponse>;
  createStreamSender(id: string, input: { key: string; kind: "http" | "email" }): Promise<HostResponse>;
  deleteStreamSender(id: string, key: string): Promise<HostResponse>;
  start(input: { systemId: string; idempotencyKey?: string; draft?: string; on?: string[]; note?: string }): Promise<HostedSnapshot>;
  pull(id: string): Promise<HostedSnapshot>;
  submit(id: string, input: HostedSubmitInput): Promise<HostedChangeResult>;
  update(id: string, input: HostedChanges): Promise<HostedChangeResult>;
  status(id: string): Promise<SessionStatus>;
  diagnostics(id: string): Promise<SessionDiagnostics>;
  history(id: string): Promise<HostResponse>;
  close(id: string): Promise<HostResponse>;
  publish(id: string, input: { preflight?: boolean; dryRun?: boolean; kitApprovalId?: string }): Promise<HostResponse>;
  publication(id: string): Promise<HostResponse>;
}

type ResolveHostToken = (options?: { signal?: AbortSignal; rejectedToken?: string }) => string | null | Promise<string | null>;

export type HostProviderOptions = {
  url: string;
  fetchImpl?: typeof fetch;
  retryClock?: { now(): number; sleep(milliseconds: number): Promise<void> };
} & ({ token: string; resolveToken?: ResolveHostToken } | { token?: string; resolveToken: ResolveHostToken });

export function createHostProvider(options: HostProviderOptions): HostProvider;
export function sessionReference(value: string): { sessionId: string; portalUrl?: string };
export function hostedPath(value: string): string;
export function normalizeProvider(value: unknown, invalid?: (message: string, field: string) => Error): WorkspaceProvider | null;
export function findHostedRoot(start?: string): Promise<string>;
export function workspaceProvider(root: string): Promise<WorkspaceProvider | null>;
export function sessionIgnoredMatcher(root: string): Promise<(name: string) => boolean>;
export function sessionWorkPaths(root: string): Promise<string[]>;
export function sessionChanges(root: string, state: Pick<HostedSnapshot<SnapshotRevision>, "session" | "files">, note?: string): Promise<{
  files: Map<string, Buffer & { mode: NonNullable<HostedFile["mode"]> }>;
  changes: HostedChanges;
}>;
/** The materializer also accepts a stored snapshot with just the wire fields it consumes. */
type SnapshotInput = Pick<HostedSnapshot<SnapshotRevision>, "apiVersion" | "session" | "files" | "conflicts">;
export function materializeHostedSnapshot<T extends SnapshotInput>(root: string, snapshot: T, provider: HostedProviderConfig): Promise<AppliedSnapshot<T["session"]>>;

export interface HostedCommandOptions {
  root?: string;
  fixedRoot?: boolean;
  systemId?: string;
  sourceId?: string;
  sessionId?: string;
  principalId?: string;
  portalUrl?: string;
  token?: string;
  credentialsPath?: string;
  fetchImpl?: typeof fetch;
  note?: string;
  /** Submit only. False requests a frozen review, true requests automatic publication. */
  autoPublish?: boolean;
  on?: string | string[];
  patterns?: string[];
  /** Active work only. Omit submission histories, diffs and event logs. */
  brief?: boolean;
  draft?: string;
  name?: string;
  from?: string;
  version?: string;
  expectedCurrentVersionId?: string;
  dryRun?: boolean;
  resolve?: string | string[];
  idempotencyKey?: string;
  submission?: string;
  kitApprovalId?: string;
  yes?: boolean;
  noWait?: boolean;
  publicationId?: string;
  confirm?: (summary: HostObject) => boolean | Promise<boolean>;
  onSummary?: (summary: HostObject) => void;
  onAccepted?: (publication: HostObject) => void;
  onPublished?: (publication: HostObject) => void;
  wait?: (milliseconds: number) => Promise<void>;
  pollIntervalMs?: number;
  timeoutMs?: number;
  staleRetries?: number;
  reportSite?: boolean;
  waitSite?: boolean;
  siteTimeoutMs?: number;
  siteCommit?: string;
  siteContent?: SiteContentOptions;
  agent?: AgentDecisionFilters & {
    /** For agent-decisions only. Read across systems without a systemId. */
    all?: boolean;
    key?: string;
    name?: string;
    /** Selects a role on creation. To address a manager, pass its key. */
    role?: "client";
    workstream?: WorkstreamInput;
    servers?: AgentServer[];
    company?: AgentCompanyChange;
    gateway?: AgentGatewayPolicy;
    server?: string;
    value?: string;
    tool?: string;
    arguments?: HostObject;
    kind?: "http" | "email";
    after?: number;
    /** Return one agent-events page with the host's hasMore flag. */
    onePage?: boolean;
    seq?: number;
    event?: AgentEventInput;
    settings?: AgentSettings;
    /** Number of initiatives to skip. */
    offset?: number;
    memory?: AgentMemoryFilters | AgentMemoryChange | AgentMemoryShareByKey;
    /** For shares, preview the exact owner event before writing. Throw to cancel. */
    onMemoryPreview?: (preview: { key: string; agentId: string; body: string }) => void | Promise<void>;
    webmaster?: WebmasterCommand;
    /** agent-species: a species key, or null to clear it. */
    species?: string | null;
    /** agent-tree-version and agent-tree-activate: a tree version id. */
    version?: string;
    /** agent-tree-publish: the document and an optional one-line note. */
    tree?: AgentTree;
    note?: string;
    /** agent-tree-activate: the active version id the caller saw, or null. Omitted, the active version is read first. */
    expectedCurrent?: string | null;
    /** agent-tree-activate: called with the version being replaced (or null) before activating; throw to stop. */
    onCurrent?: (current: { id: string; activatedAt?: string } | null) => void | Promise<void>;
    /** For agent-append the event is already copied when this callback runs. */
    onAgentSelected?: (key: string) => void | Promise<void>;
  };
}

export function runHostedCommand(command: "start" | "pull", options?: HostedCommandOptions): Promise<AppliedSnapshot>;
export function runHostedCommand(command: "join", options?: HostedCommandOptions & { principalId?: undefined }): Promise<AppliedSnapshot>;
export function runHostedCommand(command: "status", options?: HostedCommandOptions): Promise<SessionStatus & { sitePreviewUrl?: string }>;
export function runHostedCommand(command: "submissions", options?: HostedCommandOptions): Promise<CurrentSubmissions>;
export function runHostedCommand(command: "diagnostics", options?: HostedCommandOptions): ReturnType<HostProvider["diagnostics"]>;
export function runHostedCommand(command: "principals", options?: HostedCommandOptions): ReturnType<HostProvider["principals"]>;
export function runHostedCommand(command: "systems", options?: HostedCommandOptions): Promise<HostResponse & { portal: string; systems: HostedSystem[] }>;
export function runHostedCommand(command: "whoami", options?: HostedCommandOptions): Promise<HostResponse & { portal: string; principal: HostPrincipal }>;
export function runHostedCommand(command: "submit", options: HostedCommandOptions & { dryRun: true }): Promise<HostResponse & { dryRun: true } & HostedSubmitInput>;
export function runHostedCommand(command: "submit" | "update", options?: HostedCommandOptions): Promise<HostedChangeResult>;
export function runHostedCommand(command: "agent-status", options?: HostedCommandOptions): Promise<AgentStatus>;
export function runHostedCommand(command: "agent-initiatives", options?: HostedCommandOptions & { agent?: { key?: never } }): Promise<InitiativePage>;
export function runHostedCommand(command: "agent-memory", options?: HostedCommandOptions & { agent?: { key?: never; memory?: AgentMemoryFilters } }): Promise<AgentMemoryPage>;
export function runHostedCommand(command: "agent-memory-change", options: HostedCommandOptions & {
  systemId: string; agent: { key?: never; memory: AgentMemoryChange } | { key: string; memory: AgentMemoryShareByKey };
}): Promise<AgentMemoryReceipt>;
export function runHostedCommand(command: "agent-decisions", options?: HostedCommandOptions & ({ agent?: { all?: false; key?: never } } | { systemId?: never; agent: { all: true; key?: never } })): Promise<AgentDecisionPage>;
export function runHostedCommand(command: "agent-webmaster", options?: HostedCommandOptions): Promise<WebmasterStatus>;
export function runHostedCommand(command: "agent-webmaster-configure", options: HostedCommandOptions & { agent: { webmaster: WebmasterCommand; key?: never } }): Promise<WebmasterStatus>;
export function runHostedCommand(command: "agent-tools", options?: HostedCommandOptions): Promise<AgentToolsResponse>;
export function runHostedCommand(command: "agent-company", options: HostedCommandOptions & { agent: { key: string; company: AgentCompanyChange } }): Promise<AgentCompanyReceipt>;
export function runHostedCommand(command: "agent-inbox", options?: HostedCommandOptions): ReturnType<HostProvider["agentInbox"]>;
export function runHostedCommand(command: "agent-list", options?: HostedCommandOptions): ReturnType<HostProvider["agents"]>;
export function runHostedCommand(command: "agent-create", options: HostedCommandOptions & { agent: AgentCreateInput }): Promise<AgentResponse>;
export function runHostedCommand(command: "agent-workstream", options: HostedCommandOptions & { agent: { key: string; workstream: WorkstreamInput } }): Promise<AgentResponse>;
export function runHostedCommand(command: "agent-delete" | "agent-retire", options: HostedCommandOptions & { agent: { key: string } }): Promise<AgentResponse>;
export function runHostedCommand(command: "agent-create" | "agent-rename" | "agent-delete", options: HostedCommandOptions & { agent: { key: string; name: string } }): Promise<AgentResponse>;
export function runHostedCommand(command: "agent-delete" | "agent-rename", options?: HostedCommandOptions): Promise<AgentResponse>;
export function runHostedCommand<const E extends AgentEventInput>(command: "agent-append", options: HostedCommandOptions & { agent: AgentAppendInput<E> }): Promise<AgentEventReceipt>;
export function runHostedCommand(command: "agent-settings" | "agent-settings-update", options?: HostedCommandOptions): Promise<SettingsResponse>;
export function runHostedCommand(command: "agent-events", options?: HostedCommandOptions): Promise<AgentEventPage>;
export function runHostedCommand(command: "stream-events" | "agent-events", options?: HostedCommandOptions): Promise<EventPage>;
export function runHostedCommand(command: "agent-snapshot", options?: HostedCommandOptions): Promise<AgentSnapshot>;
export function runHostedCommand(command: "agent-species", options: HostedCommandOptions & { agent: { species: string | null } }): Promise<AgentResponse>;
export function runHostedCommand(command: "agent-tree", options?: HostedCommandOptions): Promise<AgentTreeOverview>;
export function runHostedCommand(command: "agent-tree-version", options: HostedCommandOptions & { agent: { version: string } }): Promise<AgentTreeVersionRead>;
export function runHostedCommand(command: "agent-tree-publish", options: HostedCommandOptions & { agent: { tree: AgentTree } }): Promise<AgentTreePublishReceipt>;
export function runHostedCommand(command: "agent-tree-activate", options: HostedCommandOptions & { agent: { version: string } }): Promise<AgentTreeActivation>;
export function runHostedCommand<C extends string>(command: C & FallbackCommand[C], options?: HostedCommandOptions): Promise<HostResponse>;
