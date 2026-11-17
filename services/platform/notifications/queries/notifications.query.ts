import { defineQuery } from "../../../lib/kit/declaration";

export const notifications = defineQuery({
  key: "notification.list",
  doc: "`GET /notifications` — the caller's inbox (All / Unread / Read / Archived), newest first.",
  endpoint: { method: "GET", path: "/notifications", tags: ["safety-read"] },
  permission: "member",
  input:
    '{ folder?: Query<"folder">; category?: Query<"category">; athleteId?: Query<"athleteId">; cursor?: Query<"cursor">; limit?: Query<number, "limit">; }',
  output:
    "{ items: NotificationWire[]; nextCursor: string | null; counts: NotificationCountsWire; }",
  typeImports: [{ from: "../wire", names: ["NotificationWire", "NotificationCountsWire"] }],
  handler: { file: "../inbox", export: "notificationsHandler" },
  meta: { risk: "L0", app: null, resource: "notifications", sensitive: false },
});
