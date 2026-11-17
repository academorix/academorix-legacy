import { defineQuery } from "../../../lib/kit/declaration";

export const notificationCounts = defineQuery({
  key: "notification.counts",
  doc: "`GET /notifications/counts` — for the bell.",
  endpoint: { method: "GET", path: "/notifications/counts", tags: ["safety-read"] },
  permission: "member",
  input: null,
  output: "NotificationCountsWire",
  typeImports: [{ from: "../wire", names: ["NotificationCountsWire"] }],
  handler: { file: "../inbox", export: "notificationCountsHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
