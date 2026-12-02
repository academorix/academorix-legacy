import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { ai } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { getOrm } from "../../../database/orm";

/*
 * The data half of the usage ledger's carve (ACA-2797). Each service has its own database, so a
 * SQL migration can't copy ai's rows here; the copy runs at run time, once per academy, on the
 * academy's first call with `carve.ai_video_usage.enabled` on:
 *
 *   1. `video_usage_copies` has a row for the academy → nothing to do.
 *   2. Read the academy's video jobs and this pool's sent alerts from ai AS the academy
 *      (`ai.exportVideoUsage`: ai reads them under its own RLS, so no other academy's row can come
 *      back, and stamps `carved_at` on what it handed over).
 *   3. Under a per-academy advisory lock, insert them with their ids kept, ON CONFLICT DO NOTHING,
 *      note the academy in `video_usage_tenants` and record the copy. A second caller waiting on
 *      the lock finds the copy row and writes nothing.
 *
 * ai's rows are never deleted here: they stay until ai's follow-up migration drops the table in
 * the release after this one, so turning the flag off again serves the old rows (jobs reserved
 * while it was on would then be missing there: see 2_video_usage.down.sql).
 */

type TenantAuth = AuthData & { tenantID: string };

/** True once the academy's rows were copied (or it had none to copy). */
async function usageCopied(em: EntityManager): Promise<boolean> {
  const rows = await em.execute<{ one: number }[]>(
    `SELECT 1 AS one FROM video_usage_copies LIMIT 1`,
  );
  return rows.length > 0;
}

/** Note the academy in the global index the cron, retention and erasure jobs walk (ids only). */
export async function noteTenant(em: EntityManager): Promise<void> {
  await em.execute(
    `INSERT INTO video_usage_tenants (tenant_id, first_seen_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, now())
     ON CONFLICT DO NOTHING`,
  );
}

/** Copy the academy's video jobs and sent alerts from ai, once. */
export async function ensureUsageCopied(a: TenantAuth): Promise<void> {
  const orm = await getOrm();
  if (await withTenant(orm, a, usageCopied)) return;
  const { jobs, alerts } = await ai.exportVideoUsage({ authData: a });
  await withTenant(orm, a, async (em) => {
    await em.execute(
      `SELECT pg_advisory_xact_lock(hashtext('video_usage_copy:' || current_setting('app.tenant_id', true)))`,
    );
    if (await usageCopied(em)) return;
    await noteTenant(em);
    for (const j of jobs)
      await em.execute(
        `INSERT INTO video_usage
           (id, tenant_id, user_id, ref_id, minutes, videos, plan_videos, top_up_videos, status,
            release_reason, created_at, settled_at, released_at)
         VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::uuid,
                 ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [
          j.id,
          j.userUuid,
          j.refId,
          j.minutes,
          j.videos,
          j.planVideos,
          j.topUpVideos,
          j.status,
          j.releaseReason,
          j.createdAt,
          j.settledAt,
          j.releasedAt,
        ],
      );
    for (const t of alerts)
      await em.execute(
        `INSERT INTO video_usage_alerts (id, tenant_id, month, threshold, sent_at)
         VALUES (?::uuid, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
        [t.id, t.month, t.threshold, t.sentAt],
      );
    await em.execute(
      `INSERT INTO video_usage_copies (tenant_id, usage_rows, alerts)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?)
       ON CONFLICT DO NOTHING`,
      [jobs.length, alerts.length],
    );
  });
}
