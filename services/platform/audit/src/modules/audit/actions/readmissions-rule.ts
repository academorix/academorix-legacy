/**
 * @file readmissions-rule.ts
 * @description The pure rules of the safeguarding lead's readmission view (ACA-2769 k2 ADDITIONS
 * (2), CTO 1 Dec 2026): which audit events it shows, who may open it, and the one shape an event
 * takes in it. No I/O: readmissions.ts reads the rows and applies these; readmissions-rule.test.ts
 * pins every branch.
 *
 * The view is NOT the audit log. It shows exactly two actions, `family_invite.readmission_confirmed`
 * and `family_invite.readmission_declined`, and of each only ids, the earlier end's category and the
 * day: never an actor's name, a target label, a reason, a scope or any other field of the event.
 * It is gated on the DSL rota's existing keys (the same two that let a person confirm a `removed`
 * return, people guardian-return-rule.ts `SAFEGUARDING_CONFIRM_PERMISSIONS`), never on
 * `audit.view`: owner / admin alone (who hold `audit.view`) are refused; front desk is refused.
 *
 * Purpose: let the safeguarding lead see every guardian return staff confirmed or declined.
 * Boundary: pure; no name, address, child, reason or free text enters the view.
 * Governing contract: Linear ACA-2769; services/platform/audit/AGENTS.md.
 */

/** The only actions the view shows. Any other event, whatever it is, never reaches it. */
export const READMISSION_ACTIONS = [
  "family_invite.readmission_confirmed",
  "family_invite.readmission_declined",
] as const;

/**
 * The DSL rota's keys that open the view (iam permissions.ts; held by the `dsl` role only,
 * restricted, never implied by owner or admin). Any one is enough, on the event's own node. The same
 * two keys people's `SAFEGUARDING_CONFIRM_PERMISSIONS` lists (readmissions-rule.test.ts pins it).
 */
export const READMISSION_VIEW_PERMISSIONS = [
  "safeguarding.cases.manage",
  "messages.oversee",
] as const;

/** What staff did with the return. Written out: it reaches an Encore response. */
export type ReadmissionOutcome = "confirmed" | "declined";

/** The earlier end's category, as staff saw it. Written out: it reaches an Encore response. */
export type ReadmissionCategory = "removed" | "left" | "deprovisioned" | "account_deleted";

/** Every category, checked against the union. */
export const READMISSION_CATEGORIES = [
  "removed",
  "left",
  "deprovisioned",
  "account_deleted",
] as const satisfies readonly ReadmissionCategory[];

/** One confirmed or declined return as the safeguarding lead sees it: ids, category, day. */
export interface ReadmissionAuditItemWire {
  /** The audit event (`aev_…`). */
  id: string;
  outcome: ReadmissionOutcome;
  /** The family invite the return was about. */
  inviteId: string;
  /** Who confirmed or declined it (`usr_…`), never a name; null for a system write. */
  actorUserId: string | null;
  /** The earlier end's category; null when the event did not record one. */
  category: ReadmissionCategory | null;
  /** The day it happened (YYYY-MM-DD, UTC); never a time. */
  on: string;
}

/** A page of the view, newest first. */
export interface ReadmissionAuditPageWire {
  items: ReadmissionAuditItemWire[];
  nextCursor: string | null;
}

/** The fields of a stored audit event the view reads (and nothing else). */
export interface ReadmissionEventFacts {
  id: string;
  action: string;
  actor: { userId: string | null };
  target: { type: string; id: string };
  changes: readonly { field: string; after?: unknown }[];
  occurredAt: string;
}

/** Whether the action is one the view shows. */
export function isReadmissionAction(action: string): boolean {
  return (READMISSION_ACTIONS as readonly string[]).includes(action);
}

/** Whether a stored value is a category (anything else reads as null, never passed on). */
export function readmissionCategoryOf(v: unknown): ReadmissionCategory | null {
  return typeof v === "string" && (READMISSION_CATEGORIES as readonly string[]).includes(v)
    ? (v as ReadmissionCategory)
    : null;
}

/**
 * The view of one event, built from an ALLOW-LIST of fields (a field added to the event later stays
 * out until it is named here). Null for any event that is not one of the two readmission actions on
 * a family invite: it never reaches the view.
 */
export function readmissionItem(e: ReadmissionEventFacts): ReadmissionAuditItemWire | null {
  if (!isReadmissionAction(e.action) || e.target.type !== "family_invite") return null;
  return {
    id: e.id,
    outcome: e.action === "family_invite.readmission_confirmed" ? "confirmed" : "declined",
    inviteId: e.target.id,
    actorUserId: e.actor.userId ?? null,
    category: readmissionCategoryOf(e.changes.find((c) => c.field === "category")?.after),
    on: new Date(e.occurredAt).toISOString().slice(0, 10),
  };
}
