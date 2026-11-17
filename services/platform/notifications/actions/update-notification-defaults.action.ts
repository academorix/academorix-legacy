import { defineAction } from "../../../lib/kit/declaration";

export const updateNotificationDefaults = defineAction({
  key: "notification_defaults.update",
  doc: "`PATCH /notifications/admin/settings` — the academy's defaults (notifications.settings.edit).",
  endpoint: { method: "PATCH", path: "/notifications/admin/settings" },
  permission: { key: "notifications.settings.edit", scope: null },
  idempotency: { op: "updateDefaults" },
  audit: { action: "settings.updated" },
  prepare: { file: "../preferences", export: "prepareUpdateNotificationDefaults" },
  finish: { file: "../preferences", export: "finishUpdateNotificationDefaults" },
  input: "Idem & PreferencePatchWire & { fallback?: FallbackChannel[]; }",
  output: "AdminSettingsWire",
  typeImports: [
    { from: "../wire", names: ["PreferencePatchWire", "AdminSettingsWire"] },
    { from: "../core", names: ["FallbackChannel"] },
  ],
  handler: { file: "../preferences", export: "updateNotificationDefaultsHandler" },
  meta: {
    risk: "L2",
    app: null,
    resource: "notificationsAdmin",
    invalidates: ["notificationsAdmin"],
    live: false,
    sensitive: false,
  },
});
