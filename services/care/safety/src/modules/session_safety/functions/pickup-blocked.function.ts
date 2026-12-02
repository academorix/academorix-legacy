/**
 * @file pickup-blocked.function.ts
 * @description Who hears of a blocked pickup at the gate, and what they are told (ACA-3101 s7, CTO
 * ruling 2 Dec). Pure: the gate (`verifyPickup`) reads the facts inside its transaction, asks iam
 * after it commits (`noticeLeads`), and builds the notices here.
 *
 *   - Leads: the academy's pickup alert person when one is set (the pickup lead, as for a late
 *     pickup); otherwise the safeguarding leads who cover the child's node (the s4/s5 shared lead
 *     rule, `isSafeguardingLeadGrant`: that branch's leads and the root's leads), never a lead of
 *     another branch. A code that matches no child asks about the session's own node; a child with
 *     no node is the root's (its leads only).
 *   - Words: no child's name for anyone (leads or guardians), in the title, the body or the data;
 *     the child's id and the pickup event's id open the right screen, where access is checked.
 *
 * Purpose: the recipients and the notices of a blocked pickup, testable without a database.
 * Boundary: ids and node paths in; notification intents and the safety alert out. No I/O.
 * Runtime: any (pure).
 * Governing contract: Linear ACA-3101 (s7).
 */
import { pickupBlockedIntents, type NotificationIntent } from "@academorix/domain";

/** A blocked pickup the gate recorded, as read inside its transaction (ids and a node path only). */
export interface BlockedPickup {
  /** The child (`ath_…`), or null when the code matched nobody in the session. */
  athleteId: string | null;
  eventId: string;
  /** The child's node (null: the root's leads), or the session's node when the code matched nobody. */
  nodePath: string | null;
  guardianUserIds: readonly string[];
  /** UTC ISO time of the attempt. */
  at: string;
  /** The pickup event's id (`pke_…`), or a fresh reference when the code matched nobody. */
  pickupEventId: string;
  /** Local "HH:MM" for the body. */
  localTime: string;
}

/** The safety alert a blocked pickup publishes (the `safety-alert` topic's fields it sets). */
export interface BlockedPickupAlert {
  kind: "pickup_blocked";
  refId: string;
  athleteId: string | null;
  eventId: string;
  staffId: null;
  severity: null;
  recipientUserIds: string[];
}

/**
 * The leads a blocked pickup goes to: the pickup alert person when set, else the leads `leadsFor`
 * answers for the pickup's node (`noticeLeads`: the covering branch's leads and the root's leads;
 * the whole rota only when iam or tenancy can't answer). Sorted, no repeats.
 *
 * @param alertUserId - the academy's pickup alert person (`pickupPolicy.alertUserId`), or null.
 * @param leadsFor - the node-scoped lead lookup (`noticeLeads(...)`'s answer).
 * @param nodePath - the child's node, or the session's when the code matched nobody.
 */
export function blockedPickupLeads(
  alertUserId: string | null,
  leadsFor: (paths: readonly (string | null | undefined)[]) => string[],
  nodePath: string | null,
): string[] {
  const leads = alertUserId ? [alertUserId] : leadsFor([nodePath]);
  return [...new Set(leads)].sort();
}

/**
 * The notices of a blocked pickup: one per lead and one per guardian (no child's name anywhere), and
 * the safety alert to the leads and the guardians.
 *
 * @param p - the blocked pickup.
 * @param leadUserIds - from `blockedPickupLeads`.
 */
export function blockedPickupNotices(
  p: BlockedPickup,
  leadUserIds: readonly string[],
): { intents: NotificationIntent[]; alert: BlockedPickupAlert } {
  return {
    intents: pickupBlockedIntents({
      athleteId: p.athleteId ?? "",
      eventId: p.eventId,
      leadUserIds,
      guardianUserIds: p.guardianUserIds,
      at: p.at,
      pickupEventId: p.pickupEventId,
      localTime: p.localTime,
    }),
    alert: {
      kind: "pickup_blocked",
      refId: p.pickupEventId,
      athleteId: p.athleteId,
      eventId: p.eventId,
      staffId: null,
      severity: null,
      recipientUserIds: [...new Set([...leadUserIds, ...p.guardianUserIds])],
    },
  };
}
