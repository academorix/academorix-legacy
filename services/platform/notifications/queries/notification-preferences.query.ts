import { defineQuery } from "../../../lib/kit/declaration";

export const notificationPreferences = defineQuery({
  key: "notification_preference.get",
  doc: "`GET /notifications/preferences`",
  endpoint: { method: "GET", path: "/notifications/preferences" },
  permission: "member",
  prepare: {
    file: "../preferences",
    export: "prepareNotificationPreferences",
    caller: true,
    async: true,
  },
  finish: { file: "../preferences", export: "finishNotificationPreferences" },
  input: null,
  output: "PreferencesViewWire",
  typeImports: [{ from: "../wire", names: ["PreferencesViewWire"] }],
  handler: { file: "../preferences", export: "notificationPreferencesHandler" },
  meta: { risk: "L0", app: null, resource: "notifications", sensitive: false },
});
