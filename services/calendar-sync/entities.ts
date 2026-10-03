import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * calendar-sync's tenant-owned tables. The global-by-design ones (calendar_oauth_states,
 * calendar_channels) are read with plain SQL through `withGlobal`.
 */

const ts = () => p.datetime().columnType("timestamptz");

/** A staff member's calendar link. Tokens are one AES-GCM blob that never leaves this service. */
export const CalendarConnectionRow = defineEntity({
  name: "CalendarConnectionRow",
  tableName: "calendar_connections",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("calendarLink"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    provider: p.text(),
    status: p.text(),
    pushEnabled: p.boolean(),
    freeBusyEnabled: p.boolean(),
    tokenKeyId: p.text().nullable(),
    tokenBlob: p.text().nullable(),
    tokenExpiresAt: ts().nullable(),
    syncToken: p.text().nullable(),
    channelId: p.text().nullable(),
    channelResourceId: p.text().nullable(),
    channelExpiresAt: ts().nullable(),
    lastSyncAt: ts().nullable(),
    statusReason: p.text().nullable(),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

/** A busy interval from a synced calendar — times only (the provider id is hashed). */
export const BusyItemRow = defineEntity({
  name: "BusyItemRow",
  tableName: "busy_items",
  filters: tenantFilters(),
  properties: {
    connectionId: publicIdPk("calendarLink").fieldName("connection_id"),
    itemKey: p.text().primary(),
    ...tenantColumns(),
    startsAt: ts(),
    endsAt: ts(),
  },
});

/** One of our sessions written into a connected calendar. */
export const PushedEventRow = defineEntity({
  name: "PushedEventRow",
  tableName: "pushed_events",
  filters: tenantFilters(),
  properties: {
    connectionId: publicIdPk("calendarLink").fieldName("connection_id"),
    eventId: publicIdPk("event").fieldName("event_id"),
    ...tenantColumns(),
    externalId: p.text(),
    updatedAt: ts(),
  },
});

/** Read model: which staff records a user is (fed by the staff owner through `syncStaffLinks`). */
export const StaffLinkRow = defineEntity({
  name: "StaffLinkRow",
  tableName: "staff_links",
  filters: tenantFilters(),
  properties: {
    userId: publicIdPk("user").fieldName("user_id"),
    staffId: publicIdPk("staff").fieldName("staff_id"),
    ...tenantColumns(),
    staffName: p.text().fieldName("staff_name").default(""),
    updatedAt: ts(),
  },
});

/** A user's console preferences for calendar sync (today: the free/busy overlay switch). */
export const CalendarPrefRow = defineEntity({
  name: "CalendarPrefRow",
  tableName: "calendar_prefs",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdRef("tenant").fieldName("tenant_id").primary(),
    userId: publicIdPk("user").fieldName("user_id"),
    overlayEnabled: p.boolean().fieldName("overlay_enabled"),
    updatedAt: ts(),
  },
});

export const ENTITIES = [
  CalendarConnectionRow,
  BusyItemRow,
  PushedEventRow,
  StaffLinkRow,
  CalendarPrefRow,
];

export type CalendarConnection = InferEntity<typeof CalendarConnectionRow>;
