import { randomUUID } from "node:crypto";

import { api } from "encore.dev/api";
import { error, info } from "encore.dev/log";

import { openDevSeedHere } from "../../../../service-kit/seed/open-dev-seed";
import { runDemoWorld, devSeedWorldRequest, type SeedWorldRequest } from "./demo-run.seeder";
import type { DemoPasswordSource } from "./dev-seed.seeder";
import type { DemoRunMode, DemoRunStep, DemoSeedRunRecord } from "./demo-run-types.seeder";
import { coded } from "#lib/errors";

/*
 * `POST /dev/seed-world/start` and `GET /dev/seed-world/runs/:runId` — the demo world for a
 * local / development backend, as START and POLL instead of one request that stays open for
 * 15-30 minutes. A request that long is cut by the proxies and gateways in front of the backend
 * (CI saw `curl: (52) empty reply` at about 600 s with the server still seeding normally), so
 * the start answers at once with a run id, the run goes on in this process, and the caller asks
 * for its status every few seconds. It is the SAME run as `POST /dev/seed-world`
 * (`runDemoWorld`: the same steps, the same idempotent seeds), with the same request body and
 * checks (`devSeedWorldRequest`); only the waiting differs.
 *
 * Open like the other `/dev/seed*` endpoints and not_found anywhere else (never in production).
 * The run's record lives in memory (the last few runs): a local / CI backend is one process, and
 * a restart ends the run with it, which a poll then reports as not_found. The staging worker has
 * its own durable chain (tenancy/demo-ops.ts) and is unchanged. The password of the request is
 * held in this process for the run only: never stored, logged or returned.
 *
 * One run at a time: a start while one is running answers that run. The status carries how long
 * the run has taken so far and how long each step took, so the callers can log the duration and
 * keep it as a small artifact (packages/academorix/cli/src/core/scripts/deploy/seed-world.sh, services/scripts/seed-dev.mjs).
 */

/** A run's record as the poll answers it: the ops record plus its timings. */
export interface DevSeedRunRecord extends DemoSeedRunRecord {
  /** Seconds since the run started (until it finished). */
  durationSec: number;
  /** Seconds each finished step took, in order. */
  stepSeconds: { name: string; seconds: number }[];
}

/** The last runs kept in memory. */
const KEEP = 8;

interface Held {
  record: DemoSeedRunRecord;
  startedMs: number;
  endedMs: number | null;
  stepStartMs: number;
  stepSeconds: { name: string; seconds: number }[];
}

const held = new Map<string, Held>();

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

const wireOf = (h: Held, nowMs: number): DevSeedRunRecord => ({
  ...h.record,
  steps: [...h.record.steps],
  durationSec: Math.round(((h.endedMs ?? nowMs) - h.startedMs) / 100) / 10,
  stepSeconds: [...h.stepSeconds],
});

/** The run in flight, if any. */
const running = () => [...held.values()].find((h) => h.record.status === "running");

export type DevWorldRunner = typeof runDemoWorld;

/**
 * Start a run in the background, or answer the one in flight. `run` and `nowMs` are injectable
 * for the tests; the returned record is the run as it is at this moment.
 */
export function startDevRun(
  mode: Exclude<DemoRunMode, "review">,
  source: DemoPasswordSource,
  run: DevWorldRunner = runDemoWorld,
  nowMs: () => number = Date.now,
): DevSeedRunRecord {
  const current = running();
  if (current) return wireOf(current, nowMs());
  const at = nowMs();
  const iso = new Date(at).toISOString();
  const h: Held = {
    record: {
      runId: randomUUID(),
      mode,
      status: "running",
      requestedAt: iso,
      startedAt: iso,
      finishedAt: null,
      result: null,
      error: null,
      currentStep: null,
      stepsDone: 0,
      stepsTotal: null,
      heartbeatAt: iso,
      steps: [],
    },
    startedMs: at,
    endedMs: null,
    stepStartMs: at,
    stepSeconds: [],
  };
  held.set(h.record.runId, h);
  for (const id of [...held.keys()].slice(0, Math.max(0, held.size - KEEP))) held.delete(id);
  const beat = () => {
    h.record.heartbeatAt = new Date(nowMs()).toISOString();
  };
  info("demo-world run started (start and poll)", { runId: h.record.runId, mode });
  void run(mode, source, {
    onStepStart(name, _i, total) {
      h.record.currentStep = name;
      h.record.stepsTotal = total;
      h.stepStartMs = nowMs();
      beat();
    },
    onStepDone(name, i, total, steps: DemoRunStep[]) {
      h.record.stepsDone = i + 1;
      h.record.stepsTotal = total;
      h.record.steps = steps;
      h.stepSeconds.push({ name, seconds: Math.round((nowMs() - h.stepStartMs) / 100) / 10 });
      beat();
    },
    onBeat: async () => beat(),
  })
    .then((result) => {
      h.record.status = "succeeded";
      h.record.result = result;
      h.record.steps = result.steps;
    })
    .catch((e: unknown) => {
      h.record.status = "failed";
      h.record.error = `step ${h.record.currentStep ?? "?"}: ${message(e)}`;
      error("demo-world run failed (start and poll)", {
        runId: h.record.runId,
        step: h.record.currentStep,
        error: message(e),
      });
    })
    .finally(() => {
      h.endedMs = nowMs();
      h.record.finishedAt = new Date(h.endedMs).toISOString();
      info("demo-world run finished (start and poll)", {
        runId: h.record.runId,
        status: h.record.status,
        seconds: Math.round((h.endedMs - h.startedMs) / 1000),
      });
    });
  return wireOf(h, at);
}

/** A run's record, or undefined when this process does not hold it. */
export function devRunOf(runId: string, nowMs: number = Date.now()): DevSeedRunRecord | undefined {
  const h = held.get(runId);
  return h ? wireOf(h, nowMs) : undefined;
}

/** Tests only: forget every run. */
export const resetDevRunsForTests = () => held.clear();

/** Tests only: how many runs this process holds (a refused start must add none). */
export const devRunsHeld = (): number => held.size;

/** `POST /dev/seed-world/start` — the body of `POST /dev/seed-world`; answers the run at once. */
export const startSeedWorld = api(
  // Public only because of the local-dev guard (openDevSeedHere), as `/dev/seed-world`: the seed
  // scripts call it; every deployed environment answers not_found (CTO ruling 28 Nov, ACA-2654).
  { expose: true, auth: false, method: "POST", path: "/dev/seed-world/start", sensitive: true },
  async (req: SeedWorldRequest): Promise<DevSeedRunRecord> => {
    if (!openDevSeedHere()) throw coded.notFound("tenancy_not_found", "not found");
    const { mode, source } = devSeedWorldRequest(req);
    return startDevRun(mode, source);
  },
);

/** `GET /dev/seed-world/runs/:runId` — the run's status, its steps and timings, its result once done. */
export const seedWorldRun = api(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/dev/seed-world/runs/:runId",
    sensitive: true,
  },
  async (req: { runId: string }): Promise<DevSeedRunRecord> => {
    if (!openDevSeedHere()) throw coded.notFound("tenancy_not_found", "not found");
    const run = devRunOf(req.runId);
    if (!run) throw coded.notFound("tenancy_not_found", "not found");
    return run;
  },
);
