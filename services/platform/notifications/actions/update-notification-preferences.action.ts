import { defineAction } from "../../../lib/kit/declaration";

export const updateNotificationPreferences = defineAction({
  key: "notification_preference.update",
  doc: "`PATCH /notifications/preferences` — locked mandatory cells refuse to turn off (invalid_argument).",
  endpoint: { method: "PATCH", path: "/notifications/preferences" },
  permission: "member",
  idempotency: { op: "updatePreferences" },
  audit: null,
  prepare: { file: "../preferences", export: "prepareUpdateNotificationPreferences", async: true },
  finish: { file: "../preferences", export: "finishNotificationPreferences" },
  input: "Idem & { patch: PreferencePatchWire; }",
  output: "PreferencesViewWire",
  typeImports: [{ from: "../wire", names: ["PreferencePatchWire", "PreferencesViewWire"] }],
  handler: { file: "../preferences", export: "updateNotificationPreferencesHandler" },
  meta: {
    risk: "L1",
    app: null,
    resource: "notifications",
    invalidates: ["notifications"],
    live: false,
    sensitive: false,
  },
});
