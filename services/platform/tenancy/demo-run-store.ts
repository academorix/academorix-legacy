import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { DemoRunMode, DemoRunResult, DemoSeedRunRecord } from "./demo-run-types";
import { getOrm } from "./orm";

/*
 * A demo-world run's status, result and single-flight lock, in `demo_seed_runs` (migration 23).
 * The database, not the cache: Encore Cloud's cache is in-memory per instance, so when staging's
 * instance was replaced mid-seed (2026-10-18) the run vanished (status 404) and the real error
 * was lost. A run whose instance died stays `running`; after STALE_MINUTES any read marks it
 * failed ("interrupted"), which also frees the lock.
 *
 * The table is global by design: operator tooling with no tenant data (run ids, counts and a
 * short error text only), so no RLS — like `accounts` / `tenants` (tenancy/AGENTS.md). Two
 * invariants are enforced by the database, never by the instance:
 *   - one active run: the partial unique index `demo_seed_runs_one_active` admits exactly one
 *     `queued` / `running` row across every instance (queueRun's INSERT loses the race);
 *   - one worker per run: `claimRun` flips queued → running in a single UPDATE … WHERE
 *     status = 'queued', so an at-least-once redelivery finds the row already claimed.
 */

/** The full wipe leaves this table alone, so a reset keeps its own record (purge-all.ts). */
export const DEMO_RUN_TABLE = "demo_seed_runs";

/** Longer than any healthy run (ackDeadline is 10m); older active runs died with their instance. */
export const STALE_MINUTES = 30;

export const INTERRUPTED =
  "interrupted: the backend instance restarted mid-run (check memory / health in Encore Cloud); " +
  "steps are idempotent, so run `seed` again to finish";

interface Row {
  run_id: string;
  mode: DemoRunMode;
  status: DemoSeedRunRecord["status"];
  requested_at: string;
  started_at: string | null;
  finished_at: string | null;
  result: DemoRunResult | null;
  error: string | null;
}

const COLS = `run_id::text, mode, status,
  to_json(requested_at)#>>'{}' AS requested_at, to_json(started_at)#>>'{}' AS started_at,
  to_json(finished_at)#>>'{}' AS finished_at, result, error`;

// Postgres renders timestamptz as `…+00:00`; the wire keeps the ISO `…Z` the cache used to store.
const iso = (t: string | null) => (t === null ? null : new Date(t).toISOString());

const toRecord = (r: Row): DemoSeedRunRecord => ({
  runId: r.run_id,
  mode: r.mode,
  status: r.status,
  requestedAt: new Date(r.requested_at).toISOString(),
  startedAt: iso(r.started_at),
  finishedAt: iso(r.finished_at),
  result: r.result,
  error: r.error,
});

async function expireStale(em: EntityManager): Promise<void> {
  await em.execute(
    `UPDATE ${DEMO_RUN_TABLE} SET status = 'failed', error = ?, finished_at = now()
     WHERE status IN ('queued', 'running')
       AND coalesce(started_at, requested_at) < now() - make_interval(mins => ?)`,
    [INTERRUPTED, STALE_MINUTES],
  );
}

const run = async <T>(fn: (em: EntityManager) => Promise<T>) =>
  withGlobal(await getOrm(), async (em) => {
    await expireStale(em);
    return fn(em);
  });

export function getRun(runId: string): Promise<DemoSeedRunRecord | undefined> {
  return run(async (em) => {
    const [r] = await em.execute<Row[]>(
      `SELECT ${COLS} FROM ${DEMO_RUN_TABLE} WHERE run_id = ?::uuid`,
      [runId],
    );
    return r ? toRecord(r) : undefined;
  });
}

/**
 * Queue `rec` unless a run is already in flight; returns the run that holds the lock (`rec`
 * itself when it was queued). The partial unique index decides a race between two instances.
 */
export function queueRun(
  rec: DemoSeedRunRecord,
): Promise<{ run: DemoSeedRunRecord; queued: boolean }> {
  return run(async (em) => {
    const inserted = await em.execute<{ run_id: string }[]>(
      `INSERT INTO ${DEMO_RUN_TABLE} (run_id, mode, status, requested_at)
       VALUES (?::uuid, ?, 'queued', ?::timestamptz) ON CONFLICT DO NOTHING RETURNING run_id`,
      [rec.runId, rec.mode, rec.requestedAt],
    );
    if (inserted.length > 0) return { run: rec, queued: true };
    const [active] = await em.execute<Row[]>(
      `SELECT ${COLS} FROM ${DEMO_RUN_TABLE} WHERE status IN ('queued', 'running')`,
    );
    // The holder finished between the insert and this read: the caller retries.
    if (!active) throw new Error("demo-world lock changed hands; retry");
    return { run: toRecord(active), queued: false };
  });
}

/**
 * The worker's claim: flip `runId` queued → running atomically; undefined when the run is
 * already claimed or finished (an at-least-once redelivery then does nothing).
 */
export function claimRun(runId: string): Promise<DemoSeedRunRecord | undefined> {
  return run(async (em) => {
    const rows = await em.execute<Row[]>(
      `UPDATE ${DEMO_RUN_TABLE} SET status = 'running', started_at = now()
       WHERE run_id = ?::uuid AND status = 'queued'
       RETURNING ${COLS}`,
      [runId],
    );
    return rows[0] ? toRecord(rows[0]) : undefined;
  });
}

/**
 * Write a run's terminal state. Terminal → terminal never happens (the claim admits one
 * worker), but a run stale-marked `failed` while its worker was merely slow may be flipped to
 * `succeeded` here — it did finish, so that is the truth.
 */
export function finishRun(rec: DemoSeedRunRecord): Promise<void> {
  return run(async (em) => {
    await em.execute(
      `UPDATE ${DEMO_RUN_TABLE} SET status = ?, finished_at = ?::timestamptz,
         result = ?::jsonb, error = ?
       WHERE run_id = ?::uuid`,
      [
        rec.status,
        rec.finishedAt,
        rec.result === null ? null : JSON.stringify(rec.result),
        rec.error,
        rec.runId,
      ],
    );
  });
}
