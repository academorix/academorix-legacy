import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { backoffMs, createEngine, stepKey, toJson } from "../engine";
import { workflowTablesSql } from "../../stores/migration.store";
import { createStep, StepResponse } from "../step";
import { drain, fakeClock, memoryStore } from "../../testing";
import { createWorkflow } from "../workflow";

const A = newPublicId("tenant");
const B = newPublicId("tenant");

function setup(workflows: Parameters<typeof createEngine>[0]["workflows"], publishFails = 0) {
  const mem = memoryStore();
  const clock = fakeClock();
  const published: { topic: string; payload: unknown; eventId: string }[] = [];
  let failures = publishFails;
  const engine = createEngine({
    store: mem.store,
    workflows,
    now: clock.now,
    publish: async (topic, payload, { eventId }) => {
      if (failures-- > 0) throw new Error("broker down");
      published.push({ topic, payload, eventId });
    },
  });
  const run = (id: string) => mem.state.runs.get(id)!;
  const step = (id: string, s: string) => mem.state.steps.get(`${id}|${s}`)!;
  return { mem, clock, engine, published, run, step };
}

describe("builder", () => {
  const noop = createStep("noop", async () => new StepResponse(null));
  it("rejects duplicate and reserved step names", () => {
    expect(() =>
      createWorkflow("w")
        .step(noop, () => null)
        .step(noop, () => null),
    ).toThrow(/already/);
    expect(() => createWorkflow("w").sleep("input", 1)).toThrow();
    expect(() => createStep("Bad Name", async () => new StepResponse(1))).toThrow();
    expect(() => createWorkflow("w").returns(() => 1)).toThrow(/no steps/);
  });
});

describe("helpers", () => {
  it("caps and checks JSON", () => {
    expect(toJson({ a: 1 }, "x")).toEqual({ a: 1 });
    expect(() => toJson(1n, "x")).toThrow(/serializable/);
    expect(() => toJson("x".repeat(70_000), "x")).toThrow(/64 KB/);
  });
  it("backs off exponentially, capped", () => {
    expect(backoffMs({}, 1)).toBe(30_000);
    expect(backoffMs({}, 3)).toBe(120_000);
    expect(backoffMs({ backoff: "fixed" }, 5)).toBe(30_000);
    expect(backoffMs({}, 40)).toBe(3_600_000);
  });
});

describe("engine", () => {
  it("runs steps in order with typed mapping and returns the result", async () => {
    const double = createStep("double", async (n: number) => new StepResponse(n * 2));
    const label = createStep("label", async (i: { v: number }) => new StepResponse(`v=${i.v}`));
    const wf = createWorkflow<{ n: number }>("calc")
      .step(double, ({ input }) => input.n)
      .step(label, ({ double: doubleInner2 }) => ({ v: doubleInner2 }))
      .returns(({ label: labelInner, double: doubleInner }) => ({
        label: labelInner,
        double: doubleInner,
      }));
    const t = setup([wf]);
    const { runId, created } = await t.engine.start(wf, { n: 21 }, { tenantID: A, actor: "usr_x" });
    expect(created).toBe(true);
    expect(runId.startsWith("wfr_")).toBe(true);
    await drain(t.engine, t.mem, t.clock);
    expect(t.run(runId).state).toBe("done");
    expect(t.run(runId).result).toEqual({ label: "v=42", double: 42 });
  });

  it("is idempotent on a caller-supplied run id", async () => {
    let calls = 0;
    const once = createStep("once", async () => new StepResponse(++calls));
    const wf = createWorkflow<null>("once")
      .step(once, () => null)
      .returns(({ once: onceInner }) => onceInner);
    const t = setup([wf]);
    await t.engine.start(wf, null, { tenantID: A, actor: "u", runId: "once:ath_1" });
    await drain(t.engine, t.mem, t.clock);
    const again = await t.engine.start(wf, null, { tenantID: A, actor: "u", runId: "once:ath_1" });
    await drain(t.engine, t.mem, t.clock);
    expect(again).toMatchObject({ created: false, state: "done", result: 1 });
    expect(calls).toBe(1);
  });

  it("retries with backoff and publishes events only after the step commits", async () => {
    let attempts = 0;
    const flaky = createStep(
      "flaky",
      async (_: null, ctx) => {
        attempts++;
        await ctx.emit("thing.done", { attempt: ctx.attempt });
        if (attempts < 3) throw new Error("transient");
        return new StepResponse("ok");
      },
      undefined,
      { maxRetries: 5, retryInterval: "10s" },
    );
    const wf = createWorkflow<null>("flaky")
      .step(flaky, () => null)
      .returns(({ flaky: flakyInner }) => flakyInner);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await t.engine.tick();
    expect(t.published).toHaveLength(0); // the failed attempt's emit rolled back
    expect(t.step(runId, "flaky").error).toBe("transient");
    await drain(t.engine, t.mem, t.clock);
    expect(attempts).toBe(3);
    expect(t.run(runId).state).toBe("done");
    expect(t.published).toEqual([
      { topic: "thing.done", payload: { attempt: 3 }, eventId: expect.any(String) },
    ]);
  });

  it("retries a failed publish from the outbox (at-least-once)", async () => {
    const emit = createStep("emit", async (_: null, ctx) => {
      await ctx.emit("e", { x: 1 });
      return new StepResponse(null);
    });
    const wf = createWorkflow<null>("emit")
      .step(emit, () => null)
      .returns(() => null);
    const t = setup([wf], 2);
    await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await drain(t.engine, t.mem, t.clock);
    expect(t.published).toHaveLength(1);
    expect([...t.mem.state.outbox.values()].every((r) => r.publishedAt)).toBe(true);
    expect(t.mem.state.queue.size).toBe(0);
  });

  it("compensates done steps in reverse order with their own compensate input", async () => {
    const log: string[] = [];
    const reserve = createStep(
      "reserve",
      async () => new StepResponse({ holdId: "h1", big: "x" }, { holdId: "h1" }),
      async (c) => void log.push(`release ${JSON.stringify(c)}`),
    );
    const invoice = createStep(
      "invoice",
      async () => new StepResponse("inv1"),
      async (id) => void log.push(`void ${id}`),
    );
    const pay = createStep("pay", async () => StepResponse.permanentFailure("card declined"));
    const wf = createWorkflow<null>("enrol")
      .step(reserve, () => null)
      .step(invoice, () => null)
      .step(pay, () => null)
      .returns(() => null);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await drain(t.engine, t.mem, t.clock);
    expect(log).toEqual(["void inv1", 'release {"holdId":"h1"}']);
    expect(t.run(runId)).toMatchObject({ state: "reverted", error: "pay: card declined" });
    expect(t.step(runId, "reserve").state).toBe("compensated");
    expect(t.step(runId, "pay").state).toBe("failed");
  });

  it("gives up after maxRetries and compensates", async () => {
    let n = 0;
    const a = createStep(
      "a",
      async () => new StepResponse(1),
      async () => void n++,
    );
    const b = createStep(
      "b",
      async () => {
        throw new Error("down");
      },
      undefined,
      { maxRetries: 2 },
    );
    const wf = createWorkflow<null>("give-up")
      .step(a, () => null)
      .step(b, () => null)
      .returns(() => null);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await drain(t.engine, t.mem, t.clock);
    expect(t.step(runId, "b")).toMatchObject({ state: "failed", attempt: 3 });
    expect(n).toBe(1);
    expect(t.run(runId).state).toBe("reverted");
  });

  it("waits on a durable timer before the next step", async () => {
    const sent: string[] = [];
    const send = (name: "whatsapp" | "sms") =>
      createStep(name, async () => {
        sent.push(name);
        return new StepResponse(true);
      });
    const wf = createWorkflow<null>("fallback")
      .step(send("whatsapp"), () => null)
      .sleep("wait", "10m")
      .step(send("sms"), () => null)
      .returns(() => null);
    const t = setup([wf]);
    await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await drain(t.engine, t.mem); // no clock: stops at the timer
    expect(sent).toEqual(["whatsapp"]);
    t.clock.advance("9m");
    await t.engine.tick();
    expect(sent).toEqual(["whatsapp"]);
    t.clock.advance("1m");
    await drain(t.engine, t.mem);
    expect(sent).toEqual(["whatsapp", "sms"]);
  });

  it("skips a step whose `when` is false and runs the rest", async () => {
    const ran: string[] = [];
    const mk = (n: string) =>
      createStep(n, async () => {
        ran.push(n);
        return new StepResponse(n);
      });
    const wf = createWorkflow<{ payNow: boolean }>("branch")
      .step(mk("invoice"), () => null)
      .step(mk("pay"), () => null, { when: ({ input }) => input.payNow })
      .step(mk("confirm"), () => null)
      .returns(({ pay }) => pay);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, { payNow: false }, { tenantID: A, actor: "u" });
    await drain(t.engine, t.mem);
    expect(ran).toEqual(["invoice", "confirm"]);
    expect(t.step(runId, "pay").state).toBe("skipped");
    expect(t.run(runId).state).toBe("done");
    expect(t.run(runId).result).toBeNull();
  });

  describe("async steps", () => {
    const deliver = createStep(
      "deliver",
      async () => new StepResponse(null, { messageId: "m1" }),
      async () => undefined,
      { async: true, timeout: "10m" },
    );
    const after = createStep("after", async (d: unknown) => new StepResponse(d));
    const wf = createWorkflow<null>("async")
      .step(deliver, () => null)
      .step(after, ({ deliver: deliverInner }) => deliverInner)
      .returns(({ after: afterInner }) => afterInner);

    it("waits for completeStep and feeds its output on", async () => {
      const t = setup([wf]);
      const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
      await drain(t.engine, t.mem);
      expect(t.run(runId).state).toBe("waiting");
      expect(await t.engine.completeStep(stepKey(runId, "deliver"), { delivered: true })).toBe(
        true,
      );
      expect(await t.engine.completeStep(stepKey(runId, "deliver"), {})).toBe(false);
      await drain(t.engine, t.mem);
      expect(t.run(runId)).toMatchObject({ state: "done", result: { delivered: true } });
    });

    it("times out and compensates", async () => {
      const t = setup([wf]);
      const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
      await drain(t.engine, t.mem, t.clock);
      expect(t.run(runId).state).toBe("reverted");
      expect(t.step(runId, "deliver")).toMatchObject({
        state: "failed",
        error: "Step deliver timed out",
      });
      expect(await t.engine.completeStep(stepKey(runId, "deliver"), {})).toBe(false);
    });

    it("failStep fails the run", async () => {
      const t = setup([wf]);
      const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
      await drain(t.engine, t.mem);
      await t.engine.failStep(stepKey(runId, "deliver"), "undeliverable");
      await drain(t.engine, t.mem);
      expect(t.run(runId)).toMatchObject({ state: "reverted", error: "deliver: undeliverable" });
    });
  });

  it("cancels an open run and compensates", async () => {
    let undone = 0;
    const a = createStep(
      "a",
      async () => new StepResponse(1),
      async () => void undone++,
    );
    const wf = createWorkflow<null>("cancel")
      .step(a, () => null)
      .sleep("later", "1d")
      .returns(() => null);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await drain(t.engine, t.mem);
    expect(await t.engine.cancel(runId, { tenantID: B })).toBe(false);
    expect(await t.engine.cancel(runId, { tenantID: A })).toBe(true);
    await drain(t.engine, t.mem, t.clock);
    expect(t.run(runId).state).toBe("cancelled");
    expect(undone).toBe(1);
  });

  it("re-runs a step whose worker crashed, once, after the lease expires", async () => {
    let calls = 0;
    const s = createStep("s", async () => new StepResponse(++calls));
    const wf = createWorkflow<null>("crash")
      .step(s, () => null)
      .returns(({ s: sInner }) => sInner);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    await t.mem.store.claim(t.clock.now(), 300_000, 10); // claimed, then the worker died
    expect(await t.engine.tick()).toBe(0); // leased: nobody else takes it
    await drain(t.engine, t.mem, t.clock);
    expect(calls).toBe(1);
    expect(t.run(runId)).toMatchObject({ state: "done", result: 1 });
  });

  it("isolates tenants: B can't read, list or cancel A's runs", async () => {
    const s = createStep("s", async () => new StepResponse(1));
    const wf = createWorkflow<null>("iso")
      .step(s, () => null)
      .returns(() => null);
    const t = setup([wf]);
    const { runId } = await t.engine.start(wf, null, { tenantID: A, actor: "u" });
    expect(await t.engine.getRun({ tenantID: B }, runId)).toBeNull();
    expect(await t.engine.listRuns({ tenantID: B })).toEqual([]);
    expect(await t.engine.listRuns("system")).toEqual([]);
    expect(await t.engine.listRuns({ tenantID: A })).toHaveLength(1);
  });

  describe("system runs (BL 14.19)", () => {
    const perTenant = createStep(
      "touch",
      async (_: null, ctx) => new StepResponse(ctx.run.tenantID),
    );
    const child = createWorkflow<null>("purge-tenant")
      .step(perTenant, () => null)
      .returns(({ touch }) => touch);
    const fanOut = createStep("fan-out", async (tenants: string[], ctx) => {
      const ids: string[] = [];
      for (const ten of tenants) ids.push(await ctx.startChild(child, null, ten));
      return new StepResponse(ids);
    });
    const sweep = createWorkflow<string[]>("retention-sweep")
      .step(fanOut, ({ input }) => input)
      .returns(({ "fan-out": ids }) => ids);

    it("has no tenant, is visible only to system scope, and fans out one child per tenant", async () => {
      const t = setup([sweep, child]);
      const { runId } = await t.engine.startSystem(sweep, [A, B], { runId: "sweep:2026-01-01" });
      await drain(t.engine, t.mem, t.clock);
      expect(t.run(runId)).toMatchObject({ tenantId: null, actor: "system", state: "done" });
      expect(await t.engine.getRun({ tenantID: A }, runId)).toBeNull();
      expect((await t.engine.listRuns("system")).map((r) => r.id)).toEqual([runId]);
      const childA = await t.engine.getRun({ tenantID: A }, `${runId}:${A}`);
      expect(childA?.run).toMatchObject({ parentRunId: runId, state: "done", result: A });
      expect(await t.engine.getRun({ tenantID: B }, `${runId}:${B}`)).not.toBeNull();
      expect(await t.engine.getRun("system", `${runId}:${A}`)).toBeNull();
    });

    it("refuses startChild from a tenant run", async () => {
      const t = setup([sweep, child]);
      const { runId } = await t.engine.start(sweep, [B], { tenantID: A, actor: "u" });
      await drain(t.engine, t.mem, t.clock);
      expect(t.run(runId).state).toBe("reverted");
      expect(t.step(runId, "fan-out").error).toMatch(/system run/);
    });
  });
});

describe("migration template", () => {
  it("puts runs, steps and outbox under RLS with system rows; the queue holds no tenant data", () => {
    const sql = workflowTablesSql();
    for (const t of ["workflow_runs", "workflow_steps", "workflow_outbox"]) {
      expect(sql).toContain(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`CREATE POLICY ${t}_system_rows`);
    }
    expect(sql).not.toContain("ALTER TABLE workflow_queue");
    const queue = sql.slice(sql.indexOf("CREATE TABLE workflow_queue"));
    expect(queue).not.toMatch(/jsonb|input|payload/);
  });
});
