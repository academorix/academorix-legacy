import type {
  AuditAction,
  AuditEventView,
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
}

export type { AuditEventView, FieldClass };
