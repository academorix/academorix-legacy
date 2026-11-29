import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { error, info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { idempotent } from "../../../../../lib/idempotency";
import { hitIp, type RateLimitRule } from "../../../../../lib/rate-limit";
import {
  resetAllowed,
  resetConfirmed,
  reviewSeedAllowed,
  seedAllowed,
  type SeedEnvironment,
} from "../../../../../lib/seed/policy";
import { idempotencyStore, opsSeedCounters } from "../../infra/cache";
import {
  beginStep,
  claimRun,
  completeStep,
  finishRun,
  getRun,
  latestRun,
  queueRun,
  recoverStaleStep,
  releaseStep,
  STEP_RETRIES,
  touchRun,
  type RunCheckpoint,
} from "./demo-run-store";
import type {
  DemoRunMode,
  DemoRunResult,
  DemoRunState,
  DemoRunStatus,
  DemoRunStep,
  DemoSeedRunRecord,
} from "./demo-run-types";
import { demoRunResult, demoStepNames, runDemoStep } from "./demo-run";
import { runTesters, type TestersResult } from "./demo-testers";
import { demoSeedRequested, type DemoSeedRequestedV1 } from "../../infra/topics";
import {
  findReviewTenant,
  reviewRunResult,
  reviewStepNames,
  runReviewStep,
  TRANSIENT,
} from "../../modules/tenancy/actions/review-run";
import { seedKey } from "../../modules/tenancy/services/secrets";
import { coded } from "../../../../../lib/errors";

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
 * Public on purpose (a human runs packages/academorix/cli/src/scripts/deploy/seed-env.sh; there is no session to use), so
 * guarded in this order — every refusal answers `not_found`, as if the path did not exist:
 *   1. the seed policy: never in production (in code, always) or an unknown environment;
 *   2. a per-IP rate limit (counted before the key is looked at, so guessing is slow);
 *   3. `X-Seed-Key`, compared in constant time with this environment's `SeedKey` secret; a
 *      missing secret matches nothing. Production stays refused even with a matching key.
 * Writes carry an `Idempotency-Key` (a repeat replays the first answer). One run at a time: a
 * request while one is in flight answers that run.
 *
 * PRODUCTION allows exactly one thing here: `POST /ops/seed-demo` with `{ "mode": "review" }` —
 * create or refresh the App Store review academy (slug `review`, tenancy/review-run.ts), same
 * key, same rate limit — and reading that run's status. `seed`, `reset` and anything else stay
 * not_found there, with or without a key.
 *
 * The run itself takes half an hour (every service's seed, then the coverage count), longer than
 * a request may stay open, so the endpoint only queues it; tenancy's worker below runs it as a
 * CHAIN OF SHORT STEPS — one Pub/Sub message per step, each publishing the next — and keeps the
 * status and per-step progress in the database (`demo_seed_runs`, tenancy/demo-run-store.ts) —
 * never the cache, which an instance restart wipes. Nothing here logs or returns a key or a
 * password.
 */

/** Every call (any outcome) counts; generous for a human, slow for a guesser. */
const OPS_RULE: RateLimitRule = { bucket: "ops-seed-ip", max: 20, windowMs: 15 * 60_000 };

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

/** What a call asks for: a run of `mode`, or a run's status. */
export type OpsAction = DemoRunMode | "status" | "testers";

/**
 * Whether `action` may run in `env` at all: the demo world's seed / reset never in production;
 * the review academy (and reading a run's status) wherever `reviewSeedAllowed` — production too.
 */
export function opsAllowed(env: SeedEnvironment, action: OpsAction): boolean {
  if (action === "reset") return resetAllowed(env);
  if (action === "review" || action === "status") return reviewSeedAllowed(env);
  // seed, top-up and testers: wherever the demo world may live (never production, never plain
  // staging).
  return seedAllowed(env, "demo");
}

/**
 * Whether a call may reach the trigger: the environment allows the action (production: the
 * review academy only) and the presented key matches. Pure, so the production refusal is proven
 * with a valid key in tests.
 */
export function opsAdmitted(
  env: SeedEnvironment,
  action: OpsAction,
  presented: string | undefined,
  expected: string | undefined,
): boolean {
  return opsAllowed(env, action) && seedKeyMatches(presented, expected);
}

async function admit(action: OpsAction, presented: string | undefined): Promise<void> {
  const env = appMeta().environment;
  if (!opsAllowed(env, action)) throw coded.notFound("tenancy_not_found", "not found");
  await hitIp(opsSeedCounters, OPS_RULE);
  if (!opsAdmitted(env, action, presented, seedKey()))
    throw coded.notFound("tenancy_not_found", "not found");
}

/** The run a seed request asks for: the demo world (default) or the review academy. */
export function seedModeOf(mode: string | undefined): DemoRunMode | null {
  if (mode === undefined || mode === "seed") return "seed";
  if (mode === "review") return "review";
  if (mode === "top-up") return "top-up";
  return null;
}

export interface DemoRunQueued {
  runId: string;
  mode: DemoRunMode;
  status: DemoRunStatus;
  /** GET this path (same X-Seed-Key) for the status. */
  statusPath: string;
}

const statusPath = (runId: string) => `/ops/seed-demo/runs/${runId}`;

/**
 * Queue a run, or answer the one in flight. The single-flight lock is the database's partial
 * unique index (`demo_seed_runs_one_active`), so two instances racing answer the same run.
 */
export async function enqueue(mode: DemoRunMode, attempt = 0): Promise<DemoRunQueued> {
  const runId = randomUUID();
  const now = new Date().toISOString();
  const record: DemoSeedRunRecord = {
    runId,
    mode,
    status: "queued",
    requestedAt: now,
    startedAt: null,
    finishedAt: null,
    result: null,
    error: null,
    currentStep: null,
    stepsDone: 0,
    stepsTotal: null,
    heartbeatAt: null,
    steps: [],
  };
  const from = mode === "review" ? await reviewCheckpoint() : undefined;
  let q: { run: DemoSeedRunRecord; queued: boolean };
  try {
    q = await queueRun(record, from);
  } catch (e) {
    // The holder finished between the insert attempt and the read (demo-run-store.ts): retry.
    if (attempt < 2 && e instanceof Error && e.message.includes("lock changed hands"))
      return enqueue(mode, attempt + 1);
    throw e;
  }
  if (!q.queued)
    return {
      runId: q.run.runId,
      mode: q.run.mode,
      status: q.run.status,
      statusPath: statusPath(q.run.runId),
    };
  const step = from?.stepsDone.length ?? 0;
  await demoSeedRequested.publish({ version: 1, runId, mode, requestedAt: now, step });
  info("demo-world run queued", { runId, mode, resumedAt: step });
  return { runId, mode, status: "queued", statusPath: statusPath(runId) };
}

/**
 * Where a new review run starts: after the steps the last review run finished, when that run
 * failed or was interrupted part-way and its academy is still the live one (every step is
 * idempotent, so the failed step simply runs again); otherwise from the start (a refresh).
 */
export async function reviewCheckpoint(): Promise<RunCheckpoint | undefined> {
  const last = await latestRun("review");
  if (!last || last.run.status !== "failed") return undefined;
  const { stepsDone, state } = last.checkpoint;
  return resumable(stepsDone, state?.tenants[0]?.tenantId, (await findReviewTenant())?.id)
    ? last.checkpoint
    : undefined;
}

/**
 * Pure: whether an interrupted review run's steps are a prefix of today's steps (an older
 * deploy's single `review` step is not) and — past the tenancy step — its academy is still the
 * live review academy.
 */
export function resumable(
  stepsDone: readonly string[],
  builtTenantId: string | undefined,
  liveTenantId: string | undefined,
): boolean {
  const names = reviewStepNames();
  if (stepsDone.length === 0 || stepsDone.length >= names.length) return false;
  if (!stepsDone.every((n, i) => names[i] === n)) return false;
  return (
    !stepsDone.includes("review.tenancy") || (!!builtTenantId && builtTenantId === liveTenantId)
  );
}

interface OpsSeedRequest {
  seedKey?: Header<"X-Seed-Key">;
  idempotencyKey?: Header<"Idempotency-Key">;
}

interface OpsSeedDemoRequest extends OpsSeedRequest {
  /**
   * `seed` (default): the demo world — never in production. `review`: create or refresh the App
   * Store review academy only — the one mode production accepts. `top-up`: fill only the services
   * added after the world was loaded, for the academies that exist (never a wipe, never production).
   */
  mode?: string;
  /**
   * With mode `testers` (ACA-2016, demo-testers.ts): role -> email of real people to invite to the
   * demo academy (admin, front_desk, coach). Never logged, stored or returned.
   */
  testers?: Record<string, string>;
  /** With mode `testers`: revoke the pending invites for these addresses instead of sending. */
  remove?: boolean;
}

/** The answer: a queued run, or, for `testers`, the counts (no run, no address). */
export interface OpsSeedAnswer extends Omit<DemoRunQueued, "mode"> {
  mode: DemoRunMode | "testers";
  testers?: TestersResult;
}

interface OpsResetRequest extends OpsSeedRequest {
  /** Must equal this environment's name (e.g. "staging"): the reset wipes EVERY app table. */
  confirm?: string;
}

export const seedDemo = api(
  // Public on purpose (see the header): policy, rate limit and X-Seed-Key guard it.
  { expose: true, auth: false, method: "POST", path: "/ops/seed-demo", sensitive: true },
  async (req: OpsSeedDemoRequest): Promise<OpsSeedAnswer> => {
    if (req.mode === "testers") {
      await admit("testers", req.seedKey);
      return idempotent(
        idempotencyStore,
        { tenant: null, actor: "-", op: "ops-seed-testers", key: req.idempotencyKey },
        async (): Promise<OpsSeedAnswer> => ({
          runId: "testers",
          mode: "testers",
          status: "succeeded",
          statusPath: "",
          testers: await runTesters(req.testers, req.remove === true),
        }),
      );
    }
    const mode = seedModeOf(req.mode);
    // An unknown mode is checked as `seed`: production answers not_found before saying more.
    await admit(mode ?? "seed", req.seedKey);
    if (!mode)
      throw coded.invalidArgument(
        "tenancy_mode_is_seed_or_review",
        'mode is "seed", "top-up" or "review"',
      );
    return idempotent(
      idempotencyStore,
      {
        tenant: null,
        actor: "-", // public, guarded by X-Seed-Key: nobody is signed in
        op:
          mode === "review"
            ? "ops-seed-review"
            : mode === "top-up"
              ? "ops-seed-top-up"
              : "ops-seed-demo",
        key: req.idempotencyKey,
      },
      () => enqueue(mode),
    );
  },
);

export const resetDemo = api(
  // Public on purpose (see the header): policy, rate limit and X-Seed-Key guard it.
  { expose: true, auth: false, method: "POST", path: "/ops/reset-demo", sensitive: true },
  async (req: OpsResetRequest): Promise<DemoRunQueued> => {
    await admit("reset", req.seedKey);
    if (!resetConfirmed(appMeta().environment, req.confirm))
      throw coded.invalidArgument(
        "tenancy_reset_wipes_every_app_table_confirm",
        "a reset wipes every app table: confirm with this environment's name",
      );
    return idempotent(
      idempotencyStore,
      {
        tenant: null,
        actor: "-", // public, guarded by X-Seed-Key: nobody is signed in
        op: "ops-reset-demo",
        key: req.idempotencyKey,
      },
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
    await admit("status", req.seedKey);
    const run = /^[0-9a-f-]{36}$/.test(req.runId) ? await getRun(req.runId) : undefined;
    if (!run) throw coded.notFound("tenancy_not_found", "not found");
    return run;
  },
);

// --- the worker -----------------------------------------------------------------------------------

/** What the chain runs: the step names of a mode, and one step (the last returns the result). */
export interface DemoStepRunner {
  names(mode: DemoRunMode): string[];
  run(
    mode: DemoRunMode,
    name: string,
    state: DemoRunState | null,
    /** The run, so a long step can beat its heartbeat (optional: tests). */
    runId?: string,
  ): Promise<{ state: DemoRunState; result: DemoRunResult | null }>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

const source = { password: null, useDemoPasswordSecret: true };

const demoSteps: DemoStepRunner = {
  names: (mode) => (mode === "review" ? reviewStepNames() : demoStepNames(mode)),
  async run(mode, name, prior, runId) {
    if (mode === "review") {
      const state = await runReviewStep(name, prior, source);
      const last = name === reviewStepNames().at(-1);
      return { state, result: last ? reviewRunResult(state) : null };
    }
    const state = await runDemoStep(name, prior, source, {
      beat: runId ? async () => void (await touchRun(runId)) : undefined,
    });
    return { state, result: name === "coverage" ? demoRunResult(mode, state) : null };
  },
};

/** What the operator does next after a failed step (the run's stored error ends with it). */
export function failedRunHint(mode: DemoRunMode, step: string): string {
  if (mode === "review") return " — run `review` again: it resumes at this step";
  if (mode === "top-up")
    return ` — run the top-up again (\`seed-env.sh <env> --top-up\`): it adds only what is missing; fix the reason above first (step ${step})`;
  return " — run `seed` (no reset) to finish";
}

/**
 * One delivery: run step `msg.step` (0 when absent) of the run, then publish the next step — or,
 * after the last, record the result. Each step is one bounded unit (≈ 2 min at most), so a
 * Cloud Run push request never runs long enough to be timed out, throttled or scaled in.
 *   - The first step claims the run (queued → running); `beginStep` admits a step once, so a
 *     redelivered step — done, or still in flight — does nothing.
 *   - A step that throws fails the run with the step's name — except once per step when the
 *     error says the instance went away (connection refused / unavailable): the step is released
 *     and published again (`attempt: 1`), so a restarted instance runs it again (every step is
 *     idempotent and resumes what exists). Otherwise run the same mode again to finish.
 * Exported with injectable steps and publisher for the tests.
 */
// Defined in the store (its recovery shares it); re-exported for the worker's callers and tests.
export { STEP_RETRIES };

export async function runChainStep(
  msg: DemoSeedRequestedV1,
  steps: DemoStepRunner = demoSteps,
  publish: (m: DemoSeedRequestedV1) => Promise<unknown> = (m) => demoSeedRequested.publish(m),
): Promise<void> {
  const names = steps.names(msg.mode);
  const index = msg.step ?? 0;
  const name = names[index];
  if (name === undefined) return;
  // The first message claims the run — step 0, or the checkpoint a resumed run starts at; on
  // any later step the claim finds the run already running and does nothing.
  await claimRun(msg.runId, names.length);
  const begun = await beginStep(msg.runId, index, name);
  if (!begun) return;
  const fail = async (errorMsg: string) => {
    error("demo-world run failed", { runId: msg.runId, step: name, error: errorMsg });
    const run = await getRun(msg.runId);
    if (!run) return;
    await finishRun({
      ...run,
      status: "failed",
      finishedAt: new Date().toISOString(),
      // A half-built demo academy is resumed by the next plain run (tenancy/dev-seed.ts); a failed
      // top-up is only run again (it never builds an academy: `seed` is not the way to finish it).
      error: `step ${name}: ${errorMsg}` + failedRunHint(msg.mode, name),
    });
  };
  let out: { state: DemoRunState; result: DemoRunResult | null };
  try {
    out = await steps.run(msg.mode, name, begun.state, msg.runId);
  } catch (e) {
    const why = message(e);
    if (
      TRANSIENT.test(why) &&
      (msg.attempt ?? 0) < STEP_RETRIES &&
      (await releaseStep(msg.runId, index, name))
    ) {
      const attempt = (msg.attempt ?? 0) + 1;
      warn("demo-world step lost its instance; retrying", {
        runId: msg.runId,
        step: name,
        attempt,
      });
      try {
        await publish({ ...msg, step: index, attempt });
      } catch (pe) {
        await fail(`${why}; publishing the retry: ${message(pe)}`);
      }
      return;
    }
    await fail(why);
    return;
  }
  // The run went stale meanwhile (read as "interrupted"): the chain stops here.
  if (!(await completeStep(msg.runId, name, out.state))) return;
  const next = index + 1;
  if (next < names.length) {
    try {
      await publish({ ...msg, step: next, attempt: 0 });
    } catch (e) {
      await fail(`publishing the next step: ${message(e)}`);
    }
    return;
  }
  const run = await getRun(msg.runId);
  if (!run) return;
  const result = out.result ?? demoRunResult(msg.mode, out.state);
  await finishRun({ ...run, status: "succeeded", finishedAt: new Date().toISOString(), result });
  info("demo-world run finished", {
    runId: msg.runId,
    tables: result.coverage.tables,
    withRows: result.coverage.withRows,
  });
}

/**
 * Recover a lost step. The instance can vanish mid-step (memory, 2026-11-12 staging run) without
 * anything throwing, so nothing republishes and the heartbeat just goes quiet. Called by the
 * recovery cron: the running run whose heartbeat is older than STEP_STALE_MINUTES gets its
 * current step republished (`attempt + 1`), up to STEP_RETRIES times; after that the run reads
 * "interrupted" (demo-run-store.ts expireStale). The claim is one conditional UPDATE, so two
 * triggers cannot republish the same step. Returns the republished message, if any.
 */
export async function recoverLostStep(
  publish: (m: DemoSeedRequestedV1) => Promise<unknown> = (m) => demoSeedRequested.publish(m),
  staleMinutes?: number,
): Promise<DemoSeedRequestedV1 | undefined> {
  const lost = await recoverStaleStep(staleMinutes);
  if (!lost) return undefined;
  const msg: DemoSeedRequestedV1 = {
    version: 1,
    requestedAt: new Date().toISOString(),
    runId: lost.runId,
    mode: lost.mode,
    step: lost.step,
    attempt: lost.attempt,
  };
  warn("demo-world step lost; republishing", { ...msg });
  try {
    await publish(msg);
  } catch (e) {
    // The step is released and its heartbeat fresh: the next cron tick tries again (counted).
    error("demo-world step republish failed", { runId: lost.runId, error: message(e) });
  }
  return msg;
}

/** Private: the recovery cron's target (tenancy/jobs.ts). A no-op when no run is lost. */
export const recoverDemoSeed = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo/recover" },
  async (): Promise<{ republished: boolean; runId?: string; step?: number; attempt?: number }> => {
    const m = await recoverLostStep();
    return m
      ? { republished: true, runId: m.runId, step: m.step, attempt: m.attempt }
      : { republished: false };
  },
);

export const _demoSeedWorker = new Subscription(demoSeedRequested, "demo-seed-worker", {
  handler: (msg) => runChainStep(msg),
  // One step per delivery, each a couple of minutes at most. A failure is recorded, never
  // retried blindly; a redelivery finds its step begun or done and returns at once. If the
  // chain breaks (instance died), the heartbeat goes stale and the run reads "interrupted".
  ackDeadline: "10m",
  retryPolicy: { maxRetries: 0 },
});

/**
 * The latest App Store review academy run, for the ops console's Health page (support's
 * operatorHealth): status, progress, each step's short summary and the error. Ids, counts and
 * step names only — no credential, no personal data. Private.
 */
export const latestReviewRun = api(
  { expose: false, method: "GET", path: "/internal/tenancy/review/latest-run" },
  async (): Promise<{ run: ReviewRunSummary | null }> => {
    const last = await latestRun("review");
    if (!last) return { run: null };
    const r = last.run;
    return {
      run: {
        runId: r.runId,
        status: r.status,
        requestedAt: r.requestedAt,
        finishedAt: r.finishedAt,
        currentStep: r.currentStep,
        stepsDone: r.stepsDone,
        stepsTotal: r.stepsTotal,
        error: r.error,
        steps: r.steps,
      },
    };
  },
);

export interface ReviewRunSummary {
  runId: string;
  status: DemoRunStatus;
  requestedAt: string;
  finishedAt: string | null;
  currentStep: string | null;
  stepsDone: number;
  stepsTotal: number | null;
  error: string | null;
  steps: DemoRunStep[];
}
