import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

const ts = () => p.datetime().columnType("timestamptz");
const tsNull = () => p.datetime().columnType("timestamptz").nullable();

export const NotificationRow = defineEntity({
  name: "NotificationRow",
  tableName: "notifications",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("notification"),
    ...tenantColumns(),
    recipientUserId: publicIdRef("user"),
    category: p.text(),
    kind: p.text(),
    title: p.text(),
    body: p.text(),
    athleteId: publicIdRef("athlete").nullable(),
    data: p.json<Record<string, string | number | boolean | null>>(),
    deepLink: p.json<{ mobile: string; console: string }>().nullable(),
    actions: p.json<{ kind: string; label: string; navigates: boolean }[]>(),
    mandatory: p.boolean(),
    inInbox: p.boolean(),
    dedupeKey: p.text(),
    createdAt: ts(),
    readAt: tsNull(),
    archivedAt: tsNull(),
    actedWith: p.text().nullable(),
    /** "Let AI draft this" (in-app only; null unless the assistant allowed it at delivery). */
    ai: p.json<{ kind: string; capability: string; recordRef: string | null }>().nullable(),
  },
});

export interface AttemptJson {
  at: string;
  status: string;
  error?: string;
}

export const DeliveryRow = defineEntity({
  name: "DeliveryRow",
  tableName: "deliveries",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("delivery"),
    ...tenantColumns(),
    notificationId: publicIdRef("notification"),
    recipientUserId: publicIdRef("user"),
    channel: p.text(),
    mode: p.text(),
    status: p.text(),
    attempts: p.json<AttemptJson[]>(),
    providerRef: p.text().nullable(),
    sendAt: ts(),
    nextRetryAt: tsNull(),
    lastError: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
    /** Set (committed) right before the provider is called (every channel, ACA-2242); null = never called. */
    providerCallAt: tsNull(),
    // SMS (spec 048): provider, account model, billable units, sha256 of the number sent to.
    provider: p.text().nullable(),
    accountModel: p.text().nullable(),
    units: p.integer().nullable(),
    toHash: p.text().nullable(),
    // ACA-2242 (migration 25): the lane order and the claim's lease (the pre-send mark is
    // `providerCallAt`, ACA-2185).
    priority: p.integer().default(5),
    claimedUntil: tsNull(),
    // Migration 26 (ACA-2242, CTO ruling): an emergency push re-sent once by the reaper, and when
    // its final failure was reported to safety's roll-call.
    resentAt: tsNull(),
    undeliveredReportedAt: tsNull(),
  },
});

export const PushDeviceRow = defineEntity({
  name: "PushDeviceRow",
  tableName: "push_devices",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("pushDevice"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    platform: p.text(),
    token: p.text(),
    createdAt: ts(),
    revokedAt: tsNull(),
  },
});

export const AnnouncementRow = defineEntity({
  name: "AnnouncementRow",
  tableName: "announcements",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("announcement"),
    ...tenantColumns(),
    audience: p.json<{ scopeIds: string[]; teamIds: string[]; personas: string[] }>(),
    channels: p.array().columnType("text[]"),
    title: p.text(),
    body: p.text(),
    translations: p.json<Record<string, { title: string; body: string }>>().defaultRaw("'{}'"),
    pinned: p.boolean(),
    sendAt: ts(),
    status: p.text(),
    recipients: p.integer(),
    recipientIds: p.array().columnType("uuid[]"),
    audienceLabel: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    /** The create request's Idempotency-Key: unique per (tenant, creator), the durable claim. */
    idempotencyKey: p.text().nullable(),
    /** When the fan-out was released (status `sending`); the stuck-send sweeper reads it. */
    sendingSince: tsNull(),
  },
});

/** Rows 20.3 / 20.14: one background job a member started, and its progress. */
export const BackgroundJobRow = defineEntity({
  name: "BackgroundJobRow",
  tableName: "background_jobs",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("backgroundJob"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    kind: p.text(),
    label: p.text(),
    status: p.text(),
    done: p.integer(),
    total: p.integer().nullable(),
    step: p.text().nullable(),
    link: p.text().nullable(),
    /** The file an export made (a platform/files public id), or null. */
    fileId: p.text().nullable(),
    error: p.text().nullable(),
    startedAt: ts(),
    updatedAt: ts(),
    finishedAt: tsNull(),
    /** V2: the Encore service whose worker resumes it; null when it ran inside a request. */
    service: p.text().nullable(),
    /** V2: the producer still keeps its input, so a resume / retry can carry on. */
    resumable: p.boolean().default(false),
    /** V2: 1 + resumes + retries; fences an older attempt's progress. */
    attempts: p.integer().default(1),
    /** V3: the same file / filters (a hash), refused twice while running. */
    dedupeKey: p.text().nullable(),
    /** V3: the scope a job of this kind holds exclusively while running. */
    lockKey: p.text().nullable(),
    /** A hash of the caller and the client's idempotency key: the same key is the same job. */
    idempotencyKey: p.text().nullable(),
  },
});

export const ENTITIES = [
  NotificationRow,
  DeliveryRow,
  PushDeviceRow,
  AnnouncementRow,
  BackgroundJobRow,
];

export type NotificationE = InferEntity<typeof NotificationRow>;
export type DeliveryE = InferEntity<typeof DeliveryRow>;
export type PushDeviceE = InferEntity<typeof PushDeviceRow>;
export type AnnouncementE = InferEntity<typeof AnnouncementRow>;
export type BackgroundJobE = InferEntity<typeof BackgroundJobRow>;
