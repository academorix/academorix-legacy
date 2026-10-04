import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

import { appMeta } from "encore.dev";
import { api, APIError, type Header } from "encore.dev/api";
import log from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { CacheKeyExists } from "encore.dev/storage/cache";

import { idempotent } from "../lib/idempotency";
import { hitIp, type RateLimitRule } from "../lib/rate-limit";
import {
  resetAllowed,
  resetConfirmed,
  seedAllowed,
  type SeedEnvironment,
} from "../lib/seed/policy";
import { demoSeedLock, demoSeedRuns, idempotencyStore, opsSeedCounters } from "./cache";
import type { DemoRunMode, DemoRunStatus, DemoSeedRunRecord } from "./demo-run-types";
import { runDemoWorld } from "./demo-run";
import { demoSeedRequested } from "./events";
import { seedKey } from "./secrets";

/*
 * The demo-world trigger for every non-production cloud environment — dev, preview, staging
 * (owner decisions 2026-10-04: they all hold the full demo world, identical everywhere).
 *
 *   POST /ops/seed-demo               queue a run: load the demo world (idempotent — a second run
 *                                     creates no duplicates)
 *   POST /ops/reset-demo              queue a run: FULL wipe — every row of every app table in
 *                                     every service, real sign-ups included — then the demo world.
 *                                     Body `{ "confirm": "<this environment's name>" }` required.
 *   GET  /ops/seed-demo/runs/:runId   a run's status and result (coverage included)
 *
 * Public on purpose (a human runs tools/scripts/seed-env.sh; there is no session to use), so
 * guarded in this order — every refusal answers `not_found`, as if the path did not exist:
 *   1. the seed policy: never in production (in code, always) or an unknown environment;
 *   2. a per-IP rate limit (counted before the key is looked at, so guessing is slow);
 *   3. `X-Seed-Key`, compared in constant time with this environment's `SeedKey` secret; a
 *      missing secret matches nothing. Production stays refused even with a matching key.
 * Writes carry an `Idempotency-Key` (a repeat replays the first answer). One run at a time: a
 * request while one is in flight answers that run.
 *
 * The run itself takes minutes (every service's seed, then the coverage count), longer than a
 * request may stay open, so the endpoint only queues it; tenancy's worker below runs it and keeps
 * the status in the cache for three days. Nothing here logs or returns a key or a password.
 */

/** Every call (any outcome) counts; generous for a human, slow for a guesser. */
const OPS_RULE: RateLimitRule = { bucket: "ops-seed-ip", max: 20, windowMs: 15 * 60_000 };

const LOCK = { lock: "demo-world" };

/** Constant-time comparison of a presented key with the configured one (both hashed first). */
export function seedKeyMatches(
  presented: string | undefined,
  expected: string | undefined,
): boolean {
  if (!presented || !expected) return false;
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Whether a call may reach the trigger: the environment allows it (never production) and the
 * presented key matches. Pure, so the production refusal is proven with a valid key in tests.
 */
export function opsAdmitted(
  env: SeedEnvironment,
  mode: DemoRunMode,
  presented: string | undefined,
  expected: string | undefined,
): boolean {
  const allowed = mode === "reset" ? resetAllowed(env) : seedAllowed(env, "demo");
  return allowed && seedKeyMatches(presented, expected);
}

async function admit(mode: DemoRunMode, presented: string | undefined): Promise<void> {
  const env = appMeta().environment;
  if (!seedAllowed(env, "demo")) throw APIError.notFound("not found");
  await hitIp(opsSeedCounters, OPS_RULE);
  if (!opsAdmitted(env, mode, presented, seedKey())) throw APIError.notFound("not found");
}

export interface DemoRunQueued {
  runId: string;
  mode: DemoRunMode;
  status: DemoRunStatus;
  /** GET this path (same X-Seed-Key) for the status. */
  statusPath: string;
}

const statusPath = (runId: string) => `/ops/seed-demo/runs/${runId}`;

async function enqueue(mode: DemoRunMode): Promise<DemoRunQueued> {
  const inFlight = await demoSeedLock.get(LOCK);
  if (inFlight) {
    const run = await demoSeedRuns.get({ runId: inFlight.runId });
    return {
      runId: inFlight.runId,
      mode: run?.mode ?? mode,
      status: run?.status ?? "queued",
      statusPath: statusPath(inFlight.runId),
    };
  }
  const runId = randomUUID();
  const now = new Date().toISOString();
  try {
    await demoSeedLock.setIfNotExists(LOCK, { runId, since: now });
  } catch (e) {
    if (e instanceof CacheKeyExists) return enqueue(mode); // lost a race: answer the winner
    throw e;
  }
  const record: DemoSeedRunRecord = {
    runId,
    mode,
    status: "queued",
    requestedAt: now,
    startedAt: null,
    finishedAt: null,
    result: null,
    error: null,
  };
  await demoSeedRuns.set({ runId }, record);
  await demoSeedRequested.publish({ version: 1, runId, mode, requestedAt: now });
  log.info("demo-world run queued", { runId, mode });
  return { runId, mode, status: "queued", statusPath: statusPath(runId) };
}

interface OpsSeedRequest {
  seedKey?: Header<"X-Seed-Key">;
  idempotencyKey?: Header<"Idempotency-Key">;
}

interface OpsResetRequest extends OpsSeedRequest {
  /** Must equal this environment's name (e.g. "staging"): the reset wipes EVERY app table. */
  confirm?: string;
}

export const seedDemo = api(
  // Public on purpose (see the header): policy, rate limit and X-Seed-Key guard it.
  { expose: true, auth: false, method: "POST", path: "/ops/seed-demo", sensitive: true },
  async (req: OpsSeedRequest): Promise<DemoRunQueued> => {
    await admit("seed", req.seedKey);
    return idempotent(
      idempotencyStore,
      { tenant: null, op: "ops-seed-demo", key: req.idempotencyKey },
      () => enqueue("seed"),
    );
  },
);

export const resetDemo = api(
  // Public on purpose (see the header): policy, rate limit and X-Seed-Key guard it.
  { expose: true, auth: false, method: "POST", path: "/ops/reset-demo", sensitive: true },
  async (req: OpsResetRequest): Promise<DemoRunQueued> => {
    await admit("reset", req.seedKey);
    if (!resetConfirmed(appMeta().environment, req.confirm))
      throw APIError.invalidArgument(
        "a reset wipes every app table: confirm with this environment's name",
      );
    return idempotent(
      idempotencyStore,
      { tenant: null, op: "ops-reset-demo", key: req.idempotencyKey },
      () => enqueue("reset"),
    );
  },
);

interface RunStatusRequest {
  runId: string;
  seedKey?: Header<"X-Seed-Key">;
}

export const seedDemoRun = api(
  // Public on purpose (see the header): policy, rate limit and X-Seed-Key guard it.
  { expose: true, auth: false, method: "GET", path: "/ops/seed-demo/runs/:runId", sensitive: true },
  async (req: RunStatusRequest): Promise<DemoSeedRunRecord> => {
    await admit("seed", req.seedKey);
    const run = /^[0-9a-f-]{36}$/.test(req.runId)
      ? await demoSeedRuns.get({ runId: req.runId })
      : undefined;
    if (!run) throw APIError.notFound("not found");
    return run;
  },
);

// --- the worker -----------------------------------------------------------------------------------

export const _demoSeedWorker = new Subscription(demoSeedRequested, "demo-seed-worker", {
  handler: async (msg) => {
    const current = await demoSeedRuns.get({ runId: msg.runId });
    // At-least-once delivery: a run that already started or finished is not run again.
    if (current && current.status !== "queued") return;
    const base: DemoSeedRunRecord = current ?? {
      runId: msg.runId,
      mode: msg.mode,
      status: "queued",
      requestedAt: msg.requestedAt,
      startedAt: null,
      finishedAt: null,
      result: null,
      error: null,
    };
    const startedAt = new Date().toISOString();
    await demoSeedRuns.set({ runId: msg.runId }, { ...base, status: "running", startedAt });
    try {
      const result = await runDemoWorld(msg.mode, { password: null, useDemoPasswordSecret: true });
      await demoSeedRuns.set(
        { runId: msg.runId },
        {
          ...base,
          status: "succeeded",
          startedAt,
          finishedAt: new Date().toISOString(),
          result,
        },
      );
      log.info("demo-world run finished", {
        runId: msg.runId,
        tables: result.coverage.tables,
        withRows: result.coverage.withRows,
      });
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      log.error("demo-world run failed", { runId: msg.runId, error });
      await demoSeedRuns.set(
        { runId: msg.runId },
        { ...base, status: "failed", startedAt, finishedAt: new Date().toISOString(), error },
      );
    } finally {
      const lock = await demoSeedLock.get(LOCK);
      if (lock?.runId === msg.runId) await demoSeedLock.delete(LOCK);
    }
  },
  // The run takes minutes; a failure is recorded, never retried blindly (reset to recover). A
  // redelivery after the deadline finds the run `running` and returns at once.
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});
