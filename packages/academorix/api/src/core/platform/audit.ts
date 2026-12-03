import type {
  AuditAction,
  AuditEventWireView,
  AuditModule,
  AuditTargetType,
  ChainBreak,
  FieldClass,
  RetentionClass,
} from "@academorix/audit";
import type { Iso } from "@academorix/domain";

/*
 * Audit log (`platform/audit`). Every write records an event (actor, action, target,
 * before/after diff, reason, request + idempotency key, hashed IP / UA) on the tenant's
 * hash chain. Reads are console staff with `audit.view` (owner / admin); personal and
 * special-category values in a diff come back masked unless the caller holds
 * `audit.reveal_pii` / `audit.reveal_special` — the server redacts, the client never
 * holds the raw value. Revealing an event is itself an audited read.
 */

/**
 * One event as the client receives it. ACA-4009: the server sends no `hash`, `prevHash` or
 * `contentDigest` (each is a hash over what a redacted view withholds); they stay optional for an
 * older server's copy. The chain is verified by the server (`chain`, `verifyAuditChain`), never by
 * the client.
 */
export type AuditEventView = AuditEventWireView;

export interface AuditLogFilter {
  actorUserId?: string;
  action?: AuditAction;
  module?: AuditModule;
  /** Only actions of this retention class (`security` for Settings → Security). */
  retention?: RetentionClass;
  targetType?: AuditTargetType;
  targetId?: string;
  athleteId?: string;
  /** Inclusive, ISO date or timestamp. */
  from?: Iso;
  /** Exclusive. */
  to?: Iso;
  /** Only events at or under this scope node (must be inside the caller's grants). */
  scopePath?: string;
  q?: string;
  cursor?: string | null;
  /** 1–100, default 50. */
  limit?: number;
}

export interface AuditChainStatus {
  ok: boolean;
  /** Events checked (the whole tenant chain, not just this page). */
  count: number;
  headSeq: number | null;
  /** Short head hash, for display ("a3f9…"). */
  headHash: string | null;
  checkedAt: Iso;
  broken: { seq: number; eventId: string; reason: ChainBreak } | null;
}

export interface AuditRevealGrant {
  pii: boolean;
  special: boolean;
}

export interface AuditLogPage {
  items: AuditEventView[];
  nextCursor: string | null;
  chain: AuditChainStatus;
  /** What this caller may reveal (server's answer — never recompute it client-side). */
  canReveal: AuditRevealGrant;
  /** Filter options: everyone who appears in the log, and the scope nodes. */
  actors: readonly { userId: string; name: string }[];
  scopes: readonly { path: string; label: string }[];
}

/** The log page's KPI group, counted by the server over the caller's scopes. */
export interface AuditSummary {
  /** Events in the last 24 hours. */
  events24h: number;
  /** Events in the last 7 days. */
  events7d: number;
  /** Security events (access, invites, keys, support access) in the last 7 days. */
  security7d: number;
  /** Sensitive-record reads (`record.viewed`) in the last 7 days. */
  sensitiveReads7d: number;
  /** People who did something in the last 7 days. */
  actors7d: number;
}

export interface RecordHistory {
  targetType: AuditTargetType;
  targetId: string;
  items: AuditEventView[];
  canReveal: AuditRevealGrant;
  chain: AuditChainStatus;
}

export interface RevealAuditEventInput {
  eventId: string;
  /** Why the caller needs the values — recorded on the `record.viewed` event it creates. */
  reason: string;
  idempotencyKey: string;
}

// --- the AI activity view (ACA-2745, `GET /audit/ai-activity`, flag `ai.policies`) -------------

/** What an AI activity row is. */
export type AiActivityKind =
  | "grant"
  | "revoke"
  | "channel_link"
  | "tool_call"
  | "approval"
  | "refusal"
  | "control";

/** How a row reached the Assistant: in the app (`chat`), an outside assistant (`mcp`), a chat app. */
export type AiActivityChannel = "chat" | "mcp" | "whatsapp" | "telegram" | "email" | "apple";

export interface AiActivityFilter {
  /** A member's user id (`usr_…`). */
  person?: string;
  /** An outside app's name or client id (from `AiActivityPage.clients` or a row's `client.id`). */
  client?: string;
  channel?: AiActivityChannel;
  kind?: AiActivityKind;
  /** Inclusive, ISO date or timestamp. */
  from?: Iso;
  /** Exclusive. */
  to?: Iso;
  cursor?: string | null;
  /** 1–50, default 50. */
  limit?: number;
}

/**
 * One AI activity row: ids, words and counts only, never message text, a tool's arguments or
 * output, a reason or a child. The full event is in the audit log (`id`).
 */
export interface AiActivityItem {
  id: string;
  seq: number;
  occurredAt: Iso;
  kind: AiActivityKind;
  action: string;
  /** The catalogue's label ("Outside app used a tool"). */
  label: string;
  /** The person it is about (null for an academy-wide system fact). */
  person: { userId: string | null; name: string | null };
  /** Who recorded it: the person, an operator acting for them, or the system. */
  by: { kind: "person" | "operator" | "system"; name: string };
  client: { id: string; name: string } | null;
  channel: AiActivityChannel | null;
  tool: string | null;
  /** The outcome, refusal reason, on / off or kind word recorded with it. */
  code: string | null;
  subject: { type: string; id: string } | null;
  counts: readonly { field: string; value: number }[];
  scopes: readonly string[];
  /** The fields a settings change touched (`control` rows only). */
  fields: readonly string[];
  /** A special-category value was hidden from this reader (server's answer). */
  redacted: boolean;
}

export interface AiActivityPage {
  /** `ai.policies` is on for this academy; otherwise the page is empty. */
  enabled: boolean;
  items: readonly AiActivityItem[];
  nextCursor: string | null;
  /** Filter options in the reader's scopes. */
  people: readonly { userId: string; name: string }[];
  clients: readonly { id: string; name: string }[];
  /** The reader may see special-category words (server's answer — never recompute it). */
  canRevealSpecial: boolean;
}

export interface MyAiActivityFilter {
  channel?: AiActivityChannel;
  kind?: AiActivityKind;
  cursor?: string | null;
  /** 1–50, default 50. */
  limit?: number;
}

/** The caller's own AI activity (Settings → Connected apps). */
export interface MyAiActivityPage {
  enabled: boolean;
  items: readonly AiActivityItem[];
  nextCursor: string | null;
}

export interface ExportAiActivityInput {
  person?: string;
  client?: string;
  channel?: AiActivityChannel;
  kind?: AiActivityKind;
  from?: Iso;
  to?: Iso;
  idempotencyKey: string;
}

/** The AI activity as CSV (at most 2,000 rows, newest first; `truncated` when cut). */
export interface AiActivityExport {
  filename: string;
  contentType: string;
  csv: string;
  rows: number;
  truncated: boolean;
}

export interface AuditApi {
  /** The tenant's audit log, newest first, cursor-paginated and redacted for the caller. */
  auditLog(filter?: AuditLogFilter): Promise<AuditLogPage>;
  /** KPI figures for the log page (counted server-side; the log itself is paginated). */
  auditSummary(): Promise<AuditSummary>;
  /** Every event on one record (an athlete's also includes their invoices, cards, …). */
  recordHistory(targetType: AuditTargetType, targetId: string): Promise<RecordHistory>;
  /** One event with the values the caller's reveal grant allows. Audited. */
  revealAuditEvent(input: RevealAuditEventInput): Promise<AuditEventView>;
  /** Re-verify the whole chain now. */
  verifyAuditChain(): Promise<AuditChainStatus>;
  /** The academy's AI activity (`audit.view`), newest first, within the reader's scopes. */
  aiActivity(filter?: AiActivityFilter): Promise<AiActivityPage>;
  /** The caller's own AI activity (any member; always the caller, never another person). */
  myAiActivity(filter?: MyAiActivityFilter): Promise<MyAiActivityPage>;
  /** The AI activity as CSV (`audit.view`). Audited: who, the filter words and the row count. */
  exportAiActivity(input: ExportAiActivityInput): Promise<AiActivityExport>;
}

export type { FieldClass };
