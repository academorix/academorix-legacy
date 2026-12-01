import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";

import { guard } from "../../lib/errors";
import {
  HEALTH_KEEP_DAYS,
  historyDays,
  toSample,
  type HealthSampleWire,
} from "./health-history-model";
import { currentHealth, operatorFor } from "./operator-console";
import { withPrivileged } from "./store";

/*
 * Backlog I3: the ops dashboard's health history. Once an hour the same counts the System health
 * page shows are kept (counts and the platform state word only; nothing about an academy or a
 * person), and operators read the last days back. Samples older than HEALTH_KEEP_DAYS go.
 */

/** Internal: take this hour's sample (idempotent: one row per hour) and drop old ones. */
export const sampleHealth = api(
  { expose: false, method: "POST", path: "/internal/support/health-sample" },
  async (): Promise<{ sampledAt: string }> =>
    guard(async () => {
      const s = toSample(await currentHealth(), new Date());
      await withPrivileged(async (em) => {
        await em.execute(
          `INSERT INTO health_samples
             (sampled_at, platform_state, failed_deliveries, overdue_queued, failed_jobs, open_tickets)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (sampled_at) DO UPDATE SET
             platform_state = EXCLUDED.platform_state,
             failed_deliveries = EXCLUDED.failed_deliveries,
             overdue_queued = EXCLUDED.overdue_queued,
             failed_jobs = EXCLUDED.failed_jobs,
             open_tickets = EXCLUDED.open_tickets`,
          [
            s.sampledAt,
            s.platform,
            s.failedDeliveries,
            s.overdueQueued,
            s.failedJobs,
            s.openTickets,
          ],
        );
        await em.execute(
          `DELETE FROM health_samples WHERE sampled_at < now() - make_interval(days => ?)`,
          [HEALTH_KEEP_DAYS],
        );
      }).catch((e) => {
        warn("support: health sample not stored", {
          error: e instanceof Error ? e.message : "unknown",
        });
        throw e;
      });
      return { sampledAt: s.sampledAt };
    }),
);

export const _healthSample = new CronJob("support-health-sample", {
  title: "Keep an hourly sample of the platform health counts for the ops dashboard",
  every: "1h",
  endpoint: sampleHealth,
});

interface SampleRow {
  sampled_at: Date | string;
  platform_state: string | null;
  failed_deliveries: number | null;
  overdue_queued: number | null;
  failed_jobs: number | null;
  open_tickets: number | null;
}

/** `GET /support/operator/health/history` — the hourly samples of the last `days` (1–14, default 7). */
export const operatorHealthHistory = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/health/history",
  },
  async (req: { days?: number }): Promise<{ samples: HealthSampleWire[] }> =>
    guard(async () => {
      await operatorFor(false);
      const days = historyDays(req.days);
      const rows = await withPrivileged((em) =>
        em.execute<SampleRow[]>(
          `SELECT sampled_at, platform_state, failed_deliveries, overdue_queued, failed_jobs, open_tickets
             FROM health_samples
            WHERE sampled_at >= now() - make_interval(days => ?)
            ORDER BY sampled_at ASC`,
          [days],
        ),
      );
      return {
        samples: rows.map((r) => ({
          sampledAt: new Date(r.sampled_at).toISOString(),
          platform: r.platform_state,
          failedDeliveries: r.failed_deliveries,
          overdueQueued: r.overdue_queued,
          failedJobs: r.failed_jobs,
          openTickets: r.open_tickets,
        })),
      };
    }),
);
