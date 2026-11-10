import { uuidv7 } from "@academorix/db";

import { toMs } from "./duration";
import type { StepContext, StepOptions } from "./step";
import type {
  QueueRow,
  RunFilter,
  RunRow,
  RunState,
  StepRow,
  StoreTx,
  WorkflowStore,
} from "./store";
import type { Workflow, WorkflowNode } from "./workflow";

/*
 * The engine (docs/plans/workflows.md). Durability comes from three rules:
 *   1. A step's own writes, its step row, the next step's queue row and its emitted events commit
 *      in ONE transaction (withTenant for the run's tenant) — or not at all.
 *   2. Work is found through `workflow_queue`, claimed with a lease (`FOR UPDATE SKIP LOCKED`):
 *      a crashed worker's lease expires and the next tick re-claims it (the sweeper); `claims`
 *      counts attempts, so a step that keeps crashing still runs out of retries.
 *   3. Events go to `workflow_outbox` in that transaction and are published after commit;
 *      leftovers are retried by the tick (at-least-once; subscribers dedupe by eventId).
 * Triggers: the service's literal `workflow-tick` topic (poke) and a one-minute CronJob both
 * call `engine.tick()`.
 */

export type RunScope = { tenantID: string } | "system";

export interface EngineOptions {
  store: WorkflowStore;
  workflows: readonly Workflow<unknown, unknown>[];
  /** Publish an outbox event (the service maps topic names to its literal Encore topics). */
  publish(topic: string, payload: unknown, meta: { eventId: string }): Promise<void>;
  /** Wake a tick now (publish to the service's workflow-tick topic). The cron covers a miss. */
  poke?: () => Promise<void>;
  now?: () => Date;
  /** Mints a run id (the product's public id for a workflow run). Default: a UUIDv7. */
  newRunId?: () => string;
  /** How long a claimed row is held before another worker may take it (default 5 min). */
  leaseMs?: number;
}

export interface StartResult {
  runId: string;
  state: RunState;
  result: unknown;
  /** false when the run id already existed (idempotent start). */
  created: boolean;
}

export const OUTBOX_STEP = "~outbox";
const FAR_FUTURE = new Date("9999-12-31T00:00:00Z");
const CANCELLED = "cancelled";
const OUTPUT_CAP = 64 * 1024;
const MAX_BACKOFF = 3_600_000;
const OUTBOX_RETRY = 30_000;
const OUTBOX_BATCH = 100;
const RUN_ID = /^[A-Za-z0-9_.:-]{1,200}$/;
const TERMINAL: ReadonlySet<RunState> = new Set(["done", "failed", "reverted", "cancelled"]);

/** A failure that skips retries. */
export class PermanentFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentFailure";
  }
}

/** The key an async step is completed with. */
export const stepKey = (runId: string, step: string) => `${runId}:${step}`;

function parseKey(key: string): { runId: string; step: string } {
  const i = key.lastIndexOf(":");
  if (i <= 0 || i === key.length - 1) throw new Error("Bad workflow step key");
  return { runId: key.slice(0, i), step: key.slice(i + 1) };
}

/** JSON round-trip with a size cap: inputs, outputs and events must survive a restart. */
export function toJson(value: unknown, what: string): unknown {
  if (value === undefined) return null;
  let s: string | undefined;
  try {
    s = JSON.stringify(value);
  } catch {
    throw new PermanentFailure(`${what} is not JSON-serializable`);
  }
  if (s === undefined) throw new PermanentFailure(`${what} is not JSON-serializable`);
  if (s.length > OUTPUT_CAP) throw new PermanentFailure(`${what} is over 64 KB; store a file ref`);
  return JSON.parse(s);
}

export function backoffMs(opts: StepOptions, attempt: number): number {
  const base = toMs(opts.retryInterval ?? "30s");
  if (opts.backoff === "fixed") return base;
  return Math.min(base * 2 ** Math.max(0, attempt - 1), MAX_BACKOFF);
}

const maxAttempts = (opts: StepOptions) => (opts.maxRetries ?? 3) + 1;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 2000);
const tenantOf = (s: RunScope) => (s === "system" ? null : s.tenantID);
const at = (d: Date, ms: number) => new Date(d.getTime() + ms);

export function createEngine(o: EngineOptions) {
  const now = o.now ?? (() => new Date());
  const leaseMs = o.leaseMs ?? 300_000;
  const registry = new Map<string, Workflow<unknown, unknown>>();
  for (const w of o.workflows) {
    if (registry.has(w.name)) throw new Error(`Workflow "${w.name}" registered twice`);
    registry.set(w.name, w);
  }

  function wfOf(name: string): Workflow<unknown, unknown> {
    const w = registry.get(name);
    if (!w) throw new PermanentFailure(`Workflow "${name}" is not registered with this engine`);
    return w;
  }

  function acc(run: RunRow, steps: readonly StepRow[]): Record<string, unknown> {
    const a: Record<string, unknown> = { input: run.input };
    for (const s of steps) if (s.state === "done" || s.state === "skipped") a[s.step] = s.output;
    return a;
  }

  const poke = () => o.poke?.().catch(() => undefined); // the cron tick covers a lost poke

  /** Queue node `idx`, or finish the run when there is none. */
  async function schedule(tx: StoreTx, run: RunRow, wf: Workflow<unknown, unknown>, idx: number) {
    const t = now();
    const a = acc(run, await tx.getSteps(run.id));
    const node = wf.nodes[idx];
    if (!node) {
      await tx.updateRun(run.id, {
        state: "done",
        result: toJson(wf.result(a), "result"),
        updatedAt: t,
      });
      return;
    }
    if (node.when && !node.when(a)) {
      // a branch not taken: record it as skipped and go straight to the next node
      await tx.upsertStep({
        runId: run.id,
        tenantId: run.tenantId,
        step: node.name,
        idx,
        state: "skipped",
        attempt: 0,
        output: null,
        compensateInput: null,
        error: null,
        updatedAt: t,
      });
      return schedule(tx, run, wf, idx + 1);
    }
    const delay = node.delay ? toMs(node.delay(a)) : 0;
    await tx.upsertStep({
      runId: run.id,
      tenantId: run.tenantId,
      step: node.name,
      idx,
      state: "due",
      attempt: 0,
      output: null,
      compensateInput: null,
      error: null,
      updatedAt: t,
    });
    await tx.putQueue({
      runId: run.id,
      step: node.name,
      kind: "invoke",
      tenantId: run.tenantId,
      dueAt: at(t, delay),
      leaseUntil: null,
      claims: 0,
    });
    if (run.state !== "running") await tx.updateRun(run.id, { state: "running", updatedAt: t });
  }

  async function begin(
    wf: Workflow<unknown, unknown>,
    input: unknown,
    tenantId: string | null,
    actor: string,
    runId?: string,
    parentRunId: string | null = null,
  ): Promise<StartResult> {
    if (registry.get(wf.name) !== wf) throw new Error(`Workflow "${wf.name}" is not registered`);
    const id = runId ?? (o.newRunId ?? uuidv7)();
    if (!RUN_ID.test(id)) throw new Error("Bad workflow run id");
    const t = now();
    const res = await o.store.inTenant(tenantId, async (tx): Promise<StartResult> => {
      const run: RunRow = {
        id,
        workflow: wf.name,
        tenantId,
        parentRunId,
        actor,
        state: "running",
        input: toJson(input, "input"),
        result: null,
        error: null,
        createdAt: t,
        updatedAt: t,
      };
      if (!(await tx.insertRun(run))) {
        const existing = await tx.getRun(id);
        if (!existing || existing.workflow !== wf.name) throw new Error(`Run id "${id}" is taken`);
        return { runId: id, state: existing.state, result: existing.result, created: false };
      }
      await schedule(tx, run, wf, 0);
      return { runId: id, state: "running", result: null, created: true };
    });
    if (res.created) await poke();
    return res;
  }

  function context(tx: StoreTx, run: RunRow, attempt: number): StepContext {
    return {
      tx: tx.em,
      run: { id: run.id, workflow: run.workflow, tenantID: run.tenantId, actor: run.actor },
      attempt,
      async emit(topic, payload) {
        const t = now();
        await tx.insertOutbox({
          id: uuidv7(),
          runId: run.id,
          tenantId: run.tenantId,
          topic,
          payload: toJson(payload, `event ${topic}`),
          createdAt: t,
          publishedAt: null,
        });
        await tx.putQueue({
          runId: run.id,
          step: OUTBOX_STEP,
          kind: "outbox",
          tenantId: run.tenantId,
          dueAt: at(t, OUTBOX_RETRY),
          leaseUntil: null,
          claims: 0,
        });
      },
      async startChild(workflow, input, tenantID) {
        if (run.tenantId !== null)
          throw new Error("Only a system run starts per-tenant child runs");
        const child = workflow as unknown as Workflow<unknown, unknown>;
        const r = await begin(child, input, tenantID, "system", `${run.id}:${tenantID}`, run.id);
        return r.runId;
      },
    };
  }

  const nodeOf = (wf: Workflow<unknown, unknown>, step: string) => {
    const idx = wf.nodes.findIndex((n) => n.name === step);
    return idx < 0 ? null : { idx, node: wf.nodes[idx]! };
  };

  const compensable = (node: WorkflowNode | undefined) =>
    !!node?.step?.compensate && !node.step.options.noCompensation;

  /** Queue the compensation of the latest done step, or settle the run. */
  async function compensateNext(tx: StoreTx, run: RunRow, wf: Workflow<unknown, unknown>) {
    const t = now();
    const next = (await tx.getSteps(run.id))
      .filter((s) => s.state === "done" && compensable(nodeOf(wf, s.step)?.node))
      .sort((a, b) => b.idx - a.idx)[0];
    if (next) {
      await tx.putQueue({
        runId: run.id,
        step: next.step,
        kind: "compensate",
        tenantId: run.tenantId,
        dueAt: t,
        leaseUntil: null,
        claims: 0,
      });
      return;
    }
    await tx.updateRun(run.id, {
      state: run.error === CANCELLED ? "cancelled" : "reverted",
      updatedAt: t,
    });
  }

  async function beginCompensation(
    tx: StoreTx,
    run: RunRow,
    wf: Workflow<unknown, unknown>,
    error: string,
  ) {
    await tx.deleteRunQueue(run.id, ["invoke", "wait"]);
    await tx.updateRun(run.id, { state: "compensating", error, updatedAt: now() });
    await compensateNext(tx, { ...run, error }, wf);
  }

  async function finishStep(
    tx: StoreTx,
    run: RunRow,
    wf: Workflow<unknown, unknown>,
    q: QueueRow,
    idx: number,
    state: "done" | "skipped",
    output: unknown,
    compensateInput: unknown,
  ) {
    await tx.upsertStep({
      runId: run.id,
      tenantId: run.tenantId,
      step: q.step,
      idx,
      state,
      attempt: q.claims,
      output: toJson(output, `output of ${q.step}`),
      compensateInput: toJson(compensateInput, `compensate input of ${q.step}`),
      error: null,
      updatedAt: now(),
    });
    await tx.deleteQueue(q);
    await schedule(tx, run, wf, idx + 1);
  }

  /** Runs one claimed row inside its tenant's transaction. Throws to roll the step back. */
  async function work(tx: StoreTx, q: QueueRow) {
    if (!(await tx.lockQueue(q))) return; // re-claimed by another worker, or done
    const run = await tx.getRun(q.runId);
    const live =
      run &&
      (q.kind === "compensate"
        ? run.state === "compensating"
        : !TERMINAL.has(run.state) && run.state !== "compensating");
    if (!run || !live) {
      await tx.deleteQueue(q);
      return;
    }
    const wf = wfOf(run.workflow);
    const found = nodeOf(wf, q.step);
    if (!found) throw new PermanentFailure(`Workflow "${wf.name}" has no step "${q.step}"`);
    const { idx, node } = found;
    const steps = await tx.getSteps(run.id);
    const ctx = context(tx, run, q.claims);

    if (q.kind === "compensate") {
      const rec = steps.find((s) => s.step === q.step);
      await node.step!.compensate!(rec?.compensateInput, ctx);
      await tx.patchStep(run.id, q.step, { state: "compensated", updatedAt: now() });
      await tx.deleteQueue(q);
      await compensateNext(tx, run, wf);
      return;
    }
    if (q.kind === "wait") throw new PermanentFailure(`Step ${q.step} timed out`);

    const opts = node.step?.options ?? {};
    if (q.claims > maxAttempts(opts)) throw new PermanentFailure(`Step ${q.step} kept crashing`);
    if (!node.step) return finishStep(tx, run, wf, q, idx, "done", null, null); // a timer

    const res = await node.step.invoke(node.map(acc(run, steps)), ctx);
    if (res.outcome === "fail") throw new PermanentFailure(res.reason ?? "failed");
    if (res.outcome === "skip") return finishStep(tx, run, wf, q, idx, "skipped", null, null);
    if (!opts.async)
      return finishStep(tx, run, wf, q, idx, "done", res.output, res.compensateInput);

    const t = now();
    await tx.upsertStep({
      runId: run.id,
      tenantId: run.tenantId,
      step: q.step,
      idx,
      state: "waiting",
      attempt: q.claims,
      output: null,
      compensateInput: toJson(res.compensateInput, `compensate input of ${q.step}`),
      error: null,
      updatedAt: t,
    });
    await tx.deleteQueue(q);
    await tx.putQueue({
      ...q,
      kind: "wait",
      dueAt: opts.timeout === undefined ? FAR_FUTURE : at(t, toMs(opts.timeout)),
      leaseUntil: null,
      claims: 0,
    });
    await tx.updateRun(run.id, { state: "waiting", updatedAt: t });
  }

  /** Records a failure after `work` rolled back: retry with backoff, or fail and compensate. */
  async function fail(tx: StoreTx, q: QueueRow, err: unknown) {
    if (!(await tx.lockQueue(q))) return;
    const run = await tx.getRun(q.runId);
    if (!run || TERMINAL.has(run.state)) {
      await tx.deleteQueue(q);
      return;
    }
    const wf = registry.get(run.workflow);
    const node = wf ? nodeOf(wf, q.step)?.node : undefined;
    const opts = node?.step?.options ?? {};
    const msg = message(err);
    const t = now();
    if (!(err instanceof PermanentFailure) && node && q.claims < maxAttempts(opts)) {
      await tx.putQueue({ ...q, dueAt: at(t, backoffMs(opts, q.claims)), leaseUntil: null });
      if (q.kind !== "wait")
        await tx.patchStep(run.id, q.step, { error: msg, attempt: q.claims, updatedAt: t });
      return;
    }
    await tx.deleteQueue(q);
    await tx.patchStep(run.id, q.step, {
      state: "failed",
      error: msg,
      attempt: q.claims,
      updatedAt: t,
    });
    if (q.kind === "compensate" || !wf) {
      // A compensation that will not succeed needs a person: the run shows in the stuck view.
      await tx.updateRun(run.id, { state: "failed", error: `${q.step}: ${msg}`, updatedAt: t });
      return;
    }
    const idx = nodeOf(wf, q.step)?.idx;
    if (opts.continueOnPermanentFailure && idx !== undefined) return schedule(tx, run, wf, idx + 1);
    await beginCompensation(tx, run, wf, `${q.step}: ${msg}`);
  }

  /** Publishes a run's pending events; true when none are left. */
  async function flush(runId: string, tenantId: string | null): Promise<boolean> {
    return o.store.inTenant(tenantId, async (tx) => {
      const rows = await tx.takeOutbox(runId, OUTBOX_BATCH);
      let sent = 0;
      for (const r of rows) {
        try {
          await o.publish(r.topic, r.payload, { eventId: r.id });
        } catch {
          break;
        }
        sent++;
      }
      if (sent)
        await tx.markPublished(
          rows.slice(0, sent).map((r) => r.id),
          now(),
        );
      const drained = sent === rows.length && rows.length < OUTBOX_BATCH;
      if (drained) await tx.deleteQueue({ runId, step: OUTBOX_STEP, kind: "outbox" });
      return drained;
    });
  }

  async function process(q: QueueRow) {
    if (q.kind === "outbox") {
      if (await flush(q.runId, q.tenantId).catch(() => false)) return;
      await o.store.inTenant(q.tenantId, async (tx) => {
        if (await tx.lockQueue(q))
          await tx.putQueue({
            ...q,
            dueAt: at(now(), Math.min(OUTBOX_RETRY * q.claims, MAX_BACKOFF)),
            leaseUntil: null,
          });
      });
      return;
    }
    try {
      await o.store.inTenant(q.tenantId, (tx) => work(tx, q));
    } catch (err) {
      await o.store.inTenant(q.tenantId, (tx) => fail(tx, q, err));
    }
    await flush(q.runId, q.tenantId).catch(() => false); // leftovers: the outbox queue row
  }

  return {
    /** Start a run for the caller's tenant. `tenantID` / `actor` come from AuthData, never input. */
    start<I>(
      wf: Workflow<I, unknown>,
      input: I,
      opts: { tenantID: string; actor: string; runId?: string },
    ): Promise<StartResult> {
      return begin(
        wf as unknown as Workflow<unknown, unknown>,
        input,
        opts.tenantID,
        opts.actor,
        opts.runId,
      );
    },

    /** Start a system run (no tenant; cron sweeps, platform jobs). Fan out with ctx.startChild. */
    startSystem<I>(
      wf: Workflow<I, unknown>,
      input: I,
      opts: { runId?: string } = {},
    ): Promise<StartResult> {
      return begin(wf as unknown as Workflow<unknown, unknown>, input, null, "system", opts.runId);
    },

    /** Claims and runs due work (steps, retries, timers, timeouts, compensations, outbox). */
    async tick(limit = 20): Promise<number> {
      const rows = await o.store.claim(now(), leaseMs, limit);
      for (const q of rows) await process(q);
      return rows.length;
    },

    /** Completes an async step; false when it is not waiting (already completed / timed out). */
    async completeStep(key: string, output: unknown): Promise<boolean> {
      const { runId, step } = parseKey(key);
      const q = await o.store.findWait(runId, step);
      if (!q) return false;
      const ok = await o.store.inTenant(q.tenantId, async (tx) => {
        if (!(await tx.lockQueue(q))) return false;
        const run = await tx.getRun(runId);
        const found = run && nodeOf(wfOf(run.workflow), step);
        if (!run || !found || TERMINAL.has(run.state) || run.state === "compensating") {
          await tx.deleteQueue(q);
          return false;
        }
        const rec = (await tx.getSteps(runId)).find((s) => s.step === step);
        const comp = rec?.compensateInput ?? output;
        await finishStep(tx, run, wfOf(run.workflow), q, found.idx, "done", output, comp);
        return true;
      });
      if (ok) {
        await flush(runId, q.tenantId).catch(() => false);
        await poke();
      }
      return ok;
    },

    /** Fails an async step permanently (the run compensates). */
    async failStep(key: string, reason: string): Promise<boolean> {
      const { runId, step } = parseKey(key);
      const q = await o.store.findWait(runId, step);
      if (!q) return false;
      await o.store.inTenant(q.tenantId, (tx) => fail(tx, q, new PermanentFailure(reason)));
      await poke();
      return true;
    },

    /** Cancels an open run: compensates its done steps, then `cancelled`. */
    async cancel(runId: string, scope: RunScope): Promise<boolean> {
      const ok = await o.store.inTenant(tenantOf(scope), async (tx) => {
        const run = await tx.getRun(runId);
        if (!run || TERMINAL.has(run.state) || run.state === "compensating") return false;
        await beginCompensation(tx, run, wfOf(run.workflow), CANCELLED);
        return true;
      });
      if (ok) await poke();
      return ok;
    },

    /** Runs visible in `scope` — a tenant's own, or (operators only) system runs. */
    listRuns(scope: RunScope, filter: Partial<RunFilter> = {}): Promise<RunRow[]> {
      const limit = Math.min(Math.max(filter.limit ?? 50, 1), 100);
      return o.store.inTenant(tenantOf(scope), (tx) => tx.listRuns({ ...filter, limit }));
    },

    /** One run and its step timeline, or null when not visible in `scope`. */
    getRun(scope: RunScope, runId: string): Promise<{ run: RunRow; steps: StepRow[] } | null> {
      return o.store.inTenant(tenantOf(scope), async (tx) => {
        const run = await tx.getRun(runId);
        return run ? { run, steps: await tx.getSteps(runId) } : null;
      });
    },
  };
}

export type Engine = ReturnType<typeof createEngine>;
