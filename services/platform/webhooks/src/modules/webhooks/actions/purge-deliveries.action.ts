// Academorix file contract:
// Purpose: Deletes delivery-log rows older than 30 days in batches through the migration bypass clause, and exposes it as the internal cron endpoint.
// Boundary: what purge-deliveries.action declares and nothing the rest of the webhooks module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { getOrm } from "../../../database/orm";

/*
 * Delivery-log retention (BL 20.29): rows older than 30 days are deleted. The one cross-academy
 * statement in this service; it runs through the migration bypass clause, one batch per
 * transaction. Payloads hold ids and non-personal facts only, so nothing else is kept or audited.
 */

export const RETENTION_DAYS = 30;
const BATCH = 1000;

/** Delete deliveries created before `now − 30 days`; the number deleted. */
export async function purgeDeliveries(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString();
  const orm = await getOrm();
  let total = 0;
  for (;;) {
    const rows = await withGlobal(orm, async (em) => {
      await em.execute("select set_config('app.bypass_rls', 'on', true)");
      return em.execute<{ id: string }[]>(
        `DELETE FROM webhook_deliveries WHERE id IN (
           SELECT id FROM webhook_deliveries WHERE created_at < ? LIMIT ?
         ) RETURNING id`,
        [before, BATCH],
      );
    });
    total += rows.length;
    if (rows.length < BATCH) return total;
  }
}

/** Internal: the cron's endpoint. */
export const purgeDeliveriesDaily = api(
  { expose: false, method: "POST", path: "/internal/webhooks/purge-deliveries" },
  async (): Promise<{ deleted: number }> => ({ deleted: await purgeDeliveries() }),
);
