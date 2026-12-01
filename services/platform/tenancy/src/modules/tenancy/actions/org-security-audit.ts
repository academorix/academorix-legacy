import type { Iso } from "@academorix/domain";

import type { AuditRecordedV1 } from "../../../../../audit/src/infra/topics";

/*
 * Audit lines an organization's sign-in rules leave in each of its academies (ids only: no name,
 * address, device or count of people), so "Open the audit log" shows them wherever the reader looks
 * (as the break-glass sign-in's, org-break-glass.ts). Pure, so the rules are tested on their own.
 *
 *   organization.sessions_ended       an owner or admin pressed "Sign everyone out now" beside the
 *                                     single-sign-on switch: actor by id and role, the
 *                                     actor as the target under the organization (as the
 *                                     break-glass line)
 *   organization.guest_role_flagged   a guest (an address on none of the organization's verified
 *                                     single sign-on domains, option A, FIG-88) was found holding
 *                                     an owner or admin role at sign-in: refused, and the grant
 *                                     flagged; the guest is the target, the system the actor
 */

/** The audit action "Sign everyone out now" leaves (in @academorix/audit's catalogue). */
export const SESSIONS_ENDED_AUDIT_ACTION = "organization.sessions_ended";
/** The audit action a flagged guest grant leaves (in @academorix/audit's catalogue). */
export const GUEST_ROLE_FLAGGED_AUDIT_ACTION = "organization.guest_role_flagged";

type Action = typeof SESSIONS_ENDED_AUDIT_ACTION | typeof GUEST_ROLE_FLAGGED_AUDIT_ACTION;

interface LineInput {
  action: Action;
  accountId: string;
  /** The person by id, or null for the system (sign-in rules). */
  actor: { userId: string | null; role: string; name: string };
  target: { type: string; id: string };
  /** Every academy of the organization (`ten_…`) with its root scope path. */
  roots: ReadonlyMap<string, string>;
  at: Iso;
  requestId: string;
  /** What makes a retry of the same event seal once per academy. */
  dedupe: string;
}

function lines(input: LineInput): AuditRecordedV1[] {
  return [...input.roots.entries()]
    .filter(([tenantId, root]) => !!tenantId && !!root)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tenantId, scopePath]) => ({
      version: 1,
      dedupeKey: `${input.action}:${input.dedupe}`,
      tenantId,
      scopePath,
      actor: {
        userId: input.actor.userId,
        personId: null,
        name: input.actor.name,
        role: input.actor.role,
        onBehalfOf: null,
      },
      action: input.action,
      target: {
        type: input.target.type,
        id: input.target.id,
        label: null,
        athleteId: null,
        eventId: null,
        parent: { type: "organization", id: input.accountId },
      },
      changes: [],
      reason: null,
      requestId: input.requestId,
      idempotencyKey: null,
      ipHash: null,
      uaHash: null,
      occurredAt: input.at,
    }));
}

/** "Sign everyone out now": one line per academy, the actor and the organization by id. */
export function sessionsEndedAuditMessages(input: {
  accountId: string;
  actorUserId: string;
  /** owner · admin */
  actorRole: string;
  roots: ReadonlyMap<string, string>;
  at: Iso;
  requestId: string;
}): AuditRecordedV1[] {
  return lines({
    action: SESSIONS_ENDED_AUDIT_ACTION,
    accountId: input.accountId,
    actor: {
      userId: input.actorUserId,
      role: input.actorRole,
      name: input.actorRole === "owner" ? "Organization owner" : "Organization admin",
    },
    target: { type: "user", id: input.actorUserId },
    roots: input.roots,
    at: input.at,
    requestId: input.requestId,
    dedupe: `${input.accountId}:${input.actorUserId}:${input.at}`,
  });
}

/** A guest found holding an owner or admin role: one line per academy, the guest by id. */
export function guestRoleFlaggedAuditMessages(input: {
  accountId: string;
  guestUserId: string;
  roots: ReadonlyMap<string, string>;
  at: Iso;
  requestId: string;
}): AuditRecordedV1[] {
  return lines({
    action: GUEST_ROLE_FLAGGED_AUDIT_ACTION,
    accountId: input.accountId,
    actor: { userId: null, role: "system", name: "Sign-in rules" },
    target: { type: "user", id: input.guestUserId },
    roots: input.roots,
    at: input.at,
    requestId: input.requestId,
    dedupe: `${input.accountId}:${input.guestUserId}:${input.at}`,
  });
}
