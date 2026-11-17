import { defineQuery } from "../../../lib/kit/declaration";

export const adminDeliveryLog = defineQuery({
  key: "delivery.list",
  doc: "`GET /notifications/admin/deliveries` — the delivery log with totals by status.",
  endpoint: { method: "GET", path: "/notifications/admin/deliveries" },
  permission: { key: "notifications.deliveries.retry", scope: null },
  finish: { file: "../delivery-log", export: "finishAdminDeliveryLog", request: true },
  input: `{
    status?: Query<"status">;
    channel?: Query<"channel">;
    category?: Query<"category">;
    /** Recipient name or title contains (case-insensitive). */
    q?: Query<"q">;
    cursor?: Query<"cursor">;
    limit?: Query<number, "limit">;
  }`,
  output:
    "{ items: DeliveryLogRowWire[]; nextCursor: string | null; totals: Record<string, number>; }",
  typeImports: [{ from: "../wire", names: ["DeliveryLogRowWire"] }],
  handler: { file: "../delivery-log", export: "adminDeliveryLogHandler" },
  meta: { risk: "L2", app: null, resource: "notificationsAdmin", sensitive: false },
});
