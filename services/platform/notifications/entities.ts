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
    // SMS (spec 048): provider, account model, billable units, sha256 of the number sent to.
    provider: p.text().nullable(),
    accountModel: p.text().nullable(),
    units: p.integer().nullable(),
    toHash: p.text().nullable(),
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
  },
});

export type NotificationE = InferEntity<typeof NotificationRow>;
export type DeliveryE = InferEntity<typeof DeliveryRow>;
export type AnnouncementE = InferEntity<typeof AnnouncementRow>;

export const TemplateOverrideRow = defineEntity({
  name: "TemplateOverrideRow",
  tableName: "template_overrides",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("notificationOverride"),
    ...tenantColumns(),
    templateKey: p.text(),
    locale: p.text(),
    publishedVersion: p.integer().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const TemplateOverrideVersionRow = defineEntity({
  name: "TemplateOverrideVersionRow",
  tableName: "template_override_versions",
  filters: tenantFilters(),
  properties: {
    overrideId: publicIdRef("notificationOverride").primary(),
    version: p.integer().primary(),
    ...tenantColumns(),
    title: p.text().nullable(),
    body: p.text(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  NotificationRow,
  DeliveryRow,
  PushDeviceRow,
  AnnouncementRow,
  TemplateOverrideRow,
  TemplateOverrideVersionRow,
];
