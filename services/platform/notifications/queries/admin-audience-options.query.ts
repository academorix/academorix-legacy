import { defineQuery } from "../../../lib/kit/declaration";

export const adminAudienceOptions = defineQuery({
  key: "audience_options.get",
  doc: "`GET /notifications/admin/audience/options` — what the composer can target (announcements.send).",
  endpoint: { method: "GET", path: "/notifications/admin/audience/options" },
  permission: { key: "announcements.send", scope: null },
  db: false,
  input: null,
  output: "AudienceOptionsWire",
  typeImports: [{ from: "../wire", names: ["AudienceOptionsWire"] }],
  handler: { file: "../announcements", export: "adminAudienceOptionsHandler" },
  meta: { risk: "L3", app: null, resource: "notificationsAdmin", sensitive: false },
});
