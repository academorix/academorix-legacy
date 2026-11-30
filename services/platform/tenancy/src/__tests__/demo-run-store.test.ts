import { withGlobal } from "@academorix/db";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import {
  beginStep,
  claimRun,
  completeStep,
  DEMO_RUN_TABLE,
  finishRun,
  getRun,
  HEARTBEAT_STALE_MINUTES,
  INTERRUPTED,
  latestRun,
  queueRun,
  STEP_STALE_MINUTES,
} from "../database/seeders/demo-run-store.seeder";
import type {
  DemoRunMode,
  DemoRunResult,
  DemoRunState,
  DemoSeedRunRecord,
} from "../database/seeders/demo-run-types.seeder";
import {
  failedRunHint,
  recoverLostStep,
  runChainStep,
  STEP_RETRIES,
  type DemoStepRunner,
} from "../database/seeders/demo-ops.seeder";
import type { DemoSeedRequestedV1 } from "../infra/topics";
import { getOrm } from "../database/orm";

/*
 * The DB-backed run store (migration 23): the single-flight lock, the worker's atomic claim,
 * the terminal write and the stale-run expiry. `encore test` migrates each service's database,
 * so `demo_seed_runs` exists here. Written for ci-box (the wave directive: tests are written,
 * not run locally).
 */

const rec = (mode: DemoRunMode = "seed"): DemoSeedRunRecord => ({
  runId: randomUUID(),
  mode,
  status: "queued",
  requestedAt: new Date().toISOString(),
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
  currentStep: null,
  stepsDone: 0,
  stepsTotal: null,
  heartbeatAt: null,
  steps: [],
});

const ids: string[] = [];
const queue = async (mode: DemoRunMode = "seed") => {
  const r = rec(mode);
  ids.push(r.runId);
  return { r, q: await queueRun(r) };
};

afterEach(async () => {
  // Rows are global (no tenant): remove what the test queued so tests never see each other's.
  const orm = await getOrm();
  await withGlobal(orm, async (em) => {
    for (const id of ids.splice(0))
      await em.execute(`DELETE FROM ${DEMO_RUN_TABLE} WHERE run_id = ?::uuid`, [id]);
  });
});

describe("queueRun: one active run across every instance", () => {
  it("queues when idle and answers the holder when a run is in flight", async () => {
    const { r, q } = await queue("reset");
    expect(q.queued).toBe(true);
    expect(q.run.runId).toBe(r.runId);

    // A second request — a human re-running the script, or a second instance — gets the holder.
    const second = rec("seed");
    ids.push(second.runId);
    const q2 = await queueRun(second);
    expect(q2.queued).toBe(false);
    expect(q2.run.runId).toBe(r.runId);
    expect(q2.run.mode).toBe("reset");
    expect(q2.run.status).toBe("queued");
  });

  it("a terminal run frees the lock: the next request queues", async () => {
    const { r } = await queue();
    const claimed = await claimRun(r.runId);
    expect(claimed?.status).toBe("running");
    await finishRun({
      ...claimed!,
      status: "succeeded",
      finishedAt: new Date().toISOString(),
      result: null,
    });
    const { q } = await queue();
    expect(q.queued).toBe(true);
  });

  it("two races: exactly one insert wins (the partial unique index decides)", async () => {
    const a = rec();
    const b = rec();
    ids.push(a.runId, b.runId);
    const [qa, qb] = await Promise.all([queueRun(a), queueRun(b)]);
    // One queued, one answered the holder — order between the two is the database's.
    expect([qa.queued, qb.queued].sort()).toEqual([false, true]);
    const holder = qa.queued ? qa.run : qb.run;
    expect((qa.queued ? qb : qa).run.runId).toBe(holder.runId);
  });
});

describe("claimRun: the worker runs the world exactly once", () => {
  it("flips queued → running once; a redelivery (or a second instance) claims nothing", async () => {
    const { r } = await queue();
    const first = await claimRun(r.runId);
    expect(first?.runId).toBe(r.runId);
    expect(first?.status).toBe("running");
    expect(first?.startedAt).toBeTruthy();

    expect(await claimRun(r.runId)).toBeUndefined();
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("running");
  });

  it("an unknown run id claims nothing (a message whose row is gone)", async () => {
    expect(await claimRun(randomUUID())).toBeUndefined();
  });
});

describe("getRun / finishRun", () => {
  it("an unknown run id reads as absent (the endpoint answers not_found)", async () => {
    expect(await getRun(randomUUID())).toBeUndefined();
  });

  it("persists the terminal state and the result for the status endpoint", async () => {
    const { r } = await queue("seed");
    const claimed = (await claimRun(r.runId))!;
    const finishedAt = new Date().toISOString();
    const result = {
      mode: "seed" as const,
      purge: null,
      tenants: [{ slug: "elite", tenantId: "ten_demo", created: false }],
      users: 12,
      passwordAccounts: 0,
      steps: [{ name: "tenancy", ok: true, detail: "2 academies" }],
      coverage: { tables: 3, withRows: 3, rows: 42, empty: [], unreadable: [] },
    };
    await finishRun({ ...claimed, status: "succeeded", finishedAt, result });
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("succeeded");
    expect(stored?.finishedAt).toBe(finishedAt);
    expect(stored?.result?.coverage.rows).toBe(42);
    expect(stored?.requestedAt).toBe(r.requestedAt);
    expect(stored?.startedAt).toBe(claimed.startedAt);
  });

  it("a top-up run is stored and read back (migration 63 widens the mode CHECK to 'top-up')", async () => {
    const { r, q } = await queue("top-up");
    expect(q.queued).toBe(true);
    const claimed = (await claimRun(r.runId))!;
    expect(claimed.mode).toBe("top-up");
    await finishRun({
      ...claimed,
      status: "succeeded",
      finishedAt: new Date().toISOString(),
      result: {
        mode: "top-up",
        purge: null,
        tenants: [],
        users: 0,
        passwordAccounts: 0,
        steps: [{ name: "topup.tenants", ok: true, detail: "3 academies" }],
        coverage: { tables: 1, withRows: 1, rows: 4, empty: [], unreadable: [] },
      },
    });
    const stored = await getRun(r.runId);
    expect(stored?.mode).toBe("top-up");
    expect(stored?.status).toBe("succeeded");
    expect(stored?.result?.mode).toBe("top-up");
    // The modes the CHECK still refuses stay refused.
    const bad = rec();
    bad.mode = "wipe" as DemoRunMode;
    ids.push(bad.runId);
    await expect(queueRun(bad)).rejects.toThrow();
  });

  it("a failed run keeps a short, actionable error", async () => {
    const { r } = await queue();
    const claimed = (await claimRun(r.runId))!;
    await finishRun({
      ...claimed,
      status: "failed",
      finishedAt: new Date().toISOString(),
      error: "people.purgeAll: tcp connect error",
    });
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toContain("tcp connect error");
  });
});

const age = async (runId: string, column: string, minutes: number) =>
  withGlobal(await getOrm(), (em) =>
    em.execute(
      `UPDATE ${DEMO_RUN_TABLE}
         SET ${column} = now() - make_interval(mins => ?) WHERE run_id = ?::uuid`,
      [minutes, runId],
    ),
  );

describe("stale runs: a run whose chain broke frees the lock (heartbeat rule)", () => {
  it(`no heartbeat for over ${HEARTBEAT_STALE_MINUTES}m reads as failed ("interrupted") and no longer blocks`, async () => {
    const { r } = await queue();
    expect((await claimRun(r.runId))?.status).toBe("running");
    // As if the instance had died then: neither a step start nor a step end since, and the lost
    // step was already republished as often as allowed (recoverLostStep).
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `UPDATE ${DEMO_RUN_TABLE} SET state = jsonb_build_object('recovery',
           jsonb_build_object('step', jsonb_array_length(steps_done), 'attempts', ?::int))
         WHERE run_id = ?::uuid`,
        [STEP_RETRIES, r.runId],
      ),
    );
    await age(r.runId, "heartbeat_at", HEARTBEAT_STALE_MINUTES + 1);
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toBe(INTERRUPTED);
    // … and the next request queues instead of answering the dead run forever.
    const { q } = await queue();
    expect(q.queued).toBe(true);
  });

  it("a stale running run with retries left is republished (attempt + 1), not marked interrupted", async () => {
    const { r } = await queue();
    await claimRun(r.runId, 3);
    // Steps a and b done; step c's message (or instance) was lost.
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `UPDATE ${DEMO_RUN_TABLE} SET steps_done = '["a","b"]', current_step = 'c'
         WHERE run_id = ?::uuid`,
        [r.runId],
      ),
    );
    const sent: DemoSeedRequestedV1[] = [];
    const publish = async (m: DemoSeedRequestedV1) => sent.push(m);

    // A fresh heartbeat: nothing to recover.
    expect(await recoverLostStep(publish)).toBeUndefined();

    for (let attempt = 1; attempt <= STEP_RETRIES; attempt++) {
      await age(r.runId, "heartbeat_at", HEARTBEAT_STALE_MINUTES + 1);
      // Past the interrupted threshold, but retries are left: still running, republished once.
      expect((await getRun(r.runId))?.status).toBe("running");
      await age(r.runId, "heartbeat_at", STEP_STALE_MINUTES + 1);
      const m = await recoverLostStep(publish);
      expect(m).toMatchObject({ runId: r.runId, mode: "seed", step: 2, attempt });
      // A second trigger straight after finds the step already taken (heartbeat fresh).
      expect(await recoverLostStep(publish)).toBeUndefined();
    }
    expect(sent.map((m) => m.attempt)).toEqual([1, 2, 3, 4].slice(0, STEP_RETRIES));
    expect(sent.every((m) => m.step === 2 && m.runId === r.runId)).toBe(true);

    // Retries used up: no more republish, and the run reads interrupted once the heartbeat is stale.
    await age(r.runId, "heartbeat_at", HEARTBEAT_STALE_MINUTES + 1);
    expect(await recoverLostStep(publish)).toBeUndefined();
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toBe(INTERRUPTED);
    expect(sent).toHaveLength(STEP_RETRIES);
  });

  it("a republished step runs from the lost step and the chain finishes", async () => {
    const { r } = await queue();
    const { ran, runner } = fakeSteps();
    await claimRun(r.runId, 3);
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `UPDATE ${DEMO_RUN_TABLE} SET steps_done = '["a"]', current_step = 'b',
           state = ?::jsonb WHERE run_id = ?::uuid`,
        [JSON.stringify(state(["a"])), r.runId],
      ),
    );
    await age(r.runId, "heartbeat_at", STEP_STALE_MINUTES + 1);
    const outbox: DemoSeedRequestedV1[] = [];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    await recoverLostStep(publish);
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["b", "c"]);
    expect((await getRun(r.runId))?.status).toBe("succeeded");
  });

  it("a step republished while its first instance was only slow: the first to finish moves the chain on", async () => {
    const { r } = await queue();
    await claimRun(r.runId, 3);
    expect(await beginStep(r.runId, 0, "a")).toEqual({ state: null });
    // The first instance is slow, not dead: no beat for longer than the recovery waits.
    await age(r.runId, "heartbeat_at", STEP_STALE_MINUTES + 1);
    const m = await recoverLostStep(async () => {});
    expect(m).toMatchObject({ step: 0, attempt: 1 });
    // The republished copy begins the same step again, with the state the steps see (no counter).
    expect(await beginStep(r.runId, 0, "a")).toEqual({ state: null });
    expect(await completeStep(r.runId, "a", state(["a"]))).toBe(true);
    // The slow first instance finishes too: refused, so step a is counted once.
    expect(await completeStep(r.runId, "a", state(["a"]))).toBe(false);
    expect((await getRun(r.runId))?.stepsDone).toBe(1);
  });

  it("a long run with a fresh heartbeat stays running (the old 30-minute rule is gone)", async () => {
    const { r } = await queue();
    await claimRun(r.runId);
    await age(r.runId, "started_at", 45);
    expect((await getRun(r.runId))?.status).toBe("running");
  });
});

// --- the step chain (tenancy/demo-ops.ts runChainStep), with fake steps and a fake publisher ---

const state = (done: string[]): DemoRunState => ({
  purge: null,
  tenants: [],
  users: [],
  passwordAccounts: 0,
  steps: done.map((name) => ({ name, ok: true, detail: "-" })),
  coverage: null,
});

const result = (steps: DemoRunState["steps"]): DemoRunResult => ({
  mode: "seed",
  purge: null,
  tenants: [],
  users: 0,
  passwordAccounts: 0,
  steps,
  coverage: { tables: 1, withRows: 1, rows: 7, empty: [], unreadable: [] },
});

/** Steps a, b, c; `failOn` throws there. Records every step it really ran. */
function fakeSteps(failOn?: string) {
  const ran: string[] = [];
  const runner: DemoStepRunner = {
    names: () => ["a", "b", "c"],
    async run(_mode, name, prior) {
      ran.push(name);
      if (name === failOn) throw new Error("boom");
      const next = state([...(prior?.steps.map((s) => s.name) ?? []), name]);
      return { state: next, result: name === "c" ? result(next.steps) : null };
    },
  };
  return { ran, runner };
}

describe("the step chain", () => {
  const first = (runId: string): DemoSeedRequestedV1 => ({
    version: 1,
    runId,
    mode: "seed",
    requestedAt: new Date().toISOString(),
  });

  it("chains every step to completion, one message each, carrying the state", async () => {
    const { r } = await queue();
    const { ran, runner } = fakeSteps();
    const outbox: DemoSeedRequestedV1[] = [first(r.runId)];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["a", "b", "c"]);
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("succeeded");
    expect(stored?.stepsDone).toBe(3);
    expect(stored?.stepsTotal).toBe(3);
    expect(stored?.currentStep).toBe("c");
    expect(stored?.heartbeatAt).toBeTruthy();
    expect(stored?.result?.steps.map((s) => s.name)).toEqual(["a", "b", "c"]);
    expect(stored?.result?.coverage.rows).toBe(7);
  });

  it("a redelivered step — done or in flight — is a no-op", async () => {
    const { r } = await queue();
    const { ran, runner } = fakeSteps();
    const outbox: DemoSeedRequestedV1[] = [];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    await runChainStep(first(r.runId), runner, publish);
    // Step 0 again (a Pub/Sub redelivery): already done, runs nothing, publishes nothing.
    await runChainStep(first(r.runId), runner, publish);
    expect(ran).toEqual(["a"]);
    expect(outbox).toHaveLength(1);
    // Step 1 begun by another delivery that is still running: a second delivery skips it.
    const step1 = outbox[0]!;
    expect(step1.step).toBe(1);
    await withGlobal(await getOrm(), (em) =>
      em.execute(`UPDATE ${DEMO_RUN_TABLE} SET current_step = 'b' WHERE run_id = ?::uuid`, [
        r.runId,
      ]),
    );
    await runChainStep(step1, runner, publish);
    expect(ran).toEqual(["a"]);
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("running");
    expect(stored?.stepsDone).toBe(1);
  });

  it("a run queued at a checkpoint resumes there: earlier steps are not run again", async () => {
    const r = rec("seed");
    ids.push(r.runId);
    const q = await queueRun(r, { stepsDone: ["a"], state: state(["a"]) });
    expect(q.queued).toBe(true);
    expect((await getRun(r.runId))?.steps.map((s) => s.name)).toEqual(["a"]);
    const { ran, runner } = fakeSteps();
    const outbox: DemoSeedRequestedV1[] = [{ ...first(r.runId), step: 1 }];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["b", "c"]);
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("succeeded");
    expect(stored?.stepsDone).toBe(3);
    expect(stored?.steps.map((s) => s.name)).toEqual(["a", "b", "c"]);
  });

  it("latestRun hands back the checkpoint of the last run of a mode", async () => {
    const { r } = await queue("review");
    await claimRun(r.runId);
    await withGlobal(await getOrm(), (em) =>
      em.execute(
        `UPDATE ${DEMO_RUN_TABLE} SET steps_done = '["review.purge"]', state = ?::jsonb
         WHERE run_id = ?::uuid`,
        [JSON.stringify(state(["review.purge"])), r.runId],
      ),
    );
    const last = await latestRun("review");
    expect(last?.run.runId).toBe(r.runId);
    expect(last?.checkpoint.stepsDone).toEqual(["review.purge"]);
    expect(last?.checkpoint.state?.steps.map((s) => s.name)).toEqual(["review.purge"]);
  });

  it("a step whose instance went away is retried up to STEP_RETRIES times, then fails the run", async () => {
    const { r } = await queue();
    let refused = 1;
    const ran: string[] = [];
    // Production 2026-10-25: a refused service call reaches the caller as Encore's bare message.
    const lost = [
      "people.createAthlete: connect ECONNREFUSED 127.0.0.1:21521",
      "an internal error occurred",
    ];
    const runner: DemoStepRunner = {
      names: () => ["a", "b", "c"],
      async run(_mode, name, prior) {
        ran.push(name);
        if (name === "b" && refused-- > 0) throw new Error(lost[refused % 2]);
        const next = state([...(prior?.steps.map((s) => s.name) ?? []), name]);
        return { state: next, result: name === "c" ? result(next.steps) : null };
      },
    };
    const outbox: DemoSeedRequestedV1[] = [first(r.runId)];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["a", "b", "b", "c"]);
    expect((await getRun(r.runId))?.status).toBe("succeeded");

    // Lost on every retry too: the bare internal error is retried like a refusal ...
    const again = await queue();
    refused = STEP_RETRIES;
    ran.length = 0;
    outbox.push(first(again.r.runId));
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["a", ...Array(STEP_RETRIES + 1).fill("b"), "c"]);
    expect((await getRun(again.r.runId))?.status).toBe("succeeded");

    // ... until the retries are spent: the run fails naming the step.
    const second = await queue();
    refused = STEP_RETRIES + 1;
    ran.length = 0;
    outbox.push(first(second.r.runId));
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["a", ...Array(STEP_RETRIES + 1).fill("b")]);
    const failed = await getRun(second.r.runId);
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toContain("step b:");
  });

  it("a failed top-up step tells the operator to run the top-up again, not `seed`", async () => {
    const { r } = await queue("top-up");
    const { runner } = fakeSteps("b");
    const outbox: DemoSeedRequestedV1[] = [{ ...first(r.runId), mode: "top-up" }];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toContain("step b: boom");
    expect(stored?.error).toContain("run the top-up again");
    expect(stored?.error).not.toContain("run `seed`");
    expect(failedRunHint("seed", "b")).toContain("run `seed`");
    expect(failedRunHint("review", "b")).toContain("run `review` again");
  });

  it("a failing step fails the run, naming the step, and the chain stops", async () => {
    const { r } = await queue();
    const { ran, runner } = fakeSteps("b");
    const outbox: DemoSeedRequestedV1[] = [first(r.runId)];
    const publish = async (m: DemoSeedRequestedV1) => outbox.push(m);
    for (let m = outbox.shift(); m; m = outbox.shift()) await runChainStep(m, runner, publish);
    expect(ran).toEqual(["a", "b"]);
    const stored = await getRun(r.runId);
    expect(stored?.status).toBe("failed");
    expect(stored?.error).toContain("step b: boom");
    expect(stored?.stepsDone).toBe(1);
    // The lock is free again.
    const { q } = await queue();
    expect(q.queued).toBe(true);
  });
});
