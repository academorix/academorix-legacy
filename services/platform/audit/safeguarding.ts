import type { AuditEventViewWire } from "./wire";

/*
 * Safeguarding case events in the audit log (ACA-2200, threat model F-02). A raised concern used
 * to sit on the chain with the child's id, the case reference and the reporter as the actor, and
 * every owner or admin with `audit.view` could read it: the restricted `safeguarding.cases.read`
 * (the DSL rota, never implied by owner / admin) is the only key to a case, so its audit trail is
 * held to the same rule, at the one place every read goes through (this service):
 *
 *   - a caller without `safeguarding.cases.read` never sees a `safeguarding_case` event: not in
 *     the log, not in a record's history, not by id, not in the totals, and not as an actor or a
 *     scope in the filter lists;
 *   - a caller who holds it sees the event WITHOUT the child (`target.athleteId`, `target.parent`),
 *     without the reporter (the actor of `safeguarding_case.raised`) and without the summary:
 *     only the fields in `KEPT_FIELDS` survive, and the free-text reason is dropped.
 *
 * Events already written stay on the chain (it is append-only and hash-linked, so they cannot be
 * rewritten); this read path hides them all the same, whenever they were written.
 */

/** The audit action prefix and target type of a safeguarding case. */
const TARGET = "safeguarding_case";

/** True for an event about a safeguarding case (by its target, or by its action's record). */
export function isSafeguardingEvent(e: { action: string; target: { type: string } }): boolean {
  return e.target.type === TARGET || e.action.startsWith(`${TARGET}.`);
}

/**
 * SQL for "this row is no safeguarding event", for a caller without the restricted permission.
 * `alias` is the audit_events alias (a raw-fragment callback or a literal table name).
 */
export const notSafeguardingSql = (alias: string): string =>
  `NOT (${alias}.target_type = '${TARGET}' OR ${alias}.action LIKE '${TARGET}.%')`;

/** The only fields of a case event a reader still sees: words, never a person or a text. */
const KEPT_FIELDS: ReadonlySet<string> = new Set(["category", "severity", "status"]);

/** The reporter of a case is the actor of its `raised` event. */
const REPORTER_ACTION = `${TARGET}.raised`;

/**
 * The view a reader who may read cases gets of a case event: no child, no reporter, no summary,
 * no reason. Other events pass through unchanged.
 */
export function redactSafeguardingView(v: AuditEventViewWire): AuditEventViewWire {
  if (!isSafeguardingEvent(v)) return v;
  return {
    ...v,
    actor:
      v.action === REPORTER_ACTION
        ? { userId: null, personId: null, name: "Reporter withheld", role: "system" }
        : v.actor,
    target: { ...v.target, athleteId: null, parent: null },
    changes: v.changes.filter((c) => KEPT_FIELDS.has(c.field)),
    reason: null,
    reasonMasked: false,
  };
}
