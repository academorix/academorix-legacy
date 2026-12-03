/**
 * The query model. Filters are an explicit allow-list (never column names from
 * the client); results are newest first with an opaque cursor. The backend maps
 * the same filter onto SQL; the fixture adapter and tests use `queryAudit()`.
 */
import { AUDIT_ACTIONS, type AuditAction, type AuditModule, type AuditTargetType } from "./actions";
import type { AuditEvent } from "./event";
import { labelClass } from "../privacy/classification";
import type { AuditIso as Iso } from "../primitives";
import type { RetentionClass } from "./retention";

export interface AuditQuery {
  actorUserId?: string;
  action?: AuditAction;
  module?: AuditModule;
  /** Only actions of this retention class (`security`: grants, invites, keys, support access …). */
  retention?: RetentionClass;
  targetType?: AuditTargetType;
  targetId?: string;
  /** Events on anything belonging to this child (their invoices, medical card, …). */
  athleteId?: string;
  /** Inclusive lower bound. */
  from?: Iso;
  /** Exclusive upper bound. */
  to?: Iso;
  /** Only events at or under this scope node. */
  scopePath?: string;
  /**
   * Free text over actor name, target label and action label. A special-category label (a
   * medical record's, ACA-4003) is never searched unless `revealSpecial` is set: the search
   * must not tell a reader what the masked label says.
   */
  q?: string;
  cursor?: string | null;
  /** 1–100, default 50. */
  limit?: number;
}

export interface AuditPage<T> {
  items: T[];
  nextCursor: string | null;
}

const CURSOR_PREFIX = "au1.";

export function encodeCursor(seq: number): string {
  return `${CURSOR_PREFIX}${seq.toString(36)}`;
}

export function decodeCursor(cursor: string | null | undefined): number | null {
  if (!cursor) return null;
  if (!cursor.startsWith(CURSOR_PREFIX)) throw new Error("Invalid audit cursor");
  const n = parseInt(cursor.slice(CURSOR_PREFIX.length), 36);
  if (!Number.isFinite(n) || n < 1) throw new Error("Invalid audit cursor");
  return n;
}

/** `a.b` is under `a` and under `a.b`, not under `a.bc`. */
export function isUnderScope(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}.`);
}

export interface AuditMatchOptions {
  /** The reader may see special-category labels (the server's lists never do: ACA-3192). */
  revealSpecial?: boolean;
}

export function matchesAuditQuery(
  e: AuditEvent,
  q: AuditQuery,
  opts: AuditMatchOptions = {},
): boolean {
  if (q.actorUserId && e.actor.userId !== q.actorUserId) return false;
  if (q.action && e.action !== q.action) return false;
  if (q.module && AUDIT_ACTIONS[e.action].module !== q.module) return false;
  if (q.retention && AUDIT_ACTIONS[e.action].retention !== q.retention) return false;
  if (q.targetType || q.targetId) {
    const hit = (t: { type: AuditTargetType; id: string }) =>
      (!q.targetType || t.type === q.targetType) && (!q.targetId || t.id === q.targetId);
    if (!hit(e.target) && !(e.target.parent && hit(e.target.parent))) return false;
  }
  if (q.athleteId && e.target.athleteId !== q.athleteId && e.target.id !== q.athleteId)
    return false;
  if (q.from && e.occurredAt < q.from) return false;
  if (q.to && e.occurredAt >= q.to) return false;
  if (q.scopePath && !isUnderScope(e.scopePath, q.scopePath)) return false;
  if (q.q) {
    const needle = q.q.trim().toLowerCase();
    const label =
      labelClass(e.target.type) === "special" && !opts.revealSpecial ? "" : (e.target.label ?? "");
    const hay = `${e.actor.name} ${label} ${AUDIT_ACTIONS[e.action].label}`.toLowerCase();
    if (needle && !hay.includes(needle)) return false;
  }
  return true;
}

/** The actions of one retention class (the backend filters on the action column). */
export function actionsWithRetention(retention: RetentionClass): AuditAction[] {
  return (Object.keys(AUDIT_ACTIONS) as AuditAction[]).filter(
    (k) => AUDIT_ACTIONS[k].retention === retention,
  );
}

export function clampLimit(limit: number | undefined): number {
  return Math.min(Math.max(Math.trunc(limit ?? 50), 1), 100);
}

/** Newest first. The cursor is the last returned `seq`; the next page starts below it. */
export function queryAudit(
  events: readonly AuditEvent[],
  q: AuditQuery = {},
  opts: AuditMatchOptions = {},
): AuditPage<AuditEvent> {
  const below = decodeCursor(q.cursor);
  const limit = clampLimit(q.limit);
  const matching = events
    .filter((e) => (below === null || e.seq < below) && matchesAuditQuery(e, q, opts))
    .sort((a, b) => b.seq - a.seq);
  const items = matching.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor: matching.length > limit && last ? encodeCursor(last.seq) : null,
  };
}
