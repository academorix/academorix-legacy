import type { AuditEventViewWire } from "./wire.function";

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

/**
 * The case events a reader who holds `safeguarding.cases.read` may see: an ALLOW-LIST of actions.
 * Any other event about a case (an action added later, or a case target on an unexpected action)
 * stays hidden from everyone until it is named here.
 */
const SHOWN_CASE_ACTIONS: readonly string[] = [
  `${TARGET}.raised`,
  `${TARGET}.updated`,
  "record.viewed",
];

/** True when the caller may see this event: not about a case, or a listed case event for a reader. */
export function caseEventShown(
  e: { action: string; target: { type: string } },
  mayReadCases: boolean,
): boolean {
  return !isSafeguardingEvent(e) || (mayReadCases && SHOWN_CASE_ACTIONS.includes(e.action));
}

/** SQL twin of `caseEventShown`, applied in the query (before any limit). */
export const caseVisibleSql = (alias: string, mayReadCases: boolean): string =>
  mayReadCases
    ? `(${notSafeguardingSql(alias)} OR ${alias}.action IN (${SHOWN_CASE_ACTIONS.map((x) => `'${x}'`).join(", ")}))`
    : notSafeguardingSql(alias);

/** The only fields of a case event a reader still sees: words, never a person or a text. */
const KEPT_FIELDS: ReadonlySet<string> = new Set(["category", "severity", "status"]);

/** The reporter of a case is the actor of its `raised` event. */
const REPORTER_ACTION = `${TARGET}.raised`;

/** A case's public id prefix (`sgc_`): the only target id a case event may show. */
const CASE_ID_PREFIX = "sgc_";

/**
 * The target id a case event may show: the case's own id, never anything else. Events written
 * before ACA-2200 (a case read by `recordAccess`) carry the CHILD's id as `target.id`; that is
 * withheld on read and on reveal, whenever it was written.
 */
export function caseTargetId(id: string | null | undefined): string {
  return id && id.startsWith(CASE_ID_PREFIX) ? id : "";
}

/** A case event's target as a reader may see it: the case id and its reference, or neither. */
export function caseTarget(t: { type: string; id: string; label: string | null }): {
  type: string;
  id: string;
  label: string | null;
} {
  const id = caseTargetId(t.id);
  return { type: t.type, id, label: id ? t.label : null };
}

/**
 * True when a lookup is keyed by something that is not a case id (an athlete's history, an
 * `athleteId` filter, another record's id): it never returns a case event, even to a holder of
 * `safeguarding.cases.read`, so no query ties a child to a case (ACA-2200).
 */
export const notCaseKey = (targetId: string | null | undefined): boolean =>
  !targetId || !targetId.startsWith(CASE_ID_PREFIX);

const WITHHELD_ACTOR: AuditEventViewWire["actor"] = {
  userId: null,
  personId: null,
  name: "Reporter withheld",
  role: "system",
};

/**
 * The view a reader who may read cases gets of a case event, built from an ALLOW-LIST of fields
 * (never a copy with a few fields removed, so a field added to the event later stays out until it
 * is named here): no child, no reporter, no summary, no reason, no request id. Other events pass
 * through unchanged.
 */
export function redactSafeguardingView(v: AuditEventViewWire): AuditEventViewWire {
  if (!isSafeguardingEvent(v)) return v;
  return {
    id: v.id,
    seq: v.seq,
    tenantId: v.tenantId,
    scopePath: v.scopePath,
    actor: v.action === REPORTER_ACTION ? WITHHELD_ACTOR : v.actor,
    action: v.action,
    // The case's id and reference only: an old case read named the child (id and first name).
    target: caseTarget(v.target),
    changes: v.changes.filter((c) => KEPT_FIELDS.has(c.field)),
    reason: null,
    reasonMasked: false,
    redacted: v.redacted,
    revealable: v.revealable,
    requestId: "",
    idempotencyKey: null,
    occurredAt: v.occurredAt,
    retention: v.retention,
    retainUntil: v.retainUntil,
    // ACA-4009: no `contentDigest`, `prevHash` or `hash`: they are hashes over the fields this
    // view withholds (the chain is verified on the server). No `ipHash` / `uaHash` (wave h3: no
    // view carries the device hashes).
  };
}

/**
 * Events whose actor is a REPORTER, who must never be named to the people who read the log: a
 * concern raised (`safeguarding_case.raised`: its actor is the raiser), a message reported to the
 * safeguarding lead, a community post or comment reported, and a file uploaded as safeguarding
 * evidence. The event stays visible to whoever may see it (that a report happened, and when); who
 * made it does not, and no actor filter, name search or actor list finds it by the reporter,
 * whoever reads (the safeguarding lead too).
 */
export function isReporterEvent(e: {
  action: string;
  target: { type: string; label: string | null };
}): boolean {
  return (
    e.action === REPORTER_ACTION ||
    e.action === "message.reported" ||
    e.action === "community_content.reported" ||
    (e.action === "file.uploaded" && e.target.label === "safeguarding_evidence")
  );
}

/** SQL for "this row is not a reporter event" (used where a filter or a list would name the actor). */
export const notReporterSql = (alias: string): string =>
  `NOT (${alias}.action IN ('${REPORTER_ACTION}', 'message.reported', 'community_content.reported') OR (${alias}.action = 'file.uploaded' AND ${alias}.event->'target'->>'label' = 'safeguarding_evidence'))`;

/** Fields of a reporter event that point back at the reporter through another event. */
const REPORTER_LINKS: ReadonlySet<string> = new Set(["reusedFrom"]);

/**
 * The view with a reporter's identity withheld (every other event passes through). Not only the
 * actor: the request id and idempotency key are the same on the reporter's other events, and
 * `reusedFrom` names their own earlier upload, so each would find them again. (The salted IP / UA
 * hashes never reach a view at all: `toWireView` drops them, ACA-4009 wave h3.)
 */
export function withholdReporter(v: AuditEventViewWire): AuditEventViewWire {
  if (!isReporterEvent(v)) return v;
  return {
    ...v,
    actor: WITHHELD_ACTOR,
    requestId: "",
    idempotencyKey: null,
    changes: v.changes.filter((c) => !REPORTER_LINKS.has(c.field)),
  };
}
