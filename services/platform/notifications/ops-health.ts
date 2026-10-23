import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { getOrm } from "./orm";

/*
 * Internal, for the ops console's System health (feedback #62): COUNTS of failed deliveries
 * and failed background jobs over the last 24 hours across every academy, and the queue
 * backlog. No recipient, title, body or error text leaves — channel / kind and a count only.
 * The Support Service checks the Operator Flag before calling; not exposed.
 */

export interface OpsDeliveryHealth {
  /** Failed deliveries in the last 24 h, per channel. */
  failed24h: { channel: string; count: number }[];
  /** Queued deliveries due more than 15 minutes ago (the dispatcher is behind). */
  overdueQueued: number;
  /** Failed background jobs (imports, exports…) in the last 24 h, per kind. */
  failedJobs24h: { kind: string; count: number }[];
}

export const opsDeliveryHealth = api(
  { expose: false, method: "POST", path: "/internal/ops/notifications/health" },
  async (): Promise<OpsDeliveryHealth> =>
    guard(async () =>
      withGlobal(await getOrm(), async (em) => {
        // Cross-academy COUNTS for the operator only: the policies' bypass clause, one transaction.
        await em.execute("select set_config('app.bypass_rls', 'on', true)");
        const failed = await em.execute<{ channel: string; count: number }[]>(
          `SELECT channel, count(*)::int AS count FROM deliveries
            WHERE status = 'failed' AND updated_at > now() - interval '24 hours'
            GROUP BY channel ORDER BY count DESC`,
        );
        const overdue = await em.execute<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM deliveries
            WHERE status = 'queued' AND send_at < now() - interval '15 minutes'`,
        );
        const jobs = await em.execute<{ kind: string; count: number }[]>(
          `SELECT kind, count(*)::int AS count FROM background_jobs
            WHERE status = 'failed' AND updated_at > now() - interval '24 hours'
            GROUP BY kind ORDER BY count DESC`,
        );
        return { failed24h: failed, overdueQueued: overdue[0]?.n ?? 0, failedJobs24h: jobs };
      }),
    ),
);
