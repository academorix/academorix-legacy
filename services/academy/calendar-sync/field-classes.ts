import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of this service's entities (platform foundations F7, wave 1: data
 * and a report; nothing reads it at run time). Read by `tools/scripts/field-classes.mjs` into
 * `docs/privacy/field-classes.json`. Keys: the `name` of the entity in `entities.ts`, then the
 * property name.
 *
 * The choices: The OAuth token blob and the provider's incremental sync token are
 * secret; the key id of the blob is taken as secret too (the stricter class). Busy intervals hold
 * times only (provider event ids are stored as SHA-256), so they are internal; the staff name in
 * the read model is personal.
 */
export const FIELD_CLASSES = defineFieldClasses({
  CalendarConnectionRow: {
    id: "internal",
    tenantId: "internal",
    userId: "internal",
    provider: "internal",
    status: "internal",
    pushEnabled: "internal",
    freeBusyEnabled: "internal",
    tokenKeyId: "secret",
    tokenBlob: "secret",
    tokenExpiresAt: "internal",
    syncToken: "secret",
    channelId: "internal",
    channelResourceId: "internal",
    channelExpiresAt: "internal",
    lastSyncAt: "internal",
    statusReason: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
  BusyItemRow: {
    connectionId: "internal",
    itemKey: "internal",
    tenantId: "internal",
    startsAt: "internal",
    endsAt: "internal",
  },
  PushedEventRow: {
    connectionId: "internal",
    eventId: "internal",
    tenantId: "internal",
    externalId: "internal",
    updatedAt: "internal",
  },
  StaffLinkRow: {
    userId: "internal",
    staffId: "internal",
    tenantId: "internal",
    staffName: "personal",
    updatedAt: "internal",
  },
  CalendarPrefRow: {
    tenantId: "internal",
    userId: "internal",
    overlayEnabled: "internal",
    updatedAt: "internal",
  },
});
