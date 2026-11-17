import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of wearables' entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 *
 * The choices, from the PII table in AGENTS.md. A child's session readings (title, activity,
 * position, metrics, match) and EPTS aggregates are personal. OAuth tokens, their key id and the
 * EPTS confirmation token hash are secret. The consent row records a guardian's decision to share
 * a child's data: the table calls it internal, but its provider and grant and revoke times are
 * personal here as the stricter choice. Ids, foreign keys, timestamps and statuses are internal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  PlacementRow: {
    athleteId: "internal",
    teamId: "internal",
    tenantId: "internal",
    scopeId: "internal",
    scopePath: "internal",
    sportKey: "internal",
    active: "internal",
    updatedAt: "internal",
  },
  ConsentRow: {
    id: "internal",
    tenantId: "internal",
    athleteId: "internal",
    grantedBy: "internal",
    provider: "personal",
    grantedAt: "personal",
    revokedAt: "personal",
  },
  ConnectionRow: {
    id: "internal",
    tenantId: "internal",
    athleteId: "internal",
    provider: "internal",
    status: "internal",
    scope: "internal",
    externalUserId: "internal",
    connectedBy: "internal",
    consentId: "internal",
    connectedAt: "internal",
    lastSyncAt: "internal",
    statusReason: "internal",
    tokenExpiresAt: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    tokenKeyId: "secret",
    tokenBlob: "secret",
  },
  SessionRow: {
    id: "internal",
    tenantId: "internal",
    connectionId: "internal",
    athleteId: "internal",
    provider: "internal",
    externalId: "internal",
    startsAt: "internal",
    endsAt: "internal",
    matchEventId: "internal",
    matchTeamId: "internal",
    importedAt: "internal",
    updatedAt: "internal",
    title: "personal",
    activity: "personal",
    position: "personal",
    metrics: "personal",
    match: "personal",
  },
  EptsRow: {
    id: "internal",
    tenantId: "internal",
    wearableSessionId: "internal",
    requestedBy: "internal",
    status: "internal",
    quoteExpiresAt: "internal",
    priceMinor: "internal",
    currency: "internal",
    tier: "internal",
    retryAfterS: "internal",
    nextAttemptAt: "internal",
    attempts: "internal",
    error: "internal",
    costRecordedAt: "internal",
    createdAt: "internal",
    updatedAt: "internal",
    requestedByName: "personal",
    summary: "personal",
    tokenHash: "secret",
  },
});
