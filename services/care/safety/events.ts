import { Topic } from "encore.dev/pubsub";

/*
 * `safety.safety-alert` v1 — safety facts other services act on. Ids only; no names, no case
 * detail, no medical data. Notifications are delivered separately through
 * notifications' internal `emitIntents` (safeguarding intents are mandatory there).
 *
 *   pickup_blocked   an unknown / unauthorised collector at the gate — the child stays with the
 *                    coach; `recipientUserIds` = the pickup lead (or DSL rota) + the guardians
 *   pickup_released  a child was released (`refId` = the pickup event)
 *   concern_raised   a safeguarding concern was routed to the DSL rota (`severity` set)
 *   incident_reported an incident report awaits the guardian's sign-off
 *   emergency_sent   an emergency broadcast went out (`refId` = the broadcast)
 *   assignment_blocked a staff member's required credential lapsed (`staffId` set) — scheduling
 *                    may stop assigning them
 */
export interface SafetyAlertV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind:
    | "pickup_blocked"
    | "pickup_released"
    | "concern_raised"
    | "incident_reported"
    | "emergency_sent"
    | "assignment_blocked";
  refId: string;
  athleteId: string | null;
  eventId: string | null;
  staffId: string | null;
  severity: string | null;
  recipientUserIds: string[];
  occurredAt: string;
}

export const safetyAlert = new Topic<SafetyAlertV1>("safety-alert", {
  deliveryGuarantee: "at-least-once",
});
