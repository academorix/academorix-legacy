import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError, info } from "encore.dev/log";

import { getOrm } from "../../../../../../academorix/calendar-sync/src/database/orm";

/*
 * The staff status sweep (ACA-1837): a word past its clearing instant is never shown (every read
 * ignores it), and this removes it, so nothing outlives the session, day or tournament it was for.
 * Every ten minutes. `workforce_status_expired_tenants` (migration 9) names the academies that hold
 * an expired word or an empty row (tenant ids only, bypass on for that one statement); each academy is then
 * cleaned under its own RLS context. A row left holding nothing (no word, no automatic choice) is
 * deleted too. Idempotent: a second run changes nothing. Counts only, never a person or a word.
 */

const TENANT = `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

export interface StatusSweepResult {
  academies: number;
  cleared: number;
  removed: number;
}

/** Cron target: clears every status word past its instant, in every academy. Not exposed. */
export const sweepStatuses = api(
  { expose: false, method: "POST", path: "/internal/workforce/status-sweep" },
  async (): Promise<StatusSweepResult> => runStatusSweep(new Date()),
);

/** The sweep as of `now` (exported for tests). */
export async function runStatusSweep(now: Date): Promise<StatusSweepResult> {
  const orm = await getOrm();
  const found = await withGlobal(orm, (em) =>
    em.execute<{ workforce_status_expired_tenants: string }[]>(
      `SELECT workforce_status_expired_tenants(?::timestamptz)`,
      [now.toISOString()],
    ),
  );
  let academies = 0;
  let cleared = 0;
  let removed = 0;
  for (const f of found) {
    const tenantID = toPublicId("tenant", f.workforce_status_expired_tenants);
    try {
      const done = await withTenant(orm, { tenantID }, async (em) => {
        const c = await em.execute<{ n: number }[]>(
          `WITH d AS (
             UPDATE workforce_staff_status
                SET word = NULL, set_at = NULL, clears_at = NULL,
                    updated_at = ?::timestamptz, version = version + 1
              WHERE ${TENANT} AND word IS NOT NULL AND clears_at <= ?::timestamptz
          RETURNING 1) SELECT count(*)::int AS n FROM d`,
          [now.toISOString(), now.toISOString()],
        );
        const r = await em.execute<{ n: number }[]>(
          `WITH d AS (
             DELETE FROM workforce_staff_status
              WHERE ${TENANT} AND word IS NULL AND auto_from_schedule = false
          RETURNING 1) SELECT count(*)::int AS n FROM d`,
        );
        return { cleared: c[0]?.n ?? 0, removed: r[0]?.n ?? 0 };
      });
      if (done.cleared > 0 || done.removed > 0) academies += 1;
      cleared += done.cleared;
      removed += done.removed;
    } catch (e) {
      logError("workforce status sweep failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  if (cleared > 0 || removed > 0) info("workforce status sweep", { academies, cleared, removed });
  return { academies, cleared, removed };
}

export const _statusSweep = new CronJob("workforce-status-sweep", {
  title: "Workforce: clear staff status words past their end",
  every: "10m",
  endpoint: sweepStatuses,
});
