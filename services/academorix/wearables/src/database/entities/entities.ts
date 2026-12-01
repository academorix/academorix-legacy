// Academorix file contract:
// Purpose: entities, part of this unit.
// Boundary: what entities declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md

import {
  publicIdPk,
  publicIdRef,
  scopedColumns,
  scopedFilters,
  tenantColumns,
  tenantFilters,
} from "@academorix/db";
import type { SessionMatch, WearableMetrics } from "@academorix/domain";
import type { RevokeCheckMark } from "../../modules/wearables/functions/revoke-check.function";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * wearables' tenant-owned tables. The global-by-design ones (oauth_states, footbar_users,
 * webhook_deliveries, request_budget) are read with plain SQL through `withGlobal`.
 */

const ts = () => p.datetime().columnType("timestamptz");

/** Read model (people.enrollment-changed): an athlete's team placements — paths for own-teams. */
export const PlacementRow = defineEntity({
  name: "PlacementRow",
  tableName: "athlete_placements",
  filters: scopedFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    teamId: publicIdPk("team").fieldName("team_id"),
    ...scopedColumns(),
    sportKey: p.text(),
    active: p.boolean(),
    updatedAt: ts(),
  },
});

/** "Share Footbar data with <academy>", recorded before an authorize URL is handed out. */
export const ConsentRow = defineEntity({
  name: "ConsentRow",
  tableName: "data_consents",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("dataConsent"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    provider: p.text(),
    grantedBy: publicIdRef("user"),
    grantedAt: ts(),
    revokedAt: ts().nullable(),
    /** The consent wording the app showed (`FOOTBAR_CONSENT_TEXT_VERSION`); null when it didn't say. */
    textVersion: p.text().nullable(),
  },
});

/** An athlete's Footbar link. The tokens are one AES-GCM blob; they never leave this service. */
export const ConnectionRow = defineEntity({
  name: "ConnectionRow",
  tableName: "connections",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("connection"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    provider: p.text(),
    status: p.text(),
    scope: p.text(),
    externalUserId: p.text().nullable(),
    connectedBy: publicIdRef("user"),
    consentId: publicIdRef("dataConsent"),
    connectedAt: ts().nullable(),
    lastSyncAt: ts().nullable(),
    statusReason: p.text().nullable(),
    tokenKeyId: p.text().nullable(),
    tokenBlob: p.text().nullable(),
    tokenExpiresAt: ts().nullable(),
    /** A Footbar revoke claim being checked with the API (ACA-2981): ids, counts, times only. */
    revokeCheck: p.json<RevokeCheckMark>().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** One imported Footbar session (metrics in SI units) and what it matched. */
export const SessionRow = defineEntity({
  name: "SessionRow",
  tableName: "wearable_sessions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("wearableSession"),
    ...tenantColumns(),
    connectionId: publicIdRef("connection"),
    athleteId: publicIdRef("athlete"),
    provider: p.text(),
    externalId: p.text(),
    title: p.text(),
    activity: p.text(),
    position: p.text().nullable(),
    startsAt: ts(),
    endsAt: ts(),
    metrics: p.json<WearableMetrics>(),
    match: p.json<SessionMatch>(),
    matchEventId: publicIdRef("event").nullable(),
    matchTeamId: publicIdRef("team").nullable(),
    importedAt: ts(),
    updatedAt: ts(),
  },
});

export interface EptsSummary {
  speedBands: { key: string; label: string; seconds: number; meters: number }[];
  highAccCount: number;
  highDecCount: number;
  maxSpeedMps: number;
  distanceM: number;
  gestureSeconds: Record<string, number>;
  shots: { at: string; speedMps: number }[];
  phases: { at: string; phase: string }[];
}

/** A coach-confirmed, paid EPTS fetch: quote → confirmation token → job → aggregates. */
export const EptsRow = defineEntity({
  name: "EptsRow",
  tableName: "epts_requests",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("eptsRequest"),
    ...tenantColumns(),
    wearableSessionId: publicIdRef("wearableSession"),
    requestedBy: publicIdRef("user"),
    requestedByName: p.text(),
    status: p.text(),
    tokenHash: p.text(),
    quoteExpiresAt: ts(),
    priceMinor: p.integer(),
    currency: p.text(),
    tier: p.text(),
    retryAfterS: p.integer().nullable(),
    nextAttemptAt: ts().nullable(),
    attempts: p.integer(),
    summary: p.json<EptsSummary>().nullable(),
    error: p.text().nullable(),
    costRecordedAt: ts().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export type Placement = InferEntity<typeof PlacementRow>;
export type Connection = InferEntity<typeof ConnectionRow>;
export type WearableSessionEntity = InferEntity<typeof SessionRow>;
export type Epts = InferEntity<typeof EptsRow>;
