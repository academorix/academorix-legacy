import { defineAction } from "../../../lib/kit/declaration";

export const actOnNotification = defineAction({
  key: "notification.act",
  doc: `\`POST /notifications/:id/act\` — record an inline action (Going / Can't go / Pay / Acknowledge).
Pay only navigates (never charges); acknowledge marks read.`,
  endpoint: { method: "POST", path: "/notifications/:id/act" },
  permission: "member",
  idempotency: { op: "actOnNotification" },
  audit: null,
  input: "Idem & { id: string; action: string; }",
  output: "NotificationWire",
  typeImports: [{ from: "../wire", names: ["NotificationWire"] }],
  handler: { file: "../inbox", export: "actOnNotificationHandler" },
  meta: {
    risk: "L1",
    app: null,
    resource: "notifications",
    invalidates: ["notifications"],
    live: false,
    sensitive: false,
  },
});
