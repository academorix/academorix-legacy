import { defineQuery } from "../../../lib/kit/declaration";

export const adminNotificationSettings = defineQuery({
  key: "notification_settings.get",
  doc: "`GET /notifications/admin/settings`",
  endpoint: { method: "GET", path: "/notifications/admin/settings" },
  permission: { key: "console.access", scope: null },
  prepare: {
    file: "../preferences",
    export: "prepareAdminNotificationSettings",
    caller: true,
    async: true,
  },
  input: null,
  output: "AdminSettingsWire",
  typeImports: [{ from: "../wire", names: ["AdminSettingsWire"] }],
  handler: { file: "../preferences", export: "adminNotificationSettingsHandler" },
  meta: { risk: "L0", app: null, resource: "notificationsAdmin", sensitive: false },
});
