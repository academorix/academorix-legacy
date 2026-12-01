// Academorix file contract:
// Purpose: Declares the five topics (connection changed, session imported, cost incurred, webhook received, EPTS job requested) with their versioned payload types.
// Boundary: what wearable-events.event declares and nothing the rest of the wearables module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { Topic } from "encore.dev/pubsub";

/*
 * Topics wearables publishes. Subscribers import only the Topic (the one allowed cross-service
 * import). Payloads are versioned, carry `tenantId` + a stable `dedupeKey`, and use public ids.
 * No names, no tokens, no raw provider payloads.
 */

/**
 * `wearables.connection-changed` v1 — notifications tells the people in `notifyUserIds`
 * (the guardian / adult athlete who connected). `needs_reconnect` = Footbar refused the refresh
 * token (`invalid_grant`); `revoked` = the player removed the app (webhook) or it was disconnected.
 */
export interface WearableConnectionChangedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  connectionId: string;
  athleteId: string;
  provider: "footbar";
  kind: "connected" | "needs_reconnect" | "revoked";
  reason: string | null;
  notifyUserIds: string[];
  occurredAt: string;
}

export const wearableConnectionChanged = new Topic<WearableConnectionChangedV1>(
  "wearable-connection-changed",
  { deliveryGuarantee: "at-least-once" },
);

/** The measurements `suggestAttributeDeltas` reads (SI units). */
export interface SuggestionInputV1 {
  startsAt: string;
  durationS: number;
  playingTimeS: number | null;
  maxSprintSpeedMps: number | null;
  accelerationS: number | null;
  shotCount: number;
  maxShotSpeedMps: number | null;
}

/**
 * `wearables.session-imported` v1 — a Footbar session was imported (or re-fetched). Development
 * (agent-be-growth) owns PlayerCard attributes, so it runs `suggestAttributeDeltas(sportKey,
 * "footbar", current, recent)` itself and keeps the pending suggestions; a coach approves.
 * `recent` is the athlete's latest sessions (newest first, at most 10).
 */
export interface WearableSessionImportedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  athleteId: string;
  wearableSessionId: string;
  provider: "footbar";
  sportKey: string | null;
  activity: string;
  matchedEventId: string | null;
  matchedTeamId: string | null;
  recent: SuggestionInputV1[];
  occurredAt: string;
}

export const wearableSessionImported = new Topic<WearableSessionImportedV1>(
  "wearable-session-imported",
  { deliveryGuarantee: "at-least-once" },
);

/**
 * `wearables.cost-incurred` v1 — a paid provider call succeeded (EPTS: tracking + events = one
 * billed unit). The money services (agent-be-money) post it to the academy's ledger as a
 * pass-through cost; `amountMinor` is in the provider's currency (EUR), FX is theirs.
 * `dedupeKey` = the EPTS request id, so a redelivery posts once.
 */
export interface WearableCostIncurredV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  provider: "footbar";
  kind: "epts";
  eptsRequestId: string;
  wearableSessionId: string;
  athleteId: string;
  units: number;
  amountMinor: number;
  currency: string;
  tier: string;
  requestedByUserId: string;
  occurredAt: string;
}

export const wearableCostIncurred = new Topic<WearableCostIncurredV1>("wearable-cost-incurred", {
  deliveryGuarantee: "at-least-once",
});

// --- internal queues (this service only) -----------------------------------------------------------

/** A webhook delivery accepted by the intake (already deduped). The body is only a hint. */
export interface FootbarWebhookReceived {
  idempotencyKey: string;
  kind: "session" | "deauthorized" | "user_update";
  aspect: string | null;
  sessionId: number | null;
  userId: number;
  eventTime: string;
  /**
   * A deauthorization only, flag on (ACA-2981): the sender's rate-limit network key (an IPv4
   * address or an IPv6 /64, from limitNetworkOf), the key the intake miss rule counts by, so a
   * revoke claim Footbar refutes counts as a path-token miss there. Never logged or written to a table.
   */
  network?: string | null;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const footbarWebhookReceived = new Topic<FootbarWebhookReceived>(
  "footbar-webhook-received",
  {
    deliveryGuarantee: "at-least-once",
  },
);

/** Run (or retry) one confirmed EPTS request. */
export interface EptsJob {
  tenantId: string;
  eptsRequestId: string;
}

/** @internal-job — only this service publishes and subscribes; exempt from event versioning. */
export const eptsJobRequested = new Topic<EptsJob>("epts-job-requested", {
  deliveryGuarantee: "at-least-once",
});
