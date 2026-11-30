import { newPublicId, uuidv7 } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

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
} from "../stores/store.store";
import type { Workflow, WorkflowNode } from "./workflow";

/*
 * The engine (cbc6fc6270:docs/plans/workflows.md). Durability comes from three rules:
 *   1. A step's own writes, its step row, the next step's queue row and its emitted events commit
 *      in ONE transaction (withTenant for the run's tenant) — or not at all.
 *   2. Work is found through `workflow_queue`, claimed with a lease (`FOR UPDATE SKIP LOCKED`):
 *      a crashed worker's lease expires and the next tick re-claims it (the sweeper); `claims`
 *      counts attempts, so a step that keeps crashing still runs out of retries.
 *   3. Events go to `workflow_outbox` in that transaction and are published after commit;
 *      leftovers are retried by the tick (at-least-once; subscribers dedupe by eventId).
 * Every transaction that settles a step takes the run's row lock first (then its queue row), so
 * the siblings of a `.parallel` group, a completion from a webhook and a cancel never race.
 * Triggers: the service's literal `workflow-tick` topic (poke) and a one-minute CronJob both
 * call `engine.tickUntilIdle()`.
 */

export type RunScope = { tenantID: string } | "system";

export interface EngineOptions {
  store: WorkflowStore;
  /** Sub-workflows used by `.workflow(…)` are registered with their parent. */
  workflows: readonly Workflow<unknown, unknown>[];
  /** Publish an outbox event (the service maps topic names to its literal Encore topics). */
  publish(topic: string, payload: unknown, meta: { eventId: string }): Promise<void>;
  /** Wake a tick now (publish to the service's workflow-tick topic). The cron covers a miss. */
  poke?: () => Promise<void>;
  now?: () => Date;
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

export interface StartOptions {
  tenantID: string;
  actor: string;
  runId?: string;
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

/** The key an async step is completed with; also the run id of a sub-workflow step's child. */
export const stepKey = (runId: string, step: string) => `${runId}:${step}`;

function splitKey(key: string): { runId: string; step: string } | null {
  const i = key.lastIndexOf(":");
  if (i <= 0 || i === key.length - 1) return null;
  return { runId: key.slice(0, i), step: key.slice(i + 1) };
}

function parseKey(key: string): { runId: string; step: string } {
  const k = splitKey(key);
  if (!k) throw new Error("Bad workflow step key");
  return k;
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

/** The node indexes `[from, to)` of the `.parallel` group around `idx` (one node when alone). */
function groupRange(nodes: readonly WorkflowNode[], idx: number): [number, number] {
  const group = nodes[idx]?.group;
  if (!group) return [idx, idx + 1];
  let from = idx;
  while (from > 0 && nodes[from - 1]!.group === group) from--;
  let to = idx + 1;
  while (to < nodes.length && nodes[to]!.group === group) to++;
  return [from, to];
}

export function createEngine(o: EngineOptions) {
  const now = o.now ?? (() => new Date());
  const leaseMs = o.leaseMs ?? 300_000;
  const registry = new Map<string, Workflow<unknown, unknown>>();

  function registerChildren(w: Workflow<unknown, unknown>) {
    for (const n of w.nodes) {
      if (!n.child) continue;
      const known = registry.get(n.child.name);
      if (known === n.child) continue;
      if (known) throw new Error(`Workflow "${n.child.name}" registered twice`);
      registry.set(n.child.name, n.child);
      registerChildren(n.child);
    }
  }
  const listed = new Set<string>();
  for (const w of o.workflows) {
    const known = registry.get(w.name);
    if (listed.has(w.name) || (known && known !== w))
      throw new Error(`Workflow "${w.name}" registered twice`);
    listed.add(w.name);
    registry.set(w.name, w);
    registerChildren(w);
  }

  function wfOf(name: string): Workflow<unknown, unknown> {
    const w = registry.get(name);
    if (!w) throw new PermanentFailure(`Workflow "${name}" is not registered with this engine`);
    w.seal(); // hooks are fixed from the first run on
    return w;
  }

  function acc(run: RunRow, steps: readonly StepRow[]): Record<string, unknown> {
    const a: Record<string, unknown> = { input: run.input };
    for (const s of steps) if (s.state === "done" || s.state === "skipped") a[s.step] = s.output;
    return a;
  }

  const poke = async () => {
    await o.poke?.().catch(() => undefined); // the cron tick covers a lost poke
  };

  /** Ends a run. A sub-workflow's end wakes the parent step that is waiting for it. */
  async function settle(
    tx: StoreTx,
    run: RunRow,
    patch: Partial<Pick<RunRow, "state" | "result" | "error">>,
  ) {
    const t = now();
    await tx.updateRun(run.id, { ...patch, updatedAt: t });
    const key = run.parentRunId ? splitKey(run.id) : null;
    if (!key || key.runId !== run.parentRunId) return; // a fan-out child: nobody waits for it
    const waiting = (await tx.getSteps(key.runId)).find((s) => s.step === key.step);
    if (waiting?.state !== "waiting") return;
    await tx.putQueue({
      runId: key.runId,
      step: key.step,
      kind: "wait",
      tenantId: run.tenantId,
      dueAt: t,
      leaseUntil: null,
      claims: 0,
    });
  }

  /** Queue node `idx` (with its `.parallel` siblings), or finish the run when there is none. */
  async function schedule(
    tx: StoreTx,
    run: RunRow,
    wf: Workflow<unknown, unknown>,
    idx: number,
  ): Promise<void> {
    const t = now();
    const a = acc(run, await tx.getSteps(run.id));
    if (!wf.nodes[idx]) {
      await settle(tx, run, { state: "done", result: toJson(wf.result(a), "result") });
      return;
    }
    const [from, to] = groupRange(wf.nodes, idx);
    let queued = 0;
    let immediate = false;
    for (let i = from; i < to; i++) {
      const node = wf.nodes[i]!;
      const row: StepRow = {
        runId: run.id,
        tenantId: run.tenantId,
        step: node.name,
        idx: i,
        state: "due",
        attempt: 0,
        output: null,
        compensateInput: null,
        error: null,
        updatedAt: t,
      };
      if (node.when && !node.when(a)) {
        // a branch not taken: record it as skipped
        await tx.upsertStep({ ...row, state: "skipped" });
        continue;
      }
      const delay = node.delay ? toMs(node.delay(a)) : 0;
      await tx.upsertStep(row);
      await tx.putQueue({
        runId: run.id,
        step: node.name,
        kind: "invoke",
        tenantId: run.tenantId,
        dueAt: at(t, delay),
        leaseUntil: null,
        claims: 0,
      });
      queued++;
      if (delay <= 0) immediate = true;
    }
    if (!queued) return schedule(tx, run, wf, to); // every node skipped: straight to the next
    // A run that only has a timer ahead is waiting, not running (the stuck view skips it).
    await tx.updateRun(run.id, { state: immediate ? "running" : "waiting", updatedAt: t });
  }

  /** After node `idx` settled: move on, once every sibling of its group has settled too. */
  async function advance(tx: StoreTx, run: RunRow, wf: Workflow<unknown, unknown>, idx: number) {
    const [from, to] = groupRange(wf.nodes, idx);
    if (to - from > 1) {
      const steps = await tx.getSteps(run.id);
      for (let i = from; i < to; i++) {
        const node = wf.nodes[i]!;
        const rec = steps.find((s) => s.step === node.name);
        const settled =
          rec?.state === "done" ||
          rec?.state === "skipped" ||
          (rec?.state === "failed" && !!node.step?.options.continueOnPermanentFailure);
        if (!settled) {
          await tx.updateRun(run.id, { updatedAt: now() });
          return;
        }
      }
    }
    await schedule(tx, run, wf, to);
  }

  async function beginIn(
    tx: StoreTx,
    wf: Workflow<unknown, unknown>,
    input: unknown,
    tenantId: string | null,
    actor: string,
    runId: string | undefined,
    parentRunId: string | null,
  ): Promise<StartResult> {
    if (registry.get(wf.name) !== wf) throw new Error(`Workflow "${wf.name}" is not registered`);
    wf.seal();
    const id = runId ?? newPublicId("workflowRun");
    if (!RUN_ID.test(id)) throw new Error("Bad workflow run id");
    const t = now();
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
  }

  async function begin(
    wf: Workflow<unknown, unknown>,
    input: unknown,
    tenantId: string | null,
    actor: string,
    runId?: string,
    parentRunId: string | null = null,
  ): Promise<StartResult> {
    const res = await o.store.inTenant(tenantId, (tx) =>
      beginIn(tx, wf, input, tenantId, actor, runId, parentRunId),
    );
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
    !!node?.child || (!!node?.step?.compensate && !node.step.options.noCompensation);

  /** Queue the compensation of the latest done step, or settle the run. */
  async function compensateNext(tx: StoreTx, run: RunRow, wf: Workflow<unknown, unknown>) {
    const t = now();
    const next = (await tx.getSteps(run.id))
      .filter((s) => {
        const node = nodeOf(wf, s.step)?.node;
        // a sub-workflow still running is undone too: its child must not carry on alone
        return (
          (s.state === "done" || (s.state === "waiting" && !!node?.child)) && compensable(node)
        );
      })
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
    await settle(tx, run, { state: run.error === CANCELLED ? "cancelled" : "reverted" });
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
    await advance(tx, run, wf, idx);
  }

  /** Parks a step as `waiting` behind a wait row (an async step, or a sub-workflow's child). */
  async function park(
    tx: StoreTx,
    run: RunRow,
    q: QueueRow,
    idx: number,
    compensateInput: unknown,
    dueAt: Date,
  ) {
    const t = now();
    await tx.upsertStep({
      runId: run.id,
      tenantId: run.tenantId,
      step: q.step,
      idx,
      state: "waiting",
      attempt: q.claims,
      output: null,
      compensateInput: toJson(compensateInput, `compensate input of ${q.step}`),
      error: null,
      updatedAt: t,
    });
    await tx.deleteQueue(q);
    await tx.putQueue({ ...q, kind: "wait", dueAt, leaseUntil: null, claims: 0 });
    await tx.updateRun(run.id, { state: "waiting", updatedAt: t });
  }

  /** Runs one claimed row inside its tenant's transaction. Throws to roll the step back. */
  async function work(tx: StoreTx, q: QueueRow) {
    const run = await tx.lockRun(q.runId);
    if (!(await tx.lockQueue(q))) return; // re-claimed by another worker, or done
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
      await tx.patchStep(run.id, q.step, { state: "compensated", updatedAt: now() });
      if (node.child) {
        // cancel an open child, revert a finished one; its own compensations run on later ticks
        const child = await tx.lockRun(stepKey(run.id, q.step));
        if (child && (child.state === "done" || !TERMINAL.has(child.state))) {
          if (child.state !== "compensating")
            await beginCompensation(
              tx,
              child,
              wfOf(child.workflow),
              child.state === "done" ? `Reverted with ${run.id}` : CANCELLED,
            );
        }
      } else await node.step!.compensate!(rec?.compensateInput, ctx);
      await tx.deleteQueue(q);
      await compensateNext(tx, run, wf);
      return;
    }

    if (q.kind === "wait") {
      if (!node.child) throw new PermanentFailure(`Step ${q.step} timed out`);
      const child = await tx.getRun(stepKey(run.id, q.step));
      if (child?.state === "done")
        return finishStep(tx, run, wf, q, idx, "done", child.result, { runId: child.id });
      if (child && !TERMINAL.has(child.state)) {
        await tx.putQueue({ ...q, dueAt: FAR_FUTURE, leaseUntil: null, claims: 0 });
        return;
      }
      const why = child ? `${child.state}${child.error ? ` (${child.error})` : ""}` : "is missing";
      throw new PermanentFailure(`Sub-workflow ${q.step} ${why}`.slice(0, 2000));
    }

    const opts = node.step?.options ?? {};
    if (q.claims > maxAttempts(opts)) throw new PermanentFailure(`Step ${q.step} kept crashing`);

    if (node.child) {
      const childId = stepKey(run.id, q.step);
      const input = node.map(acc(run, steps));
      const started = await beginIn(
        tx,
        node.child,
        input,
        run.tenantId,
        run.actor,
        childId,
        run.id,
      );
      // an id that already ended (a replay) is picked up at once; otherwise the child's end wakes us
      const dueAt = TERMINAL.has(started.state) ? now() : FAR_FUTURE;
      return park(tx, run, q, idx, { runId: childId }, dueAt);
    }
    if (!node.step) return finishStep(tx, run, wf, q, idx, "done", null, null); // a timer

    const res = await node.step.invoke(node.map(acc(run, steps)), ctx);
    if (res.outcome === "fail") throw new PermanentFailure(res.reason ?? "failed");
    if (res.outcome === "skip") return finishStep(tx, run, wf, q, idx, "skipped", null, null);
    if (!opts.async)
      return finishStep(tx, run, wf, q, idx, "done", res.output, res.compensateInput);
    const deadline = opts.timeout === undefined ? FAR_FUTURE : at(now(), toMs(opts.timeout));
    await park(tx, run, q, idx, res.compensateInput, deadline);
  }

  /** Records a failure after `work` rolled back: retry with backoff, or fail and compensate. */
  async function fail(tx: StoreTx, q: QueueRow, err: unknown) {
    const run = await tx.lockRun(q.runId);
    if (!(await tx.lockQueue(q))) return;
    if (!run || TERMINAL.has(run.state)) {
      await tx.deleteQueue(q);
      return;
    }
    const wf = registry.get(run.workflow);
    wf?.seal();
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
      await settle(tx, run, { state: "failed", error: `${q.step}: ${msg}` });
      return;
    }
    if (run.state === "compensating") return; // already being undone (a late timeout)
    const idx = nodeOf(wf, q.step)?.idx;
    if (opts.continueOnPermanentFailure && idx !== undefined) return advance(tx, run, wf, idx);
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

  async function tick(limit = 20): Promise<number> {
    const rows = await o.store.claim(now(), leaseMs, limit);
    for (const q of rows) await process(q);
    return rows.length;
  }

  return {
    /** Start a run for the caller's tenant. `tenantID` / `actor` come from AuthData, never input. */
    start<I>(wf: Workflow<I, unknown>, input: I, opts: StartOptions): Promise<StartResult> {
      return begin(
        wf as unknown as Workflow<unknown, unknown>,
        input,
        opts.tenantID,
        opts.actor,
        opts.runId,
      );
    },

    /**
     * Start a run inside a transaction the caller already holds (`em` from its own withTenant for
     * `opts.tenantID`): the run exists if and only if the caller's writes commit. Nothing is
     * poked here — call `engine.poke()` after the commit (the cron tick covers a miss).
     */
    startIn<I>(
      em: EntityManager,
      wf: Workflow<I, unknown>,
      input: I,
      opts: StartOptions,
    ): Promise<StartResult> {
      return beginIn(
        o.store.inEm(em, opts.tenantID),
        wf as unknown as Workflow<unknown, unknown>,
        input,
        opts.tenantID,
        opts.actor,
        opts.runId,
        null,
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

    /** Wake a tick now (after a `startIn` commit). Never throws. */
    poke,

    /** Claims and runs due work (steps, retries, timers, timeouts, compensations, outbox). */
    tick,

    /**
     * Ticks until nothing is due or `max` rows were handled — what the service's tick
     * subscription and its one-minute cron call, so a run's steps follow each other at once.
     */
    async tickUntilIdle(max = 200): Promise<number> {
      let handled = 0;
      while (handled < max) {
        const n = await tick(Math.min(20, max - handled));
        if (!n) break;
        handled += n;
      }
      return handled;
    },

    /**
     * Runs one run's due work now, in this request, until nothing of it is due (or `max` rows):
     * a caller that started a short run (`startIn`) returns its result without waiting for a
     * tick. Work it leaves (a timer, an async step, a retry) is the tick's as usual.
     */
    async drive(runId: string, max = 20): Promise<number> {
      let handled = 0;
      while (handled < max) {
        const rows = await o.store.claim(now(), leaseMs, Math.min(10, max - handled), runId);
        if (!rows.length) break;
        for (const q of rows) await process(q);
        handled += rows.length;
      }
      return handled;
    },

    /** Completes an async step; false when it is not waiting (already completed / timed out). */
    async completeStep(key: string, output: unknown): Promise<boolean> {
      const { runId, step } = parseKey(key);
      const q = await o.store.findWait(runId, step);
      if (!q) return false;
      const ok = await o.store.inTenant(q.tenantId, async (tx) => {
        const run = await tx.lockRun(runId);
        if (!(await tx.lockQueue(q))) return false;
        const found = run && nodeOf(wfOf(run.workflow), step);
        if (!run || !found || TERMINAL.has(run.state) || run.state === "compensating") {
          await tx.deleteQueue(q);
          return false;
        }
        if (found.node.child) return false; // a sub-workflow step ends with its child, not a call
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
        const run = await tx.lockRun(runId);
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
