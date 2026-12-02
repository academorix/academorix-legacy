import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import type { StructKeyspace } from "encore.dev/storage/cache";

import { slimAuthData } from "@academorix/backend-kit/auth-data";

import type { AuthData } from "./auth-data";
import type { JobInputKey, JobInputRecord, JobInputStore } from "./queued-jobs";

/*
 * Durable input for queued background jobs (ACA-2467). A queued job's input used to live only in
 * the service's cache (`<service>/job-input/:tenant/:job`): an evicted key failed the job with "It
 * waited too long to start", and the member's import or export was lost. The input now lives in
 * the producing service's own database, one `job_inputs` table per service (same shape in each,
 * created by that service's migration), and the cache is never written again.
 *
 *   job_inputs (tenant_id uuid, job_id text, op text, body text, actor jsonb, attempt int,
 *               updated_at timestamptz, PRIMARY KEY (tenant_id, job_id))
 *   RLS ENABLE + FORCE, tenant policy on `app.tenant_id` (+ the usual migration bypass policy);
 *   `purge_expired_job_inputs(hours)` deletes rows past their day under that bypass for one
 *   statement and answers the count.
 *
 * Every read and write runs inside `withTenant` (the tenant is the job's: the caller's AuthData on
 * the request and the worker, the server-side resume message on a resume) AND names the tenant in
 * its `WHERE`, so RLS and the filter both apply. `job_id` also holds the sibling checkpoint record
 * (`<job>.checkpoint`, see queued-jobs.ts).
 *
 * Retention (CTO conditions on ACA-2467, revised: the input may hold athletes' and guardians'
 * personal data, e.g. an import's CSV): deleted the moment the job finishes done. After a failure
 * it is kept, rewritten at the failure, so "Try again" can carry on — until the first of a retry
 * that finishes done, the member's "Discard" (notifications' discard endpoint → the resume
 * message with `discard`), or `JOB_INPUT_KEEP_HOURS` after its last write: it then reads as gone
 * and the service's hourly `<service>-job-inputs-sweep` deletes it (also an orphan: a worker that
 * died, a finish that wasn't recorded). Tenant erasure deletes the table with the rest of the
 * academy's rows. Never logged or audited: a failed statement throws `JobInputStoreError`, which
 * names the table, the step and the SQLSTATE, never a value.
 *
 * `legacy` is the service's old cache keyspace, read only as a fallback, so a job queued by the
 * previous release (its input still only in the cache) can still run once after the deploy. It
 * is never written; `delete` clears it too. Remove it once no release older than ACA-2467 runs.
 */

/** How long a stored input is kept after its last write (the cache's former expiry). */
export const JOB_INPUT_KEEP_HOURS = 24;

interface Row {
  op: string;
  body: string;
  actor: AuthData | string | null;
  attempt: number | null;
}

function toRecord(r: Row): JobInputRecord {
  const stored = typeof r.actor === "string" ? (JSON.parse(r.actor) as AuthData) : r.actor;
  // Ids only (ACA-2952): an actor stored by the release before the slim (kept up to
  // JOB_INPUT_KEEP_HOURS) may still carry the name or the session row id; it never runs with them.
  const actor = stored ? slimAuthData(stored) : stored;
  return {
    op: r.op,
    body: r.body,
    ...(actor ? { actor } : {}),
    ...(r.attempt === null || r.attempt === undefined ? {} : { attempt: Number(r.attempt) }),
  };
}

/**
 * A `job_inputs` read or write that failed. Its message names the table, the step and the
 * database's error code only: the driver's own error carries the statement with its parameters
 * (an import's CSV rows, the starter's AuthData), and whatever catches this one logs its message
 * (`guard` → `logInternal`, the runner's warnings). The driver's error is dropped, not kept as
 * `cause`, so no logger can reach it.
 */
export class JobInputStoreError extends Error {
  constructor(
    readonly step: "read" | "write" | "delete" | "purge",
    readonly dbCode: string | null,
  ) {
    super(`job_inputs ${step} failed${dbCode ? ` (${dbCode})` : ""}`);
    this.name = "JobInputStoreError";
  }
}

/** The SQLSTATE of a driver error (`23505`…), never its message. */
function dbCodeOf(e: unknown): string | null {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : null;
}

/** Run a statement; on failure throw a value-free `JobInputStoreError` instead of the driver's. */
async function valueFree<T>(step: JobInputStoreError["step"], fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw new JobInputStoreError(step, dbCodeOf(e));
  }
}

/** The service's durable job-input store (its `job_inputs` table), with the old cache as a read fallback. */
export function durableJobInputs(o: {
  getOrm: () => Promise<MikroORM>;
  legacy?: StructKeyspace<JobInputKey, JobInputRecord>;
}): JobInputStore & Required<Pick<JobInputStore, "lease">> {
  const inTenant = async <T>(
    step: JobInputStoreError["step"],
    tenant: string,
    fn: (em: EntityManager, tenantUuid: string) => Promise<T>,
  ): Promise<T> =>
    valueFree(step, async () =>
      withTenant(await o.getOrm(), { tenantID: tenant }, (em) =>
        fn(em, fromPublicId("tenant", tenant)),
      ),
    );

  return {
    async get(key) {
      const rows = await inTenant("read", key.tenant, (em, t) =>
        em.execute<Row[]>(
          `SELECT op, body, actor, attempt FROM job_inputs
            WHERE tenant_id = ?::uuid AND job_id = ?
              AND updated_at > now() - make_interval(hours => ?::int)`,
          [t, key.job, JOB_INPUT_KEEP_HOURS],
        ),
      );
      if (rows[0]) return toRecord(rows[0]);
      if (!o.legacy) return undefined;
      try {
        const old = await o.legacy.get(key);
        return old?.actor ? { ...old, actor: slimAuthData(old.actor) } : old;
      } catch {
        return undefined; // the fallback is best effort; the database is the source of truth
      }
    },

    async set(key, value) {
      await inTenant("write", key.tenant, (em, t) =>
        em.execute(
          `INSERT INTO job_inputs (tenant_id, job_id, op, body, actor, attempt, updated_at)
           VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?, now())
           ON CONFLICT (tenant_id, job_id) DO UPDATE
             SET op = EXCLUDED.op, body = EXCLUDED.body, actor = EXCLUDED.actor,
                 attempt = EXCLUDED.attempt, updated_at = now()`,
          [
            t,
            key.job,
            value.op,
            value.body,
            value.actor === undefined ? null : JSON.stringify(value.actor),
            value.attempt ?? null,
          ],
          "run",
        ),
      );
    },

    async lease(key, value) {
      return inTenant("write", key.tenant, async (em, t) => {
        // The row's attempt moves forward only: one conditional statement, so of two runners of
        // the same attempt exactly one sees its update land.
        const moved = await em.execute<{ affectedRows?: number }>(
          `UPDATE job_inputs SET attempt = ?, updated_at = now()
            WHERE tenant_id = ?::uuid AND job_id = ? AND COALESCE(attempt, 0) < ?
              AND updated_at > now() - make_interval(hours => ?::int)`,
          [value.attempt, t, key.job, value.attempt, JOB_INPUT_KEEP_HOURS],
          "run",
        );
        if ((moved.affectedRows ?? 0) > 0) return true;
        // No live row to move: an input read from the old cache. The first runner to write it here
        // takes it; a row already there (this attempt or a newer one holds it) answers false.
        const made = await em.execute<{ affectedRows?: number }>(
          `INSERT INTO job_inputs (tenant_id, job_id, op, body, actor, attempt, updated_at)
           VALUES (?::uuid, ?, ?, ?, ?::jsonb, ?, now())
           ON CONFLICT (tenant_id, job_id) DO NOTHING`,
          [
            t,
            key.job,
            value.op,
            value.body,
            value.actor === undefined ? null : JSON.stringify(value.actor),
            value.attempt,
          ],
          "run",
        );
        return (made.affectedRows ?? 0) > 0;
      });
    },

    async delete(...keys) {
      for (const key of keys)
        await inTenant("delete", key.tenant, (em, t) =>
          em.execute(
            `DELETE FROM job_inputs WHERE tenant_id = ?::uuid AND job_id = ?`,
            [t, key.job],
            "run",
          ),
        );
      if (o.legacy && keys.length) await o.legacy.delete(...keys).catch(() => undefined);
    },
  };
}

/**
 * Delete every stored input past `JOB_INPUT_KEEP_HOURS` in this service's database (all
 * academies; the SQL function reads under the bypass policy for that one statement). Answers the
 * count only. The body of the service's `<service>-job-inputs-sweep` cron endpoint.
 */
export async function purgeExpiredJobInputs(orm: MikroORM): Promise<number> {
  const rows = await valueFree("purge", () =>
    withGlobal(orm, (em) =>
      em.execute<{ n: number | string }[]>(`SELECT purge_expired_job_inputs(?::int) AS n`, [
        JOB_INPUT_KEEP_HOURS,
      ]),
    ),
  );
  return Number(rows[0]?.n ?? 0);
}
