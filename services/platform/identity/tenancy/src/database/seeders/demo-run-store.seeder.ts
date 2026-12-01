import { withGlobal } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type {
  DemoRunMode,
  DemoRunResult,
  DemoRunState,
  DemoRunStep,
  DemoSeedRunRecord,
} from "./demo-run-types.seeder";
import { getOrm } from "../orm";

/*
 * A demo-world run's status, result, step progress and single-flight lock, in `demo_seed_runs`
 * (migrations 23, 24).
 * The database, not the cache: Encore Cloud's cache is in-memory per instance, so when staging's
 * instance was replaced mid-seed (2026-10-18) the run vanished (status 404) and the real error
 * was lost. The run is a chain of short steps (tenancy/demo-ops.ts), each beating
 * `heartbeat_at` when it starts and ends; a run whose chain broke (its instance died) stays
 * `running`, and once its heartbeat is older than HEARTBEAT_STALE_MINUTES any read marks it
 * failed ("interrupted"), which also frees the lock.
 *
 * The table is global by design: operator tooling with no tenant data (run ids, counts and a
 * short error text only), so no RLS — like `accounts` / `tenants` (tenancy/AGENTS.md). Two
 * invariants are enforced by the database, never by the instance:
 *   - one active run: the partial unique index `demo_seed_runs_one_active` admits exactly one
 *     `queued` / `running` row across every instance (queueRun's INSERT loses the race);
 *   - one worker per run: `claimRun` flips queued → running in a single UPDATE … WHERE
 *     status = 'queued', so an at-least-once redelivery finds the row already claimed;
 *   - one worker per step: `beginStep` admits step i only when exactly i steps are done and
 *     step i was not begun yet, so a redelivered step (done or in flight) is a no-op.
 */

/** The full wipe leaves this table alone, so a reset keeps its own record (purge-all.ts). */
export const DEMO_RUN_TABLE = "demo_seed_runs";

/**
 * Longer than any healthy step (each is bounded to a couple of minutes; the settle wait caps at
 * 2); an active run with no heartbeat for this long lost its chain with its instance.
 */
export const HEARTBEAT_STALE_MINUTES = 10;

/**
 * Retries of one step: after a transient error (instance gone, demo-ops.ts) and after the step's
 * message was lost with its instance (recoverStaleStep). Each retry resumes the half-done step in
 * place, so every attempt gets further; the review world's tenancy step is ~25 writes.
 */
export const STEP_RETRIES = 4;

/**
 * A running run with no heartbeat for this long lost its step's message (the instance died with
 * it, nothing threw, nothing was republished): the recovery cron republishes the step. Longer
 * than any healthy gap between beats (the settle wait caps at 2 minutes, a block at 2), and
 * shorter than HEARTBEAT_STALE_MINUTES, so a lost step is retried before the run reads dead.
 */
export const STEP_STALE_MINUTES = 6;

/** The ceiling for a run with retries left: if the recovery cron is down, it is still freed. */
export const HARD_STALE_MINUTES = 60;

/*
 * The recovery count of the step in flight lives in the run's `state` jsonb as
 * `recovery: { step, attempts }` (no column, no migration): it counts only while `step` is the
 * step in flight (= steps done), so a finished step resets it by moving on. Store-private: every
 * read hands the steps the state without it (beginStep, latestRun).
 */
const ATTEMPTS = `CASE WHEN (state #>> '{recovery,step}')::int = jsonb_array_length(steps_done)
  THEN coalesce((state #>> '{recovery,attempts}')::int, 0) ELSE 0 END`;
/** The state as the steps see it: without the recovery count, null when nothing else is in it. */
const STEP_STATE = `nullif(state - 'recovery', '{}'::jsonb)`;

export const INTERRUPTED =
  "interrupted: no step started or finished for 10 minutes, and the lost step was republished " +
  `${STEP_RETRIES} times without finishing (the step chain broke — check the ` +
  "demo-seed-worker traces in Encore Cloud); steps are idempotent, so run the same mode again to finish (`review` resumes at the step)";

interface Row {
  run_id: string;
  mode: DemoRunMode;
  status: DemoSeedRunRecord["status"];
  requested_at: string;
  started_at: string | null;
  finished_at: string | null;
  result: DemoRunResult | null;
  error: string | null;
  current_step: string | null;
  steps_done: number;
  steps_total: number | null;
  heartbeat_at: string | null;
  steps: DemoRunStep[] | null;
}

const COLS = `run_id::text, mode, status,
  to_json(requested_at)#>>'{}' AS requested_at, to_json(started_at)#>>'{}' AS started_at,
  to_json(finished_at)#>>'{}' AS finished_at, result, error, current_step,
  jsonb_array_length(steps_done) AS steps_done, steps_total,
  to_json(heartbeat_at)#>>'{}' AS heartbeat_at, state->'steps' AS steps`;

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
  currentStep: r.current_step,
  stepsDone: Number(r.steps_done),
  stepsTotal: r.steps_total,
  heartbeatAt: iso(r.heartbeat_at),
  steps: r.steps ?? [],
});

/**
 * Mark runs interrupted — only once nothing can recover them: a queued run (never claimed), a
 * running run whose step retries are used up or whose steps are all done, or any run past the
 * hard ceiling. A running run with retries left is the recovery cron's (recoverStaleStep).
 */
async function expireStale(em: EntityManager): Promise<void> {
  await em.execute(
    `UPDATE ${DEMO_RUN_TABLE} SET status = 'failed', error = ?, finished_at = now()
     WHERE status IN ('queued', 'running')
       AND coalesce(heartbeat_at, started_at, requested_at) < now() - make_interval(mins => ?)
       AND (status = 'queued' OR ${ATTEMPTS} >= ?
            OR (steps_total IS NOT NULL AND jsonb_array_length(steps_done) >= steps_total)
            OR coalesce(heartbeat_at, started_at, requested_at)
               < now() - make_interval(mins => ?))`,
    [INTERRUPTED, HEARTBEAT_STALE_MINUTES, STEP_RETRIES, HARD_STALE_MINUTES],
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

/** The checkpoint a new run starts from: the steps an interrupted run finished, and its state. */
export interface RunCheckpoint {
  stepsDone: string[];
  state: DemoRunState | null;
}

/**
 * The latest run of `mode` (any status) with its checkpoint — for resuming an interrupted
 * review run (tenancy/demo-ops.ts). Stale runs read as failed first.
 */
export function latestRun(
  mode: DemoRunMode,
): Promise<{ run: DemoSeedRunRecord; checkpoint: RunCheckpoint } | undefined> {
  return run(async (em) => {
    const [r] = await em.execute<(Row & { step_names: string[]; state: DemoRunState | null })[]>(
      `SELECT ${COLS}, steps_done AS step_names, ${STEP_STATE} AS state FROM ${DEMO_RUN_TABLE}
       WHERE mode = ? ORDER BY requested_at DESC LIMIT 1`,
      [mode],
    );
    return r
      ? { run: toRecord(r), checkpoint: { stepsDone: r.step_names, state: r.state } }
      : undefined;
  });
}

/**
 * Queue `rec` unless a run is already in flight; returns the run that holds the lock (`rec`
 * itself when it was queued). The partial unique index decides a race between two instances.
 * `from` starts the run at a checkpoint (its steps count as done, its state carries over).
 */
export function queueRun(
  rec: DemoSeedRunRecord,
  from?: RunCheckpoint,
): Promise<{ run: DemoSeedRunRecord; queued: boolean }> {
  return run(async (em) => {
    const inserted = await em.execute<{ run_id: string }[]>(
      `INSERT INTO ${DEMO_RUN_TABLE} (run_id, mode, status, requested_at, steps_done, state)
       VALUES (?::uuid, ?, 'queued', ?::timestamptz, ?::jsonb, ?::jsonb)
       ON CONFLICT DO NOTHING RETURNING run_id`,
      [
        rec.runId,
        rec.mode,
        rec.requestedAt,
        JSON.stringify(from?.stepsDone ?? []),
        from?.state ? JSON.stringify(from.state) : null,
      ],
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
 * The worker's claim: flip `runId` queued → running atomically, with its step count; undefined
 * when the run is already claimed or finished (an at-least-once redelivery then does nothing).
 */
export function claimRun(
  runId: string,
  stepsTotal: number | null = null,
): Promise<DemoSeedRunRecord | undefined> {
  return run(async (em) => {
    const rows = await em.execute<Row[]>(
      `UPDATE ${DEMO_RUN_TABLE} SET status = 'running', started_at = now(), heartbeat_at = now(),
         steps_total = ?
       WHERE run_id = ?::uuid AND status = 'queued'
       RETURNING ${COLS}`,
      [stepsTotal, runId],
    );
    return rows[0] ? toRecord(rows[0]) : undefined;
  });
}

/**
 * Begin step `index` (`name`) of a running run: admitted only when exactly `index` steps are
 * done and this step was not begun yet. Returns the state the earlier steps left (null before
 * the first); undefined = a redelivery of a step done or in flight, or a run no longer running.
 */
export function beginStep(
  runId: string,
  index: number,
  name: string,
): Promise<{ state: DemoRunState | null } | undefined> {
  return run(async (em) => {
    const rows = await em.execute<{ state: DemoRunState | null }[]>(
      `UPDATE ${DEMO_RUN_TABLE} SET current_step = ?, heartbeat_at = now()
       WHERE run_id = ?::uuid AND status = 'running'
         AND jsonb_array_length(steps_done) = ? AND current_step IS DISTINCT FROM ?
       RETURNING ${STEP_STATE} AS state`,
      [name, runId, index, name],
    );
    return rows[0] ? { state: rows[0].state } : undefined;
  });
}

/**
 * Release step `index` (`name`) that failed because its instance went away, so the one retry
 * delivery's `beginStep` admits it again; false when the run moved on or is no longer running.
 */
export function releaseStep(runId: string, index: number, name: string): Promise<boolean> {
  return run(async (em) => {
    const rows = await em.execute<{ run_id: string }[]>(
      `UPDATE ${DEMO_RUN_TABLE} SET current_step = NULL, heartbeat_at = now()
       WHERE run_id = ?::uuid AND status = 'running'
         AND jsonb_array_length(steps_done) = ? AND current_step = ?
       RETURNING run_id::text`,
      [runId, index, name],
    );
    return rows.length > 0;
  });
}

/** Beat the heartbeat of a running run (a long step does it per block); false when not running. */
export function touchRun(runId: string): Promise<boolean> {
  return run(async (em) => {
    const rows = await em.execute<{ run_id: string }[]>(
      `UPDATE ${DEMO_RUN_TABLE} SET heartbeat_at = now()
       WHERE run_id = ?::uuid AND status = 'running' RETURNING run_id::text`,
      [runId],
    );
    return rows.length > 0;
  });
}

/**
 * Recover a lost step: the running run whose heartbeat is older than `staleMinutes` and whose
 * retries are not used up is released (its in-flight step is begun again by the next delivery)
 * and returned as the message to republish — `{runId, mode, step: stepsDone, attempt}` with the
 * attempt counted. One conditional UPDATE, so two triggers (cron on two instances, a retry)
 * cannot both take the same step: the loser finds the heartbeat fresh and gets undefined.
 */
export function recoverStaleStep(
  staleMinutes: number = STEP_STALE_MINUTES,
): Promise<{ runId: string; mode: DemoRunMode; step: number; attempt: number } | undefined> {
  return run(async (em) => {
    // SET reads the row as it was, RETURNING as it is now (the counted attempt).
    const rows = await em.execute<
      { run_id: string; mode: DemoRunMode; step: number; attempt: number }[]
    >(
      `UPDATE ${DEMO_RUN_TABLE}
         SET current_step = NULL, heartbeat_at = now(),
           state = jsonb_set(coalesce(state, '{}'::jsonb), '{recovery}', jsonb_build_object(
             'step', jsonb_array_length(steps_done), 'attempts', ${ATTEMPTS} + 1))
       WHERE status = 'running' AND ${ATTEMPTS} < ?
         AND (steps_total IS NULL OR jsonb_array_length(steps_done) < steps_total)
         AND coalesce(heartbeat_at, started_at, requested_at) < now() - make_interval(mins => ?)
       RETURNING run_id::text, mode, jsonb_array_length(steps_done) AS step,
                 (state #>> '{recovery,attempts}')::int AS attempt`,
      [STEP_RETRIES, staleMinutes],
    );
    const r = rows[0];
    return r
      ? { runId: r.run_id, mode: r.mode, step: Number(r.step), attempt: Number(r.attempt) }
      : undefined;
  });
}

/**
 * Record step `name` done with the state it leaves; false when the run is no longer running
 * (stale-marked meanwhile) or the step is already recorded — the chain then stops. The second
 * guard matters after a recovery: a step republished while its first instance was only slow runs
 * twice, and only the first to finish moves the chain on.
 */
export function completeStep(runId: string, name: string, state: DemoRunState): Promise<boolean> {
  return run(async (em) => {
    const rows = await em.execute<{ run_id: string }[]>(
      `UPDATE ${DEMO_RUN_TABLE}
         SET steps_done = steps_done || to_jsonb(?::text), state = ?::jsonb, heartbeat_at = now()
       WHERE run_id = ?::uuid AND status = 'running' AND current_step = ?
         AND NOT steps_done @> jsonb_build_array(?::text)
       RETURNING run_id::text`,
      [name, JSON.stringify(state), runId, name, name],
    );
    return rows.length > 0;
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
         result = ?::jsonb, error = ?, heartbeat_at = now()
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
