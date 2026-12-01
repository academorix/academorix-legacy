import { beforeEach, describe, expect, it } from "vitest";

import type { DemoRunResult } from "../database/seeders/demo-run-types.seeder";
import {
  devRunOf,
  resetDevRunsForTests,
  startDevRun,
  type DevWorldRunner,
} from "../database/seeders/dev-seed-runs.seeder";

/*
 * The start-and-poll seed (dev-seed-runs.ts): the run goes on after the start answered, the poll
 * sees its steps and timings, one run at a time, a failure is reported with its step.
 */

const SOURCE = { password: null, useDemoPasswordSecret: false };

const result = (): DemoRunResult => ({
  mode: "seed",
  purge: null,
  tenants: [],
  users: 3,
  passwordAccounts: 0,
  steps: [{ name: "coverage", ok: true, detail: "1/1 tenant-owned tables have rows" }],
  coverage: { tables: 1, withRows: 1, rows: 2, empty: [], unreadable: [] },
});

/** A runner the test steps by hand: each `next()` finishes one step. */
function steppedRunner(names: string[]) {
  let release: () => void = () => {};
  let gate = new Promise<void>((r) => (release = r));
  let fail: Error | null = null;
  const runner: DevWorldRunner = async (_mode, _source, progress) => {
    for (const [i, name] of names.entries()) {
      await progress?.onStepStart?.(name, i, names.length);
      await gate;
      if (fail) throw fail;
      gate = new Promise<void>((r) => (release = r));
      await progress?.onStepDone?.(name, i, names.length, [{ name, ok: true, detail: "ok" }]);
    }
    return result();
  };
  return {
    runner,
    next: () => release(),
    breakWith: (e: Error) => {
      fail = e;
      release();
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

describe("start and poll", () => {
  beforeEach(resetDevRunsForTests);

  it("answers at once, shows each step and its seconds, and ends with the result", async () => {
    let t = 1_000_000;
    const s = steppedRunner(["tenancy.people", "coverage"]);
    const started = startDevRun("seed", SOURCE, s.runner, () => t);
    expect(started.status).toBe("running");
    expect(started.result).toBeNull();
    await settle();
    expect(devRunOf(started.runId, t)).toMatchObject({
      currentStep: "tenancy.people",
      stepsDone: 0,
      stepsTotal: 2,
    });

    t += 4_000;
    s.next();
    await settle();
    const mid = devRunOf(started.runId, t + 1_000)!;
    expect(mid).toMatchObject({ status: "running", stepsDone: 1, currentStep: "coverage" });
    expect(mid.stepSeconds).toEqual([{ name: "tenancy.people", seconds: 4 }]);
    expect(mid.durationSec).toBe(5);

    t += 6_000;
    s.next();
    await settle();
    const done = devRunOf(started.runId, t + 60_000)!;
    expect(done.status).toBe("succeeded");
    expect(done.result?.coverage.withRows).toBe(1);
    expect(done.stepSeconds.map((x) => x.name)).toEqual(["tenancy.people", "coverage"]);
    // The clock stops when the run does.
    expect(done.durationSec).toBe(10);
    expect(done.finishedAt).not.toBeNull();
  });

  it("answers the run in flight to a second start (one run at a time)", async () => {
    const s = steppedRunner(["settle"]);
    const first = startDevRun("seed", SOURCE, s.runner);
    const second = startDevRun("reset", SOURCE, s.runner);
    expect(second.runId).toBe(first.runId);
    expect(second.mode).toBe("seed");
    s.next();
    await settle();
    // Once it ended, the next start is a new run.
    expect(startDevRun("seed", SOURCE, steppedRunner(["settle"]).runner).runId).not.toBe(
      first.runId,
    );
  });

  it("reports a failed run with the step that failed and never the request's password", async () => {
    const s = steppedRunner(["tenancy.people", "area.money"]);
    const run = startDevRun(
      "seed",
      { password: "a-demo-password-1", useDemoPasswordSecret: false },
      s.runner,
    );
    await settle();
    s.next();
    await settle();
    s.breakWith(new Error("money: boom"));
    await settle();
    const failed = devRunOf(run.runId)!;
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("step area.money: money: boom");
    expect(JSON.stringify(failed)).not.toContain("a-demo-password-1");
  });

  it("does not know a run it never started", () => {
    expect(devRunOf("00000000-0000-0000-0000-000000000000")).toBeUndefined();
  });
});
