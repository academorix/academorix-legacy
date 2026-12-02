import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { getOrm } from "../../../database/orm";

/*
 * The data half of the carve (ACA-2796). Each service has its own database, so a SQL migration
 * can't copy tenancy's rows here; the copy runs at run time, once per academy, on the academy's
 * first call with `carve.video_allowance.enabled` on:
 *
 *   1. `video_allowance_copies` has a row for the academy → nothing to do.
 *   2. Read the academy's packs and spends from tenancy AS the academy
 *      (`tenancy.exportVideoTopUps`: tenancy reads them under its own RLS, so no other academy's
 *      row can come back, and stamps `carved_at` on what it handed over).
 *   3. Under a per-academy advisory lock, insert them with their ids kept (a spend still points
 *      at the pack that paid it), ON CONFLICT DO NOTHING, and record the copy. A second caller
 *      waiting on the lock finds the copy row and writes nothing.
 *
 * Tenancy's rows are never deleted here: they stay until tenancy's follow-up migration drops them
 * in the release after this one, so turning the flag off again serves the old rows (packs bought
 * while it was on would then be missing there: see the down note in 1_video_allowance.down.sql).
 */

type TenantAuth = AuthData & { tenantID: string };

/** True once the academy's rows were copied (or it had none to copy). */
async function copied(em: EntityManager): Promise<boolean> {
  const rows = await em.execute<{ one: number }[]>(
    `SELECT 1 AS one FROM video_allowance_copies LIMIT 1`,
  );
  return rows.length > 0;
}

/** Copy the caller's academy's packs and spends from tenancy, once. */
export async function ensureCopied(a: TenantAuth): Promise<void> {
  const orm = await getOrm();
  if (await withTenant(orm, a, copied)) return;
  // The academy is named (ACA-2797): the usage ledger's cron refunds packs with no request behind it.
  const { topUps, spends } = await tenancy.exportVideoTopUps({ authData: a });
  await withTenant(orm, a, async (em) => {
    await em.execute(
      `SELECT pg_advisory_xact_lock(hashtext('video_allowance_copy:' || current_setting('app.tenant_id', true)))`,
    );
    if (await copied(em)) return;
    for (const t of topUps)
      await em.execute(
        `INSERT INTO video_top_ups
           (id, tenant_id, pack, videos, used, amount_minor, currency, source_ref, purchased_by,
            purchased_at, expires_at)
         VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid,
                 ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [
          t.id,
          t.pack,
          t.videos,
          t.used,
          t.amountMinor,
          t.currency,
          t.sourceRef,
          t.purchasedBy,
          t.purchasedAt,
          t.expiresAt,
        ],
      );
    for (const s of spends)
      await em.execute(
        `INSERT INTO video_top_up_spends
           (id, tenant_id, ref_id, top_up_id, videos, created_at, refunded_at)
         VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid,
                 ?, ?::uuid, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [s.id, s.refId, s.topUpId, s.videos, s.createdAt, s.refundedAt],
      );
    await em.execute(
      `INSERT INTO video_allowance_copies (tenant_id, top_ups, spends)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?)
       ON CONFLICT DO NOTHING`,
      [topUps.length, spends.length],
    );
  });
}
