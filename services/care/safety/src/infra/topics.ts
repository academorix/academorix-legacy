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

/**
 * `safety.consent-changed` v1 — a guardian (or an adult athlete) changed a Consent Centre
 * decision. Ids, the kind and the new answer only (no names, no note). Published after the
 * decision is committed; at-least-once, so a consumer keeps the latest by `occurredAt`.
 * Community follows it (photo, marketing and, ACA-3163, `community_video` for community live,
 * clips and replays; never the coaching `video`); Assistant deletes its stored AI drafts about a child when the "ai"
 * consent is withdrawn (C9, review F9); video-analysis acts on a `video_analysis` withdrawal (phase
 * 5a, ADR 0041: unlinks the athlete's tracks and deletes their derived metrics) and on
 * `skills_challenges` / `video`; other services may act on their own kinds.
 *
 *   kind     a Consent Centre kind (photo | video | medical_sharing | data_sharing | marketing |
 *            ai | video_analysis | leaderboard_name | skills_challenges | community_video)
 *   granted  the new answer (the Consent Centre is opt-in: no decision = not granted)
 */
export interface ConsentChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  /** A Consent Centre kind (`photo` … `ai`, `video_analysis`). */
  kind: string;
  granted: boolean;
  /**
   * ACA-2584: who stands behind the current answer: person | paper | paper_legacy. Absent from
   * events published before the ruling (read as person).
   */
  basis?: string;
  /**
   * ACA-2584 / ACA-1883: the answer in force when published (`consentInForce` with the academy's
   * re-ask policy: a photo yes with no wording version past its grace is false), and the time an
   * in-force yes stops counting on its own (null: until someone answers again). Consumers that
   * keep the answer read these, never the raw `granted`. Absent from older events.
   */
  inForce?: boolean;
  inForceUntil?: string | null;
  /**
   * D1 (ACA-2584): the latest decision time on record for the athlete and kind (set-aside ones
   * included), and when the answer was read. A consumer that keeps the answer keeps the one with
   * the greater (`decisionsThrough`, `resolvedAt`), never the greater `occurredAt`: the standing
   * decision can be older than a decision it outranks. Absent from older events (read as
   * `occurredAt`).
   */
  decisionsThrough?: string;
  resolvedAt?: string;
  /** R4: the answer is a migrated tick nobody's name was recorded with ("not confirmed"). */
  unattributed?: boolean;
  /** R2: a paper form received after a guardian's own no waits for the guardian to confirm. */
  pendingPaper?: boolean;
  occurredAt: string;
}

export const consentChanged = new Topic<ConsentChangedV1>("consent-changed", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `safety.emergency-handoff` v1 — internal to safety: hand the rest of a stored emergency alert's
 * recipients to notifications, in chunks of 500, from where the last confirmed chunk ended. Keyed
 * per broadcast; a handler failure is retried by Pub/Sub until every recipient was handed off.
 * Ids only.
 */
export interface EmergencyHandoffV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  broadcastId: string;
  occurredAt: string;
}

export const emergencyHandoff = new Topic<EmergencyHandoffV1>("emergency-handoff", {
  deliveryGuarantee: "at-least-once",
});
