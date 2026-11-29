import { JOB_STALE_MS } from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { heartbeats } from "../../../infra/cache";
import { dispatchDue } from "../services/core";
import { getOrm } from "../../../database/orm";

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

// --- Technical ops: background jobs + dead letters (ACA-505) -------------------------------------

/**
 * Provider / worker error text with emails, long digit runs (phone numbers, card-like numbers)
 * and person ids replaced, capped at 120 characters — an operator sees the cause, never who.
 */
export function scrubOpsError(text: string | null | undefined): string | null {
  if (!text) return null;
  return text
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, "[redacted]")
    .replace(/\b(?:usr|per|ath|gdn|stf)_[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/\+?\d[\d\s().-]{5,}\d/g, "[redacted]")
    .slice(0, 120);
}

export interface OpsDeadLetter {
  id: string;
  tenantId: string;
  channel: string;
  /** The notification's kind / category (catalogued words — never its title or body). */
  kind: string;
  category: string;
  attempts: number;
  error: string | null;
  failedAt: string;
}

export interface OpsBackgroundJob {
  id: string;
  tenantId: string;
  kind: string;
  /** running · done · failed; a running job silent for 15 minutes reads as failed. */
  status: string;
  done: number;
  total: number | null;
  step: string | null;
  error: string | null;
  startedAt: string;
  updatedAt: string;
}

/**
 * Internal, for the ops console's Technical ops: the dead-letter queue (failed deliveries whose
 * retries are exhausted — `failed` with no next retry) and background jobs that are running or
 * finished in the last 24 hours, across every academy, newest first (50 each). Ids, academy,
 * channel / kind, counts and scrubbed error text only — no recipient, title, body or job label.
 */
export const opsJobsView = api(
  { expose: false, method: "POST", path: "/internal/ops/notifications/jobs" },
  async (): Promise<{ deadLetters: OpsDeadLetter[]; jobs: OpsBackgroundJob[] }> =>
    guard(async () =>
      withGlobal(await getOrm(), async (em) => {
        await em.execute("select set_config('app.bypass_rls', 'on', true)");
        const dead = await em.execute<
          {
            id: string;
            tenant_id: string;
            channel: string;
            kind: string | null;
            category: string | null;
            attempts: number;
            last_error: string | null;
            updated_at: Date;
          }[]
        >(
          `SELECT d.id, d.tenant_id, d.channel, n.kind, n.category,
                  jsonb_array_length(d.attempts)::int AS attempts, d.last_error, d.updated_at
             FROM deliveries d LEFT JOIN notifications n ON n.id = d.notification_id
            WHERE d.status = 'failed' AND d.next_retry_at IS NULL
            ORDER BY d.updated_at DESC LIMIT 50`,
        );
        const jobs = await em.execute<
          {
            id: string;
            tenant_id: string;
            kind: string;
            status: string;
            done: number;
            total: number | null;
            step: string | null;
            error: string | null;
            started_at: Date;
            updated_at: Date;
          }[]
        >(
          `SELECT id, tenant_id, kind, status, done, total, step, error, started_at, updated_at
             FROM background_jobs
            WHERE status = 'running' OR updated_at > now() - interval '24 hours'
            ORDER BY updated_at DESC LIMIT 50`,
        );
        const now = Date.now();
        return {
          deadLetters: dead.map((r) => ({
            id: toPublicId("delivery", r.id),
            tenantId: toPublicId("tenant", r.tenant_id),
            channel: r.channel,
            kind: r.kind ?? "",
            category: r.category ?? "",
            attempts: r.attempts,
            error: scrubOpsError(r.last_error),
            failedAt: new Date(r.updated_at).toISOString(),
          })),
          jobs: jobs.map((r) => {
            const stale =
              r.status === "running" && now - new Date(r.updated_at).getTime() > JOB_STALE_MS;
            return {
              id: toPublicId("backgroundJob", r.id),
              tenantId: toPublicId("tenant", r.tenant_id),
              kind: r.kind,
              status: stale ? "failed" : r.status,
              done: r.done,
              total: r.total ?? null,
              step: r.step ? scrubOpsError(r.step) : null,
              error: stale ? "stopped responding" : scrubOpsError(r.error),
              startedAt: new Date(r.started_at).toISOString(),
              updatedAt: new Date(r.updated_at).toISOString(),
            };
          }),
        };
      }),
    ),
);

/**
 * Internal: send one dead-lettered delivery again now (the ops console's retry; the Support
 * Service checks the operator and records the action). Only a `failed` delivery qualifies.
 * Returns the academy (for the operator trail) and the delivery's status after the attempt.
 */
export const opsRetryDeadLetter = api(
  { expose: false, method: "POST", path: "/internal/ops/notifications/dead-letters/:id/retry" },
  async (req: { id: string }): Promise<{ tenantId: string; status: string }> =>
    guard(async () => {
      if (!tryFromPublicId("delivery", req.id))
        throw coded.notFound("notifications_delivery_not_found", "delivery not found");
      const uuid = fromPublicId("delivery", req.id);
      const rows = await withGlobal(await getOrm(), async (em) => {
        await em.execute("select set_config('app.bypass_rls', 'on', true)");
        return em.execute<{ tenant_id: string; status: string; next_retry_at: unknown }[]>(
          `SELECT tenant_id, status, next_retry_at FROM deliveries WHERE id = ?::uuid`,
          [uuid],
        );
      });
      const row = rows[0];
      if (!row) throw coded.notFound("notifications_delivery_not_found", "delivery not found");
      if (row.status !== "failed" || row.next_retry_at != null)
        throw coded.failedPrecondition(
          "notifications_only_dead_lettered_delivery_can",
          "Only a dead-lettered delivery can be retried",
        );
      const tenantId = toPublicId("tenant", row.tenant_id);
      await dispatchDue(tenantId, { deliveryId: req.id });
      const after = await withGlobal(await getOrm(), async (em) => {
        await em.execute("select set_config('app.bypass_rls', 'on', true)");
        return em.execute<{ status: string }[]>(
          `SELECT status FROM deliveries WHERE id = ?::uuid`,
          [uuid],
        );
      });
      return { tenantId, status: after[0]?.status ?? row.status };
    }),
);

/**
 * Internal, for `config`'s public `GET /health/deep`: when the every-minute delivery cron last
 * finished, or null when it never has (fresh environment). A time only, no tenant or person.
 */
export const jobsHeartbeat = api(
  { expose: false, method: "POST", path: "/internal/notifications/heartbeat" },
  async (): Promise<{ lastRunAt: string | null }> => {
    const at = await heartbeats.get({ name: "deliveries" });
    return { lastRunAt: at === undefined ? null : new Date(at).toISOString() };
  },
);
