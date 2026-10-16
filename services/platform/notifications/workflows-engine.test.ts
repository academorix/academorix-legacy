import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  createAsyncStep,
  createStep,
  createWorkflowEngine,
  defineWorkflow,
  PermanentFailure,
  StepResponse,
  workflowMigrationSql,
} from "@academorix/workflows";
import {
  assertCompensated,
  assertPureMappers,
  assertStepAttempts,
  assertStepState,
  assertWorkflowMigration,
  fakeClock,
  recordingPublisher,
  runWorkflowToEnd,
} from "@academorix/workflows/testing";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { getOrm } from "./orm";
import { whatsappDelivery } from "./workflows";

/*
 * The workflow engine end to end on a real (migrated) database — this service's — with
 * test-only workflows (backlog 14.15): ordering and outputs, idempotent start, retries with
 * backoff, permanent failure → reverse compensation, durable timers, async completion (early,
 * late, failed, timed out), the transactional outbox (rolled back with a failed step, retried
 * after a failed publish), the sweeper after a lost worker (exactly once), cancel, retention and
 * tenant isolation of every engine read and write.
 */

const calls: Record<string, number> = {};
const bump = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
let failTimes: Record<string, number> = {};

const add = createStep(
  "add",
  async (i: { n: number }, ctx) => {
    bump("add");
    await ctx.emit("test-added", { n: i.n, run: ctx.run.id });
    return new StepResponse({ sum: i.n + 1 }, { undo: i.n });
  },
  async () => {
    bump("undo-add");
  },
);

const flaky = createStep(
  "flaky",
  async (i: { sum: number }, ctx) => {
    bump("flaky");
    await ctx.emit("test-flaky", { attempt: ctx.attempt });
    if ((failTimes.flaky ?? 0) >= ctx.attempt) throw new Error(`flaky attempt ${ctx.attempt}`);
    return { doubled: i.sum * 2 };
  },
  async () => {
    bump("undo-flaky");
  },
  { maxRetries: 2, retryInterval: "30s" },
);

const boom = createStep("boom", async () => {
  bump("boom");
  throw new PermanentFailure("no way");
});

const noUndo = createStep(
  "no-undo",
  async () => ({ ok: true }),
  async () => {
    bump("undo-no-undo");
  },
  { noCompensation: true },
);

const waitFor = createAsyncStep<{ answer: string }>()(
  "wait-for",
  (i: { ref: string }) => ({ ref: i.ref }),
  async () => {
    bump("undo-wait-for");
  },
  { timeout: "10m" },
);

const lenientWait = createAsyncStep<{ answer: string }>()(
  "lenient-wait",
  (i: { ref: string }) => ({ ref: i.ref }),
  null,
  { timeout: "10m", continueOnPermanentFailure: true },
);

const after = createStep("after", (i: { answer: string | null }) => ({ saw: i.answer }));

const linear = defineWorkflow<{ n: number }>("test-linear", { title: "Test linear" })
  .step(add, ({ input }) => input)
  .step(flaky, (acc) => acc.add)
  .returns((acc) => ({ doubled: acc.flaky.doubled }));

const failing = defineWorkflow<{ n: number }>("test-failing", { title: "Test failing" })
  .step(add, ({ input }) => input)
  .step(noUndo, () => null)
  .step(flaky, (acc) => acc.add)
  .step(boom, () => null)
  .build();

const timed = defineWorkflow<{ n: number }>("test-timed", { title: "Test timed" })
  .step(add, ({ input }) => input)
  .sleep("cool-off", "10m")
  .step(after, () => ({ answer: "woke" }))
  .returns((acc) => acc.after);

const waiting = defineWorkflow<{ ref: string }>("test-waiting", { title: "Test waiting" })
  .step(add, () => ({ n: 1 }))
  .step(waitFor, ({ input }) => input)
  .returns((acc) => acc["wait-for"]);

const lenient = defineWorkflow<{ ref: string }>("test-lenient", { title: "Test lenient" })
  .step(lenientWait, ({ input }) => input)
  .step(after, (acc) => ({ answer: acc["lenient-wait"]?.answer ?? null }))
  .returns((acc) => acc.after);

const branching = defineWorkflow<{ go: boolean }>("test-branching", { title: "Test branching" })
  .when(
    ({ input }) => input.go,
    (b) => b.step(add, () => ({ n: 41 })),
  )
  .step(after, (acc) => ({ answer: acc.add ? String(acc.add.sum) : null }))
  .returns((acc) => acc.after);

const clock = fakeClock(new Date("2026-10-16T09:00:00Z"));
const rec = recordingPublisher();
const engine = createWorkflowEngine({
  service: "notifications-test",
  orm: getOrm,
  workflows: [linear, failing, timed, waiting, lenient, branching],
  publish: rec.publish,
  now: clock.now,
});

const actor = { userId: null, name: "Test" };
let A: string;
let B: string;

beforeEach(() => {
  A = newPublicId("tenant");
  B = newPublicId("tenant");
  failTimes = {};
  for (const k of Object.keys(calls)) delete calls[k];
  rec.sent.length = 0;
});

describe("workflow engine", () => {
  it("runs steps in order, threads outputs and returns the result", async () => {
    const r = await engine.start(linear, { tenantId: A, actor, input: { n: 4 } });
    expect(r).toMatchObject({ created: true, state: "done", result: { doubled: 10 } });
    const run = await engine.getRun(A, r.runId);
    expect(run.steps.map((s) => [s.name, s.state, s.attempts])).toEqual([
      ["add", "done", 1],
      ["flaky", "done", 1],
    ]);
    // Published only after each step committed, in order.
    expect(rec.topics()).toEqual(["test-added", "test-flaky"]);
  });

  it("a start with the same key returns the first run (idempotent)", async () => {
    const a = await engine.start(linear, { tenantId: A, actor, input: { n: 1 }, key: "k:1" });
    const b = await engine.start(linear, { tenantId: A, actor, input: { n: 99 }, key: "k:1" });
    expect(b).toMatchObject({
      runId: a.runId,
      created: false,
      state: "done",
      result: { doubled: 4 },
    });
    expect(calls.add).toBe(1);
  });

  it("retries with exponential backoff, rolling back each failed attempt's events", async () => {
    failTimes.flaky = 2;
    const r = await engine.start(linear, { tenantId: A, actor, input: { n: 1 } });
    expect(r.state).toBe("running"); // backing off
    let run = await engine.getRun(A, r.runId);
    const s = run.steps.find((x) => x.name === "flaky")!;
    expect(s).toMatchObject({ state: "due", attempts: 1, error: "flaky attempt 1" });
    expect(Date.parse(s.dueAt!) - clock.now().getTime()).toBe(30_000);
    run = await runWorkflowToEnd(engine, A, r.runId, clock);
    expect(run.state).toBe("done");
    await assertStepAttempts(engine, A, r.runId, "flaky", 3);
    // The two failed attempts' `test-flaky` events were rolled back with them.
    expect(rec.sent.filter((x) => x.topic === "test-flaky")).toEqual([
      { topic: "test-flaky", payload: { attempt: 3 } },
    ]);
  });

  it("a permanent failure compensates completed steps in reverse order", async () => {
    const r = await engine.start(failing, { tenantId: A, actor, input: { n: 1 } });
    const run = await runWorkflowToEnd(engine, A, r.runId, clock);
    expect(run.state).toBe("reverted");
    expect(run.error).toBe("no way");
    expect(run.currentStep).toBe("boom");
    await assertCompensated(engine, A, r.runId, ["add", "flaky"]);
    await assertStepState(engine, A, r.runId, "no-undo", "done"); // noCompensation
    await assertStepState(engine, A, r.runId, "boom", "failed");
    expect(calls["undo-no-undo"]).toBeUndefined();
    const flakyIdx = run.steps.find((s) => s.name === "flaky")!;
    const addIdx = run.steps.find((s) => s.name === "add")!;
    expect(Date.parse(flakyIdx.finishedAt!)).toBeLessThanOrEqual(Date.parse(addIdx.finishedAt!));
  });

  it("retries exhausted is a permanent failure", async () => {
    failTimes.flaky = 99;
    const r = await engine.start(linear, { tenantId: A, actor, input: { n: 1 } });
    const run = await runWorkflowToEnd(engine, A, r.runId, clock);
    expect(run.state).toBe("reverted");
    await assertStepAttempts(engine, A, r.runId, "flaky", 3);
    await assertCompensated(engine, A, r.runId, ["add"]);
  });

  it("a timer sleeps without a worker and wakes after its duration", async () => {
    const r = await engine.start(timed, { tenantId: A, actor, input: { n: 1 } });
    expect(r.state).toBe("waiting");
    await engine.tick();
    expect((await engine.getRun(A, r.runId)).state).toBe("waiting");
    clock.advance("9m");
    await engine.tick();
    expect((await engine.getRun(A, r.runId)).state).toBe("waiting");
    clock.advance("1m");
    await engine.tick();
    const run = await engine.getRun(A, r.runId);
    expect(run.state).toBe("done");
    expect(run.steps.map((s) => s.state)).toEqual(["done", "done", "done"]);
  });

  it("conditional steps are skipped and their output is absent", async () => {
    const no = await engine.start(branching, { tenantId: A, actor, input: { go: false } });
    expect(no).toMatchObject({ state: "done", result: { saw: null } });
    expect((await engine.getRun(A, no.runId)).steps[0]!.state).toBe("skipped");
    const yes = await engine.start(branching, { tenantId: A, actor, input: { go: true } });
    expect(yes).toMatchObject({ state: "done", result: { saw: "42" } });
  });

  it("an async step waits for completeStep, by key or by run key", async () => {
    const r = await engine.start(waiting, { tenantId: A, actor, input: { ref: "x" }, key: "w:1" });
    expect(r.state).toBe("waiting");
    const done = await engine.completeStep(
      A,
      { workflow: "test-waiting", runKey: "w:1", step: "wait-for" },
      { answer: "yes" },
    );
    expect(done.outcome).toBe("completed");
    const run = await engine.getRun(A, r.runId);
    expect(run.state).toBe("done");
    // A second completion is a no-op.
    expect(
      (await engine.completeStep(A, `test-waiting:${r.runId}:wait-for`, { answer: "again" }))
        .outcome,
    ).toBe("run_closed");
  });

  it("an early completion (before the step waits) is kept and applied", async () => {
    const orm = await getOrm();
    const runId = await withTenant(orm, { tenantID: A }, async (em) => {
      const s = await engine.start(waiting, { tenantId: A, actor, input: { ref: "e" }, em });
      // Not driven yet: `add` is due. Run it, so `wait-for` is due but not started.
      return s.runId;
    });
    await engine.processOne(A, runId);
    const early = await engine.completeStep(A, `test-waiting:${runId}:wait-for`, {
      answer: "early",
    });
    expect(early.outcome).toBe("early");
    await engine.drive(A, runId);
    const run = await engine.getRun(A, runId);
    expect(run.state).toBe("done");
  });

  it("failStep on an async step compensates it (its invoke ran) and the steps before", async () => {
    const r = await engine.start(waiting, { tenantId: A, actor, input: { ref: "f" } });
    const f = await engine.failStep(A, `test-waiting:${r.runId}:wait-for`, "declined");
    expect(f.outcome).toBe("failed");
    const run = await runWorkflowToEnd(engine, A, r.runId, clock);
    expect(run).toMatchObject({ state: "reverted", error: "declined" });
    await assertCompensated(engine, A, r.runId, ["add", "wait-for"]);
  });

  it("an async timeout fails the wait; continueOnPermanentFailure carries on without output", async () => {
    const strict = await engine.start(waiting, { tenantId: A, actor, input: { ref: "t" } });
    const soft = await engine.start(lenient, { tenantId: A, actor, input: { ref: "t" } });
    clock.advance("10m");
    clock.advance("1s");
    await engine.tick();
    await engine.tick();
    expect((await engine.getRun(A, strict.runId)).state).toBe("reverted");
    const s = await engine.getRun(A, soft.runId);
    expect(s.state).toBe("done");
    expect(s.steps.map((x) => x.state)).toEqual(["failed", "done"]);
  });

  it("the outbox keeps an event whose publish failed and sends it on the next flush", async () => {
    const failingPub = recordingPublisher({ failTopics: ["test-added"] });
    const e2 = createWorkflowEngine({
      service: "notifications-test-outbox",
      orm: getOrm,
      workflows: [linear],
      publish: failingPub.publish,
      now: clock.now,
    });
    const r = await e2.start(linear, { tenantId: A, actor, input: { n: 1 } });
    expect(r.state).toBe("done");
    // Stopped at the first failure: the later event never overtakes it.
    expect(failingPub.topics()).toEqual([]);
    const ok = recordingPublisher();
    const e3 = createWorkflowEngine({
      service: "notifications-test-outbox",
      orm: getOrm,
      workflows: [linear],
      publish: ok.publish,
      now: clock.now,
    });
    expect(await e3.flush(A)).toBe(2);
    expect(ok.topics()).toEqual(["test-added", "test-flaky"]);
    expect(await e3.flush(A)).toBe(0); // published once
  });

  it("crash: a claimed attempt whose worker died is swept back and finishes exactly once", async () => {
    const orm = await getOrm();
    const runId = await withTenant(
      orm,
      { tenantID: A },
      async (em) => (await engine.start(linear, { tenantId: A, actor, input: { n: 1 }, em })).runId,
    );
    // Simulate phase A committed (claimed, leased) and the worker gone before phase B committed.
    await withTenant(orm, { tenantID: A }, (em) =>
      em.execute(
        `UPDATE workflow_steps SET state = 'running', attempt = 1, lease_until = ?::timestamptz
          WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND idx = 0`,
        [clock.now().toISOString(), fromPublicId("tenant", A), fromPublicId("workflowRun", runId)],
      ),
    );
    expect(await engine.processOne(A, runId)).toBe(false); // nothing due while the lease holds
    clock.advance("6m");
    const t = await engine.tick();
    expect(t.recovered).toBeGreaterThanOrEqual(1);
    const run = await runWorkflowToEnd(engine, A, runId, clock);
    expect(run.state).toBe("done");
    expect(calls.add).toBe(1); // the dead attempt never committed; the retry ran it once
    expect(run.attention).toBe(false);
  });

  it("an overdue or lost step marks the run for attention", async () => {
    const orm = await getOrm();
    const runId = await withTenant(
      orm,
      { tenantID: A },
      async (em) => (await engine.start(linear, { tenantId: A, actor, input: { n: 1 }, em })).runId,
    );
    clock.advance("16m"); // due, never picked up (no tick)
    const page = await engine.listRuns(A, { attention: true, workflow: "test-linear" });
    expect(page.items.map((r) => r.id)).toContain(runId);
    expect((await engine.getRun(A, runId)).attention).toBe(true);
  });

  it("cancel compensates the finished steps and ends the run cancelled", async () => {
    const r = await engine.start(waiting, { tenantId: A, actor, input: { ref: "c" } });
    const out = await engine.cancel(A, r.runId, "Reem");
    expect(out.state).toBe("cancelled");
    const run = await engine.getRun(A, r.runId);
    expect(run).toMatchObject({ state: "cancelled", error: "cancelled by Reem", canCancel: false });
    // The waiting step's invoke had run, so it is undone too.
    await assertCompensated(engine, A, r.runId, ["add", "wait-for"]);
    expect(calls["undo-wait-for"]).toBe(1);
    await expect(engine.cancel(A, r.runId, "Reem")).rejects.toThrow(/finished/);
  });

  it("a compensation that keeps failing leaves the run failed; retry resumes it", async () => {
    let undoFails = true;
    const fragile = createStep(
      "fragile",
      () => ({ ok: true }),
      () => {
        if (undoFails) throw new Error("undo broke");
      },
    );
    const wf = defineWorkflow<null>("test-fragile", { title: "Test fragile" })
      .step(fragile, () => null)
      .step(boom, () => null)
      .build();
    const e = createWorkflowEngine({
      service: "notifications-test-fragile",
      orm: getOrm,
      workflows: [wf],
      publish: rec.publish,
      now: clock.now,
      limits: { compensationRetries: 1 },
    });
    const r = await e.start(wf, { tenantId: A, actor, input: null });
    let run = await runWorkflowToEnd(e, A, r.runId, clock);
    expect(run).toMatchObject({ state: "failed", attention: true, canRetry: true });
    await assertStepState(e, A, r.runId, "fragile", "compensation_failed");
    undoFails = false;
    await e.retry(A, r.runId);
    run = await runWorkflowToEnd(e, A, r.runId, clock);
    expect(run.state).toBe("reverted");
  });

  it("finished runs are deleted after retention", async () => {
    const r = await engine.start(linear, { tenantId: A, actor, input: { n: 1 } });
    clock.advance("31d");
    expect(await engine.purge(A)).toBeGreaterThanOrEqual(1);
    await expect(engine.getRun(A, r.runId)).rejects.toThrow(/not found/);
  });

  it("isolation: tenant B can't list, read, complete, retry or cancel tenant A's runs", async () => {
    const r = await engine.start(waiting, { tenantId: A, actor, input: { ref: "i" }, key: "iso" });
    expect((await engine.listRuns(B, {})).items).toEqual([]);
    await expect(engine.getRun(B, r.runId)).rejects.toThrow(/not found/);
    await expect(engine.retry(B, r.runId)).rejects.toThrow(/not found/);
    await expect(engine.cancel(B, r.runId, "B")).rejects.toThrow(/not found/);
    expect(
      (await engine.completeStep(B, `test-waiting:${r.runId}:wait-for`, { answer: "b" })).outcome,
    ).toBe("no_run");
    expect(
      (await engine.completeStep(B, { workflow: "test-waiting", runKey: "iso", step: "wait-for" }))
        .outcome,
    ).toBe("no_run");
    expect(await engine.findOpenRuns(B, "test-waiting", "add", { sum: 2 })).toEqual([]);
    // A's run is untouched.
    expect((await engine.getRun(A, r.runId)).state).toBe("waiting");
  });

  it("RLS fail-closed: workflow tables without withTenant answer zero rows", async () => {
    await engine.start(linear, { tenantId: A, actor, input: { n: 1 } });
    const conn = (await getOrm()).em.fork().getConnection();
    for (const t of ["workflow_runs", "workflow_steps", "workflow_outbox"])
      expect((await conn.execute(`SELECT count(*)::int AS n FROM ${t}`))[0]?.n, t).toBe(0);
  });
});

describe("workflow definitions of this service", () => {
  it("the migration is the generator's output", () => {
    const file = readFileSync(join(import.meta.dirname, "migrations/9_workflows.up.sql"), "utf8");
    assertWorkflowMigration(file);
    expect(workflowMigrationSql()).toContain("workflow_runs");
  });

  it("whatsapp-delivery's mappers are pure", () => {
    expect(() =>
      assertPureMappers(whatsappDelivery as never, {
        input: { deliveryId: "dlv_x", notificationId: "ntf_x" },
        "await-receipt": { status: "failed", error: "131026" },
      }),
    ).not.toThrow();
    expect(() =>
      assertPureMappers(whatsappDelivery as never, {
        input: { deliveryId: "dlv_x", notificationId: "ntf_x" },
      }),
    ).not.toThrow();
  });

  it("a step error that is not JSON-serialisable output fails permanently", async () => {
    const bad = createStep("bad", () => ({ n: BigInt(1) as unknown as number }));
    const wf = defineWorkflow<null>("test-bad", { title: "Test bad" })
      .step(bad, () => null)
      .build();
    const e = createWorkflowEngine({
      service: "notifications-test-bad",
      orm: getOrm,
      workflows: [wf],
      publish: rec.publish,
      now: clock.now,
    });
    const r = await e.start(wf, { tenantId: A, actor, input: null });
    const run = await e.getRun(A, r.runId);
    expect(run.state).toBe("reverted");
    expect(run.error).toMatch(/not JSON/);
    expect(StepResponse.skip().skipped).toBe(true);
  });
});
