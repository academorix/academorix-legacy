import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import type { StructKeyspace } from "encore.dev/storage/cache";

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
 * Retention (the safest reading of AGENTS.md: the input may hold personal data, e.g. an import's
 * CSV): deleted the moment the job finishes done; kept after a failure so "Try again" can carry on,
 * for at most `JOB_INPUT_KEEP_HOURS` after its last write (the cache's old expiry) — older rows
 * read as gone at once and the service's hourly `<service>-job-inputs-sweep` deletes them. Tenant
 * erasure deletes the table with the rest of the academy's rows. Never logged: errors name the
 * table, never a value.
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
  const actor = typeof r.actor === "string" ? (JSON.parse(r.actor) as AuthData) : r.actor;
  return {
    op: r.op,
    body: r.body,
    ...(actor ? { actor } : {}),
    ...(r.attempt === null || r.attempt === undefined ? {} : { attempt: Number(r.attempt) }),
  };
}

/** The service's durable job-input store (its `job_inputs` table), with the old cache as a read fallback. */
export function durableJobInputs(o: {
  getOrm: () => Promise<MikroORM>;
  legacy?: StructKeyspace<JobInputKey, JobInputRecord>;
}): JobInputStore {
  const inTenant = async <T>(
    tenant: string,
    fn: (em: EntityManager, tenantUuid: string) => Promise<T>,
  ): Promise<T> =>
    withTenant(await o.getOrm(), { tenantID: tenant }, (em) =>
      fn(em, fromPublicId("tenant", tenant)),
    );

  return {
    async get(key) {
      const rows = await inTenant(key.tenant, (em, t) =>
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
        return await o.legacy.get(key);
      } catch {
        return undefined; // the fallback is best effort; the database is the source of truth
      }
    },

    async set(key, value) {
      await inTenant(key.tenant, (em, t) =>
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

    async delete(...keys) {
      for (const key of keys)
        await inTenant(key.tenant, (em, t) =>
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
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ n: number | string }[]>(`SELECT purge_expired_job_inputs(?::int) AS n`, [
      JOB_INPUT_KEEP_HOURS,
    ]),
  );
  return Number(rows[0]?.n ?? 0);
}
