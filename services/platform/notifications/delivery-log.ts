import { fromPublicId } from "@academorix/db";
import { parseIsoDateTime } from "@academorix/domain";

import type { ActionContext } from "../../lib/kit/action";
import { namesOf } from "./context";
import { DeliveryRow, NotificationRow, type DeliveryE, type NotificationE } from "./entities";
import type { DeliveryLogRowWire } from "./wire";

/*
 * The delivery log: the row shape shared by `adminDeliveryLog` and the hand-written `retryDelivery`,
 * and the handler of `adminDeliveryLog`. The generated api.ts calls it.
 */

export const logRow = (
  d: DeliveryE,
  n: NotificationE | undefined,
  recipientName = "",
): DeliveryLogRowWire => ({
  id: d.id,
  notificationId: d.notificationId,
  recipientUserId: d.recipientUserId,
  channel: d.channel,
  mode: d.mode,
  status: d.status,
  attempts: d.attempts.map((x) => ({ ...x })),
  providerRef: d.providerRef ?? null,
  nextRetryAt: d.nextRetryAt?.toISOString() ?? null,
  lastError: d.lastError ?? null,
  createdAt: d.createdAt.toISOString(),
  title: n?.title ?? "",
  category: n?.category ?? "",
  kind: n?.kind ?? "",
  canRetry: d.status === "failed",
  recipientName,
});

type DeliveryLogRequest = {
  status?: string;
  channel?: string;
  category?: string;
  q?: string;
  cursor?: string;
  limit?: number;
};

/**
 * Body of `adminDeliveryLog` — `GET /notifications/admin/deliveries`: the delivery log with totals
 * by status. The recipients' names are read after the transaction (`finishAdminDeliveryLog`).
 */
export async function adminDeliveryLogHandler({ a, em }: ActionContext, req: DeliveryLogRequest) {
  const limit = Math.max(1, Math.min(100, req.limit ?? 50));
  const q = req.q?.trim().toLowerCase() || null;
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const where: Record<string, unknown> = {};
  if (req.status) where.status = req.status;
  if (req.channel) where.channel = req.channel;
  if (req.cursor) where.createdAt = { $lt: new Date(parseIsoDateTime(req.cursor, "cursor")) };
  // A text search scans a bounded window (the latest 500) and filters it here.
  let rows = await em.find(DeliveryRow, where, {
    orderBy: { createdAt: "desc" },
    limit: q || req.category ? 500 : limit + 1,
  });
  const notes = new Map(
    (rows.length
      ? await em.find(NotificationRow, {
          id: { $in: rows.map((r) => r.notificationId) as never[] },
        })
      : []
    ).map((n) => [n.id as string, n]),
  );
  if (req.category)
    rows = rows.filter((r) => notes.get(r.notificationId)?.category === req.category);
  const t = await em.execute<{ status: string; n: string }[]>(
    `SELECT status, COUNT(*)::text AS n FROM deliveries WHERE tenant_id = ?::uuid GROUP BY status`,
    [tenantUuid],
  );
  const totals: Record<string, number> = {
    queued: 0,
    sent: 0,
    delivered: 0,
    failed: 0,
    bounced: 0,
    skipped: 0,
  };
  for (const x of t) totals[x.status] = Number(x.n);
  return { rows, notes, totals };
}

/** After the transaction of `adminDeliveryLog`: the recipients' names, the text filter and the page. */
export async function finishAdminDeliveryLog(
  out: Awaited<ReturnType<typeof adminDeliveryLogHandler>>,
  req: DeliveryLogRequest,
): Promise<{
  items: DeliveryLogRowWire[];
  nextCursor: string | null;
  totals: Record<string, number>;
}> {
  const limit = Math.max(1, Math.min(100, req.limit ?? 50));
  const q = req.q?.trim().toLowerCase() || null;
  const names = await namesOf(out.rows.map((r) => r.recipientUserId as string));
  let rows = out.rows;
  if (q)
    rows = rows.filter(
      (r) =>
        (names.get(r.recipientUserId as string) ?? "").toLowerCase().includes(q) ||
        (out.notes.get(r.notificationId)?.title ?? "").toLowerCase().includes(q),
    );
  const page = rows.slice(0, limit);
  return {
    items: page.map((d) =>
      logRow(d, out.notes.get(d.notificationId), names.get(d.recipientUserId as string) ?? ""),
    ),
    nextCursor: rows.length > limit ? page.at(-1)!.createdAt.toISOString() : null,
    totals: out.totals,
  };
}
