import {
  decodeCursor,
  encodeCursor,
  fromPublicId,
  newPublicId,
  pageLimit,
  TENANT_FILTER,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";

import {
  WORKFLOW_DEFAULTS,
  type Json,
  type RunState,
  type StepKind,
  type StepState,
  type WorkflowActor,
  type WorkflowLifecycleEvent,
  type WorkflowRunDetail,
  type WorkflowRunPage,
  type WorkflowRunQuery,
  type WorkflowRunSummary,
  type WorkflowStepView,
} from "../contracts";

import { addMs, retryDelay, toMs } from "./duration";
import { errorText, publishPending, stageEvent, type Publish } from "./outbox";
import { PermanentFailure, StepResponse, type RunInfo, type StepContext } from "./step";
import type { FactValue, StepNode, Workflow, WorkflowNode } from "./workflow";

/*
 * The engine (docs/plans/workflows.md "Engine"). One per hosting service, over that service's own
 * database. Every query runs inside `withTenant` for the run's tenant (RLS ENABLE + FORCE on the
 * three tenant tables); the tenant comes from the caller's session, never from a run's input.
 *
 * One step attempt = two short transactions:
 *   A. claim   `SELECT … FOR UPDATE OF s, r SKIP LOCKED` on a due row → `running`, attempt + 1,
 *              a lease. Two instances never claim the same attempt.
 *   B. work    lock the run, re-check the claim, rebuild the accumulator from stored outputs, run
 *              the step in a SAVEPOINT (its writes + `emit()`ed events), then record the outcome
 *              and mark the next step due — all in one commit. A failure rolls back only the
 *              savepoint, so the attempt, its error and the retry time are always recorded.
 * After B commits, staged events are published (the transactional outbox).
 *
 * A worker that dies inside B leaves the row `running` with an expired lease; the sweeper puts it
 * back to `due` (or fails it, for `idempotent: false` steps). Retries back off; timers are rows
 * that wake at `due_at`; an async step waits for `completeStep` / `failStep`; a permanent failure
 * compensates the completed steps in reverse order.
 */

export interface EngineOptions {
  /** The Encore service name (logs, lifecycle events). */
  service: string;
  /** The hosting service's ORM (its own `SQLDatabase`, with the workflow migration applied). */
  orm: () => Promise<MikroORM>;
  /** Every workflow this service runs. Names must be unique. */
  workflows: readonly Workflow<never, unknown>[];
  /** Publishes one outbox event to its Encore topic (the service maps topic names to topics). */
  publish: Publish;
  /** Lifecycle events — ids and names only (log them; trace them). */
  onEvent?: (e: WorkflowLifecycleEvent) => void;
  /** A tenant's tick failed (the others continue). */
  onError?: (what: string, tenantId: string, error: unknown) => void;
  /** The clock (tests pass a fake one). */
  now?: () => Date;
  /** Override engine defaults (lease, overdue, compensation retries, retention). */
  limits?: Partial<{
    lease: number;
    overdue: number;
    compensationRetries: number;
    doneRetention: number;
    failedRetention: number;
    maxPayloadBytes: number;
  }>;
}

export interface StartOptions<I> {
  /** From the caller's session (AuthData.tenantID), never from input. */
  tenantId: string;
  actor: WorkflowActor;
  input: I;
  /**
   * Idempotent start: a second start with the same key returns the first run. Ids only
   * (`provision:scp_…`) — the key is shown in the console.
   */
  key?: string;
  /**
   * Join the caller's open transaction (inside `withTenant` for `tenantId`): the run exists only
   * if that transaction commits. Nothing is driven; call `engine.kick(tenantId, runId)` after the
   * commit (the cron picks it up within a minute otherwise).
   */
  em?: EntityManager;
}

export interface StartResult<R> {
  runId: string;
  /** False when the key matched an existing run. */
  created: boolean;
  state: RunState;
  /** The result once `done` (after the inline drive), else null. */
  result: R | null;
}

/** `{ workflow, runKey | runId, step }` or the string `workflow:wfr_…:step`. */
export type StepRef =
  | string
  | { workflow: string; step: string; runId: string }
  | { workflow: string; step: string; runKey: string };

export type CompletionOutcome =
  | "completed"
  | "failed"
  /** The step had not started waiting yet: the result is kept and applied when it does. */
  | "early"
  | "already_finished"
  | "not_reached"
  | "no_run"
  | "run_closed";

export class WorkflowNotFoundError extends Error {
  constructor() {
    super("workflow run not found");
    this.name = "WorkflowNotFoundError";
  }
}

/** The run is not in a state that allows this (`failed_precondition` at an API). */
export class WorkflowStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkflowStateError";
  }
}

interface RunRow {
  id: string;
  workflow: string;
  run_key: string;
  state: RunState;
  actor: WorkflowActor;
  input: Json;
  result: Json | null;
  error: string | null;
  failed_step: string | null;
  cancel_requested: boolean;
  created_at: Date;
  updated_at: Date;
  finished_at: Date | null;
}

interface StepRow {
  run_id: string;
  idx: number;
  step: string;
  kind: StepKind;
  state: StepState;
  attempt: number;
  compensate_attempt: number;
  output: Json | null;
  compensate_input: Json | null;
  early_result: { ok: boolean; output?: Json; reason?: string } | null;
  error: string | null;
  due_at: Date | null;
  lease_until: Date | null;
  deadline_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
}

type Claim =
  | { mode: "invoke"; runId: string; idx: number; attempt: number }
  | { mode: "compensate"; runId: string; idx: number; attempt: number };

const RUN_COLS = `id::text AS id, workflow, run_key, state, actor, input, result, error, failed_step,
  cancel_requested, created_at, updated_at, finished_at`;
const STEP_COLS = `run_id::text AS run_id, idx, step, kind, state, attempt, compensate_attempt, output,
  compensate_input, early_result, error, due_at, lease_until, deadline_at, started_at, finished_at`;

const iso = (d: Date) => d.toISOString();
/** Lost-worker recoveries of one step before it fails for good (a step that crashes its process). */
const MAX_RECOVERED_ATTEMPTS = 10;
const asDate = (v: unknown): Date | null =>
  v === null || v === undefined ? null : v instanceof Date ? v : new Date(String(v));

/** The workflow engine of one service. */
export class WorkflowEngine {
  readonly service: string;
  private readonly defs = new Map<string, Workflow<never, unknown>>();
  private readonly lim: Required<NonNullable<EngineOptions["limits"]>>;

  constructor(private readonly opts: EngineOptions) {
    this.service = opts.service;
    for (const w of opts.workflows) {
      if (this.defs.has(w.name))
        throw new Error(`workflows: ${opts.service} registers "${w.name}" twice`);
      this.defs.set(w.name, w);
    }
    const l = opts.limits ?? {};
    this.lim = {
      lease: l.lease ?? toMs(WORKFLOW_DEFAULTS.lease),
      overdue: l.overdue ?? toMs(WORKFLOW_DEFAULTS.overdue),
      compensationRetries: l.compensationRetries ?? WORKFLOW_DEFAULTS.compensationRetries,
      doneRetention: l.doneRetention ?? toMs(WORKFLOW_DEFAULTS.doneRetention),
      failedRetention: l.failedRetention ?? toMs(WORKFLOW_DEFAULTS.failedRetention),
      maxPayloadBytes: l.maxPayloadBytes ?? WORKFLOW_DEFAULTS.maxPayloadBytes,
    };
  }

  /** The registered workflows (the console's filter list). */
  workflows(): { name: string; title: string }[] {
    return [...this.defs.values()].map((w) => ({ name: w.name, title: w.title }));
  }

  private now(): Date {
    return this.opts.now ? this.opts.now() : new Date();
  }

  private def(name: string): Workflow<never, unknown> | null {
    return this.defs.get(name) ?? null;
  }

  private tenant(em: EntityManager, tenantId: string): string {
    em.setFilterParams(TENANT_FILTER, { tenantId });
    return fromPublicId("tenant", tenantId);
  }

  private emitAll(events: WorkflowLifecycleEvent[]): void {
    if (!this.opts.onEvent) return;
    for (const e of events)
      try {
        this.opts.onEvent(e);
      } catch {
        // A logging hook never breaks the engine.
      }
  }

  private async tx<T>(
    tenantId: string,
    fn: (em: EntityManager, events: WorkflowLifecycleEvent[]) => Promise<T>,
    em?: EntityManager,
  ): Promise<T> {
    const events: WorkflowLifecycleEvent[] = [];
    const out = em
      ? await fn(em, events)
      : await withTenant(await this.opts.orm(), { tenantID: tenantId }, (e) => fn(e, events));
    this.emitAll(events);
    return out;
  }

  /* ---- starting ------------------------------------------------------------------------------ */

  /**
   * Start a run (idempotent on `key`). Without `em` it commits, then drives the run inline until
   * it waits, sleeps, backs off or ends — so a short workflow's result comes back at once.
   */
  async start<I, R>(wf: Workflow<I, R>, o: StartOptions<I>): Promise<StartResult<R>> {
    const def = this.def(wf.name);
    if (!def || def !== (wf as unknown as Workflow<never, unknown>))
      throw new Error(`workflows: "${wf.name}" is not registered with the ${this.service} engine`);
    const input = this.json(o.input, "input");
    const key = o.key ?? null;
    if (key !== null && (key.length === 0 || key.length > 200))
      throw new Error("workflows: a run key is 1–200 characters");
    const started = await this.tx(
      o.tenantId,
      async (em, events) => {
        const t = this.tenant(em, o.tenantId);
        const now = this.now();
        await em.execute(
          `INSERT INTO workflow_tenants (tenant_id, first_seen_at) VALUES (?::uuid, ?::timestamptz)
           ON CONFLICT (tenant_id) DO NOTHING`,
          [t, iso(now)],
        );
        const runId = newPublicId("workflowRun");
        const inserted = await em.execute<{ id: string }[]>(
          `INSERT INTO workflow_runs (id, tenant_id, workflow, run_key, state, actor, input, created_at, updated_at)
           VALUES (?::uuid, ?::uuid, ?, ?, 'running', ?::jsonb, ?::jsonb, ?::timestamptz, ?::timestamptz)
           ON CONFLICT (tenant_id, workflow, run_key) DO NOTHING RETURNING id::text AS id`,
          [
            fromPublicId("workflowRun", runId),
            t,
            def.name,
            key ?? runId,
            JSON.stringify({ userId: o.actor.userId, name: o.actor.name.slice(0, 120) }),
            input,
            iso(now),
            iso(now),
          ],
        );
        if (inserted.length === 0) {
          const [run] = await em.execute<RunRow[]>(
            `SELECT ${RUN_COLS} FROM workflow_runs WHERE tenant_id = ?::uuid AND workflow = ? AND run_key = ?`,
            [t, def.name, key],
          );
          if (!run) throw new Error("workflows: run key conflict without a run");
          return { runId: toPublicId("workflowRun", run.id), created: false };
        }
        events.push(this.event("run.started", o.tenantId, def.name, runId));
        const run = await this.lockRun(em, t, runId);
        await this.advance(em, events, o.tenantId, run, def, -1);
        return { runId, created: true };
      },
      o.em,
    );
    if (!o.em && started.created) await this.drive(o.tenantId, started.runId);
    const view = o.em
      ? { state: "running" as RunState, result: null }
      : await this.tx(o.tenantId, async (em) => {
          const t = this.tenant(em, o.tenantId);
          const [r] = await em.execute<{ state: RunState; result: Json | null }[]>(
            `SELECT state, result FROM workflow_runs WHERE tenant_id = ?::uuid AND id = ?::uuid`,
            [t, fromPublicId("workflowRun", started.runId)],
          );
          return r ?? { state: "running" as RunState, result: null };
        });
    return {
      runId: started.runId,
      created: started.created,
      state: view.state,
      result: view.state === "done" ? (view.result as R) : null,
    };
  }

  /* ---- driving ------------------------------------------------------------------------------- */

  /**
   * Run what is due now for one run (or a whole tenant), up to a budget, then publish the outbox.
   * Best effort: an error is reported and left to the cron.
   */
  async drive(
    tenantId: string,
    runId?: string,
    budget: { steps?: number; ms?: number } = {},
  ): Promise<number> {
    const maxSteps = budget.steps ?? 25;
    const until = Date.now() + (budget.ms ?? 20_000);
    let n = 0;
    try {
      while (n < maxSteps && Date.now() < until) {
        if (!(await this.processOne(tenantId, runId))) break;
        n++;
      }
    } catch (e) {
      this.opts.onError?.("drive", tenantId, e);
    }
    await this.flush(tenantId);
    return n;
  }

  /** After a commit that started or completed runs inside the caller's transaction. */
  async kick(tenantId: string, runIds: readonly (string | null | undefined)[] = []): Promise<void> {
    const ids = [...new Set(runIds.filter((x): x is string => !!x))];
    if (ids.length === 0) await this.drive(tenantId);
    for (const id of ids) await this.drive(tenantId, id);
  }

  /** Publish the tenant's pending outbox events (best effort; the cron retries). */
  async flush(tenantId: string): Promise<number> {
    try {
      return (
        await this.tx(tenantId, (em) => publishPending(em, tenantId, this.opts.publish, this.now()))
      ).published;
    } catch (e) {
      this.opts.onError?.("outbox", tenantId, e);
      return 0;
    }
  }

  /**
   * The cron's body: for every tenant with workflow rows — sweep lost workers, run what is due
   * (retries, timers, async deadlines), publish the outbox, delete runs past retention. One
   * tenant failing never stops the others.
   */
  async tick(budget: { ms?: number; stepsPerTenant?: number } = {}): Promise<{
    tenants: number;
    steps: number;
    recovered: number;
    published: number;
    purged: number;
  }> {
    const until = Date.now() + (budget.ms ?? 50_000);
    const out = { tenants: 0, steps: 0, recovered: 0, published: 0, purged: 0 };
    for (const tenantId of await this.knownTenants()) {
      if (Date.now() >= until) break;
      try {
        out.recovered += await this.sweep(tenantId);
        let n = 0;
        while (n < (budget.stepsPerTenant ?? 200) && Date.now() < until) {
          if (!(await this.processOne(tenantId))) break;
          n++;
        }
        out.steps += n;
        out.published += await this.flush(tenantId);
        out.purged += await this.purge(tenantId);
        out.tenants++;
      } catch (e) {
        this.opts.onError?.("tick", tenantId, e);
      }
    }
    return out;
  }

  /** Every tenant this service has run a workflow (or staged an outbox event) for. */
  async knownTenants(): Promise<string[]> {
    const rows = await withGlobal(await this.opts.orm(), (em) =>
      em.execute<{ tenant_id: string }[]>(
        `SELECT tenant_id::text AS tenant_id FROM workflow_tenants ORDER BY first_seen_at`,
      ),
    );
    return rows.map((r) => toPublicId("tenant", r.tenant_id));
  }

  /** Record a tenant for the cron (an outbox write outside a workflow). Inside `withTenant`. */
  async rememberTenant(em: EntityManager, tenantId: string): Promise<void> {
    await em.execute(
      `INSERT INTO workflow_tenants (tenant_id, first_seen_at) VALUES (?::uuid, ?::timestamptz)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [fromPublicId("tenant", tenantId), iso(this.now())],
    );
  }

  /**
   * Stage an event in the outbox from any transaction of the hosting service (inside `withTenant`
   * for `tenantId`); `flush` / the cron publish it after the commit.
   */
  async stage(em: EntityManager, tenantId: string, topic: string, payload: Json): Promise<void> {
    await this.rememberTenant(em, tenantId);
    await stageEvent(em, tenantId, topic, payload, { now: this.now() });
  }

  /** One unit of work: a claim + its attempt, a timer wake-up or an async deadline. */
  async processOne(tenantId: string, runId?: string): Promise<boolean> {
    const claim = await this.tx(tenantId, async (em, events) => {
      const t = this.tenant(em, tenantId);
      const now = this.now();
      const [row] = await em.execute<
        (StepRow & { workflow: string; run_state: RunState; cancel_requested: boolean })[]
      >(
        `SELECT s.run_id::text AS run_id, s.idx, s.step, s.kind, s.state, s.attempt, s.compensate_attempt,
                s.deadline_at, r.workflow, r.state AS run_state, r.cancel_requested
           FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
          WHERE s.tenant_id = ?::uuid AND r.tenant_id = ?::uuid
            AND s.state IN ('due', 'compensate_due', 'waiting') AND s.due_at <= ?::timestamptz
            ${runId ? "AND s.run_id = ?::uuid" : ""}
          ORDER BY s.due_at, s.run_id, s.idx
          LIMIT 1
          FOR UPDATE OF s, r SKIP LOCKED`,
        runId ? [t, t, iso(now), fromPublicId("workflowRun", runId)] : [t, t, iso(now)],
      );
      if (!row) return null;
      const pubRunId = toPublicId("workflowRun", row.run_id);
      const def = this.def(row.workflow);
      const run = await this.lockRun(em, t, pubRunId);
      if (!def) {
        await this.setStep(em, t, row.run_id, row.idx, {
          state: "failed",
          error: `workflow "${row.workflow}" is not defined in ${this.service}`,
          finished_at: now,
        });
        await this.finish(em, events, tenantId, run, "failed", null, {
          error: `workflow "${row.workflow}" is not defined in ${this.service}`,
          failedStep: row.step,
        });
        return "handled" as const;
      }
      const node = def.nodes[row.idx];
      if (!node) {
        await this.finish(em, events, tenantId, run, "failed", null, {
          error: `step ${row.idx} ("${row.step}") no longer exists in "${def.name}"`,
          failedStep: row.step,
        });
        return "handled" as const;
      }
      if (row.state === "waiting") {
        if (node.kind === "sleep") {
          await this.setStep(em, t, row.run_id, row.idx, {
            state: "done",
            finished_at: now,
            due_at: null,
          });
          if (run.cancel_requested)
            await this.beginCompensation(em, events, tenantId, run, def, true);
          else await this.advance(em, events, tenantId, run, def, row.idx);
        } else {
          await this.stepFailed(
            em,
            events,
            tenantId,
            run,
            def,
            node,
            row,
            "timed out waiting for completion",
            true,
          );
        }
        return "handled" as const;
      }
      if (row.state === "compensate_due") {
        const attempt = row.compensate_attempt + 1;
        await this.setStep(em, t, row.run_id, row.idx, {
          state: "compensating",
          compensate_attempt: attempt,
          lease_until: addMs(now, this.lim.lease),
          due_at: null,
        });
        return { mode: "compensate", runId: pubRunId, idx: row.idx, attempt } satisfies Claim;
      }
      // state = due
      if (row.run_state !== "running" && row.run_state !== "waiting") {
        await this.setStep(em, t, row.run_id, row.idx, {
          state: "cancelled",
          due_at: null,
          finished_at: now,
        });
        return "handled" as const;
      }
      const deadline = asDate(row.deadline_at);
      if (deadline && now > deadline) {
        await this.stepFailed(em, events, tenantId, run, def, node, row, "timed out", true);
        return "handled" as const;
      }
      const attempt = row.attempt + 1;
      const timeout = node.kind === "step" ? node.step.options.timeout : undefined;
      await em.execute(
        `UPDATE workflow_steps
            SET state = 'running', attempt = ?, lease_until = ?::timestamptz, due_at = NULL,
                started_at = COALESCE(started_at, ?::timestamptz),
                deadline_at = COALESCE(deadline_at, ?::timestamptz), updated_at = ?::timestamptz
          WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND idx = ?`,
        [
          attempt,
          iso(addMs(now, this.lim.lease)),
          iso(now),
          timeout !== undefined ? iso(addMs(now, toMs(timeout))) : null,
          iso(now),
          t,
          row.run_id,
          row.idx,
        ],
      );
      if (run.state !== "running") await this.setRun(em, t, run.id, { state: "running" });
      return { mode: "invoke", runId: pubRunId, idx: row.idx, attempt } satisfies Claim;
    });
    if (!claim) return false;
    if (claim === "handled") return true;
    if (claim.mode === "invoke") await this.invoke(tenantId, claim);
    else await this.compensate(tenantId, claim);
    return true;
  }

  /* ---- phase B: an attempt ------------------------------------------------------------------- */

  private async invoke(tenantId: string, c: Claim): Promise<void> {
    await this.tx(tenantId, async (em, events) => {
      const t = this.tenant(em, tenantId);
      const run = await this.lockRun(em, t, c.runId);
      const row = await this.lockStep(em, t, run.id, c.idx);
      if (!row || row.state !== "running" || row.attempt !== c.attempt) return; // the sweeper took it back
      const def = this.def(run.workflow);
      const node = def?.nodes[c.idx];
      if (!def || !node || node.kind !== "step") return;
      const now = this.now();
      const acc = await this.accumulator(em, t, run, def);
      let input: unknown;
      try {
        input = node.map(acc);
      } catch (e) {
        await this.stepFailed(
          em,
          events,
          tenantId,
          run,
          def,
          node,
          row,
          `mapping failed: ${errorText(e)}`,
          true,
        );
        return;
      }
      let res: StepResponse<unknown, unknown>;
      try {
        res = await em.transactional(async (inner) => {
          inner.setFilterParams(TENANT_FILTER, { tenantId });
          const out = await node.step.invoke(
            input,
            this.ctx(inner, tenantId, run, def, node, c.attempt, now),
          );
          const r = out instanceof StepResponse ? out : new StepResponse(out);
          // Checked inside the savepoint so an oversized output rolls the step's writes back too.
          this.json(r.output ?? null, `output of "${node.name}"`);
          this.json(r.compensateInput ?? null, `compensate input of "${node.name}"`);
          return r;
        });
      } catch (e) {
        await this.stepFailed(
          em,
          events,
          tenantId,
          run,
          def,
          node,
          row,
          errorText(e),
          e instanceof PermanentFailure || e instanceof PayloadError,
          c.attempt,
        );
        return;
      }
      if (res.skipped) {
        await this.setStep(em, t, run.id, c.idx, {
          state: "skipped",
          lease_until: null,
          finished_at: now,
          error: null,
        });
        events.push(
          this.event("step.succeeded", tenantId, def.name, c.runId, node.name, c.attempt),
        );
        return this.afterSuccess(em, events, tenantId, run, def, c.idx);
      }
      const output = JSON.stringify(res.output ?? null);
      const compensateInput = JSON.stringify(res.compensateInput ?? null);
      if (node.step.options.async && !res.completesNow) {
        const early = row.early_result;
        if (early && !early.ok) {
          await this.setStepJson(em, t, run.id, c.idx, { compensate_input: compensateInput });
          await this.stepFailed(
            em,
            events,
            tenantId,
            run,
            def,
            node,
            row,
            early.reason ?? "failed",
            true,
          );
          return;
        }
        if (early?.ok) {
          await this.setStepJson(em, t, run.id, c.idx, {
            output: JSON.stringify(early.output ?? null),
            compensate_input: compensateInput,
          });
          await this.setStep(em, t, run.id, c.idx, {
            state: "done",
            lease_until: null,
            finished_at: now,
            error: null,
          });
          events.push(
            this.event("step.succeeded", tenantId, def.name, c.runId, node.name, c.attempt),
          );
          return this.afterSuccess(em, events, tenantId, run, def, c.idx);
        }
        await this.setStepJson(em, t, run.id, c.idx, { output, compensate_input: compensateInput });
        await this.setStep(em, t, run.id, c.idx, {
          state: "waiting",
          lease_until: null,
          error: null,
          // An async step's deadline is its wake-up; without a timeout it waits for completion only.
          due_at: asDate(row.deadline_at),
        });
        await this.setRun(em, t, run.id, { state: "waiting" });
        return;
      }
      await this.setStepJson(em, t, run.id, c.idx, { output, compensate_input: compensateInput });
      await this.setStep(em, t, run.id, c.idx, {
        state: "done",
        lease_until: null,
        finished_at: now,
        error: null,
      });
      events.push(this.event("step.succeeded", tenantId, def.name, c.runId, node.name, c.attempt));
      await this.afterSuccess(em, events, tenantId, run, def, c.idx);
    });
  }

  private async afterSuccess(
    em: EntityManager,
    events: WorkflowLifecycleEvent[],
    tenantId: string,
    run: RunRow,
    def: Workflow<never, unknown>,
    idx: number,
  ): Promise<void> {
    if (run.cancel_requested) await this.beginCompensation(em, events, tenantId, run, def, true);
    else await this.advance(em, events, tenantId, run, def, idx);
  }

  private async compensate(tenantId: string, c: Claim): Promise<void> {
    await this.tx(tenantId, async (em, events) => {
      const t = this.tenant(em, tenantId);
      const run = await this.lockRun(em, t, c.runId);
      const row = await this.lockStep(em, t, run.id, c.idx);
      if (!row || row.state !== "compensating" || row.compensate_attempt !== c.attempt) return;
      const def = this.def(run.workflow);
      const node = def?.nodes[c.idx];
      if (!def || !node || node.kind !== "step" || !node.step.compensate) return;
      const now = this.now();
      try {
        await em.transactional(async (inner) => {
          inner.setFilterParams(TENANT_FILTER, { tenantId });
          await node.step.compensate!(
            row.compensate_input as never,
            this.ctx(inner, tenantId, run, def, node, c.attempt, now),
          );
        });
      } catch (e) {
        const msg = errorText(e);
        if (c.attempt <= this.lim.compensationRetries) {
          await this.setStep(em, t, run.id, c.idx, {
            state: "compensate_due",
            lease_until: null,
            error: `compensation: ${msg}`,
            due_at: addMs(
              now,
              retryDelay(c.attempt, {
                interval: node.step.options.retryInterval ?? WORKFLOW_DEFAULTS.retryInterval,
                backoff: "exponential",
                max: node.step.options.maxRetryInterval ?? WORKFLOW_DEFAULTS.maxRetryInterval,
              }),
            ),
          });
          events.push(
            this.event("step.retrying", tenantId, def.name, c.runId, node.name, c.attempt, msg),
          );
          return;
        }
        await this.setStep(em, t, run.id, c.idx, {
          state: "compensation_failed",
          lease_until: null,
          error: `compensation: ${msg}`,
          finished_at: now,
        });
        events.push(
          this.event(
            "step.compensation_failed",
            tenantId,
            def.name,
            c.runId,
            node.name,
            c.attempt,
            msg,
          ),
        );
        await this.finish(em, events, tenantId, run, "failed", null, {
          error: `could not undo "${node.name}": ${msg}`,
          failedStep: run.failed_step ?? node.name,
        });
        return;
      }
      await this.setStep(em, t, run.id, c.idx, {
        state: "compensated",
        lease_until: null,
        finished_at: now,
      });
      events.push(
        this.event("step.compensated", tenantId, def.name, c.runId, node.name, c.attempt),
      );
      await this.nextCompensation(em, events, tenantId, run, def, c.idx);
    });
  }

  private ctx(
    em: EntityManager,
    tenantId: string,
    run: RunRow,
    def: Workflow<never, unknown>,
    node: StepNode,
    attempt: number,
    now: Date,
  ): StepContext {
    const runId = toPublicId("workflowRun", run.id);
    const info: RunInfo = {
      id: runId,
      workflow: def.name,
      tenantId,
      actor: run.actor,
      key: run.run_key,
    };
    return {
      tx: em,
      run: info,
      attempt,
      now,
      key: `${def.name}:${runId}:${node.name}`,
      emit: (topic, payload) => stageEvent(em, tenantId, topic, payload, { runId, now }),
    };
  }

  /* ---- transitions --------------------------------------------------------------------------- */

  /** Mark the nodes after `fromIdx` due / skipped / sleeping, or finish the run. */
  private async advance(
    em: EntityManager,
    events: WorkflowLifecycleEvent[],
    tenantId: string,
    run: RunRow,
    def: Workflow<never, unknown>,
    fromIdx: number,
  ): Promise<void> {
    const t = fromPublicId("tenant", tenantId);
    const now = this.now();
    const acc = await this.accumulator(em, t, run, def);
    for (let idx = fromIdx + 1; idx < def.nodes.length; idx++) {
      const node = def.nodes[idx]!;
      let runIt: boolean;
      try {
        runIt = node.when ? node.when(acc) : true;
      } catch (e) {
        await this.insertStep(
          em,
          t,
          run.id,
          idx,
          node,
          "failed",
          null,
          now,
          `condition failed: ${errorText(e)}`,
        );
        await this.setRun(em, t, run.id, {
          failed_step: node.name,
          error: `condition failed: ${errorText(e)}`,
        });
        events.push(
          this.event(
            "step.failed",
            tenantId,
            def.name,
            toPublicId("workflowRun", run.id),
            node.name,
          ),
        );
        return this.beginCompensation(em, events, tenantId, run, def, false);
      }
      if (!runIt) {
        await this.insertStep(em, t, run.id, idx, node, "skipped", null, now);
        continue;
      }
      if (node.kind === "sleep") {
        let ms: number;
        try {
          ms = node.duration(acc);
        } catch (e) {
          await this.insertStep(
            em,
            t,
            run.id,
            idx,
            node,
            "failed",
            null,
            now,
            `timer failed: ${errorText(e)}`,
          );
          await this.setRun(em, t, run.id, {
            failed_step: node.name,
            error: `timer failed: ${errorText(e)}`,
          });
          return this.beginCompensation(em, events, tenantId, run, def, false);
        }
        await this.insertStep(em, t, run.id, idx, node, "waiting", addMs(now, ms), now);
        await this.setRun(em, t, run.id, { state: "waiting" });
        return;
      }
      await this.insertStep(em, t, run.id, idx, node, "due", now, now);
      await this.setRun(em, t, run.id, { state: "running" });
      return;
    }
    let result: Json = null;
    if (def.returns)
      try {
        result = this.parse(this.json(def.returns(acc) ?? null, "result"));
      } catch (e) {
        await this.setRun(em, t, run.id, { error: `result failed: ${errorText(e)}` });
        return this.beginCompensation(em, events, tenantId, run, def, false);
      }
    await this.finish(em, events, tenantId, run, "done", result);
  }

  /** A failed attempt: retry with backoff, continue past it, or compensate. */
  private async stepFailed(
    em: EntityManager,
    events: WorkflowLifecycleEvent[],
    tenantId: string,
    run: RunRow,
    def: Workflow<never, unknown>,
    node: WorkflowNode,
    row: Pick<StepRow, "idx" | "attempt" | "deadline_at">,
    message: string,
    permanentIn: boolean,
    attemptIn?: number,
  ): Promise<void> {
    const t = fromPublicId("tenant", tenantId);
    const now = this.now();
    const runId = toPublicId("workflowRun", run.id);
    const attempt = attemptIn ?? row.attempt;
    const opts = node.kind === "step" ? node.step.options : {};
    let permanent = permanentIn || attempt > (opts.maxRetries ?? 0);
    if (!permanent) {
      const at = addMs(
        now,
        retryDelay(attempt, {
          interval: opts.retryInterval ?? WORKFLOW_DEFAULTS.retryInterval,
          backoff: opts.backoff ?? "exponential",
          max: opts.maxRetryInterval ?? WORKFLOW_DEFAULTS.maxRetryInterval,
        }),
      );
      const deadline = asDate(row.deadline_at);
      if (deadline && at > deadline) permanent = true;
      else {
        await this.setStep(em, t, run.id, row.idx, {
          state: "due",
          due_at: at,
          lease_until: null,
          error: message,
        });
        events.push(
          this.event("step.retrying", tenantId, def.name, runId, node.name, attempt, message),
        );
        return;
      }
    }
    await this.setStep(em, t, run.id, row.idx, {
      state: "failed",
      lease_until: null,
      due_at: null,
      error: message,
      finished_at: now,
    });
    events.push(this.event("step.failed", tenantId, def.name, runId, node.name, attempt, message));
    if (opts.continueOnPermanentFailure && !run.cancel_requested) {
      await this.advance(em, events, tenantId, run, def, row.idx);
      return;
    }
    await this.setRun(em, t, run.id, { failed_step: node.name, error: message });
    await this.beginCompensation(em, events, tenantId, run, def, run.cancel_requested);
  }

  private async beginCompensation(
    em: EntityManager,
    events: WorkflowLifecycleEvent[],
    tenantId: string,
    run: RunRow,
    def: Workflow<never, unknown>,
    cancelled: boolean,
  ): Promise<void> {
    const t = fromPublicId("tenant", tenantId);
    await this.setRun(em, t, run.id, { state: "compensating", cancel_requested: cancelled });
    run.cancel_requested = cancelled;
    await this.nextCompensation(em, events, tenantId, run, def, def.nodes.length);
  }

  /** Mark the next completed step below `belowIdx` (reverse order) for compensation, or finish. */
  private async nextCompensation(
    em: EntityManager,
    events: WorkflowLifecycleEvent[],
    tenantId: string,
    run: RunRow,
    def: Workflow<never, unknown>,
    belowIdx: number,
  ): Promise<void> {
    const t = fromPublicId("tenant", tenantId);
    const done = await em.execute<{ idx: number }[]>(
      `SELECT idx FROM workflow_steps WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND idx < ?
         AND kind = 'step'
         AND (state = 'done' OR (state IN ('failed', 'cancelled') AND compensate_input IS NOT NULL))
       ORDER BY idx DESC`,
      [t, run.id, belowIdx],
    );
    for (const { idx } of done) {
      const node = def.nodes[idx];
      if (node?.kind !== "step" || !node.step.compensate || node.step.options.noCompensation)
        continue;
      await this.setStep(em, t, run.id, idx, {
        state: "compensate_due",
        due_at: this.now(),
        error: null,
      });
      return;
    }
    const [r] = await em.execute<{ cancel_requested: boolean }[]>(
      `SELECT cancel_requested FROM workflow_runs WHERE tenant_id = ?::uuid AND id = ?::uuid`,
      [t, run.id],
    );
    await this.finish(
      em,
      events,
      tenantId,
      run,
      r?.cancel_requested ? "cancelled" : "reverted",
      null,
    );
  }

  private async finish(
    em: EntityManager,
    events: WorkflowLifecycleEvent[],
    tenantId: string,
    run: RunRow,
    state: "done" | "failed" | "reverted" | "cancelled",
    result: Json,
    extra: { error?: string; failedStep?: string } = {},
  ): Promise<void> {
    const t = fromPublicId("tenant", tenantId);
    const now = this.now();
    const keep = state === "failed" ? this.lim.failedRetention : this.lim.doneRetention;
    await em.execute(
      `UPDATE workflow_runs SET state = ?, result = ?::jsonb, finished_at = ?::timestamptz,
              retain_until = ?::timestamptz, updated_at = ?::timestamptz,
              error = COALESCE(?, error), failed_step = COALESCE(?, failed_step)
        WHERE tenant_id = ?::uuid AND id = ?::uuid`,
      [
        state,
        JSON.stringify(result),
        iso(now),
        iso(addMs(now, keep)),
        iso(now),
        extra.error ?? null,
        extra.failedStep ?? null,
        t,
        run.id,
      ],
    );
    run.state = state;
    // Steps of a finished run that never started are closed so nothing picks them up.
    await em.execute(
      `UPDATE workflow_steps SET state = 'cancelled', due_at = NULL, updated_at = ?::timestamptz
        WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND state IN ('due', 'waiting')`,
      [iso(now), t, run.id],
    );
    const type =
      state === "done"
        ? "run.done"
        : state === "failed"
          ? "run.failed"
          : state === "reverted"
            ? "run.reverted"
            : "run.cancelled";
    events.push(
      this.event(
        type,
        tenantId,
        run.workflow,
        toPublicId("workflowRun", run.id),
        undefined,
        undefined,
        extra.error,
      ),
    );
  }

  /* ---- sweeper ------------------------------------------------------------------------------- */

  /**
   * Attempts whose worker stopped (lease expired, row no longer locked): back to `due`
   * (idempotent steps, attempts left) or a permanent failure; compensations back to
   * `compensate_due`. Returns the number of rows handled.
   */
  async sweep(tenantId: string): Promise<number> {
    return this.tx(tenantId, async (em, events) => {
      const t = this.tenant(em, tenantId);
      const now = this.now();
      const rows = await em.execute<(StepRow & { workflow: string })[]>(
        `SELECT s.run_id::text AS run_id, s.idx, s.step, s.kind, s.state, s.attempt, s.compensate_attempt,
                s.deadline_at, r.workflow
           FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
          WHERE s.tenant_id = ?::uuid AND r.tenant_id = ?::uuid
            AND s.state IN ('running', 'compensating') AND s.lease_until < ?::timestamptz
          ORDER BY s.lease_until LIMIT 50
          FOR UPDATE OF s, r SKIP LOCKED`,
        [t, t, iso(now)],
      );
      for (const row of rows) {
        const runId = toPublicId("workflowRun", row.run_id);
        const run = await this.lockRun(em, t, runId);
        const def = this.def(row.workflow);
        const node = def?.nodes[row.idx];
        if (!def || !node) {
          await this.finish(em, events, tenantId, run, "failed", null, {
            error: `workflow "${row.workflow}" step ${row.idx} is not defined in ${this.service}`,
            failedStep: row.step,
          });
          continue;
        }
        events.push(
          this.event("step.recovered", tenantId, def.name, runId, node.name, row.attempt),
        );
        if (row.state === "compensating") {
          if (row.compensate_attempt <= this.lim.compensationRetries)
            await this.setStep(em, t, row.run_id, row.idx, {
              state: "compensate_due",
              due_at: now,
              lease_until: null,
              error: "compensation: the worker stopped mid-attempt",
            });
          else {
            await this.setStep(em, t, row.run_id, row.idx, {
              state: "compensation_failed",
              lease_until: null,
              finished_at: now,
              error: "compensation: the worker stopped mid-attempt",
            });
            await this.finish(em, events, tenantId, run, "failed", null, {
              error: `could not undo "${node.name}": the worker stopped`,
            });
          }
          continue;
        }
        const idempotent = node.kind !== "step" || node.step.options.idempotent !== false;
        // A lost attempt never committed anything, so an idempotent step simply runs again — it
        // does not use up a retry. A step that keeps killing its worker stops after a hard cap.
        if (idempotent && row.attempt < MAX_RECOVERED_ATTEMPTS) {
          await this.setStep(em, t, row.run_id, row.idx, {
            state: "due",
            due_at: now,
            lease_until: null,
            error: "the worker stopped mid-attempt; running it again",
          });
          continue;
        }
        await this.stepFailed(
          em,
          events,
          tenantId,
          run,
          def,
          node,
          row,
          idempotent
            ? `the worker stopped mid-attempt ${row.attempt} times`
            : "the worker stopped mid-attempt (not safe to repeat)",
          true,
        );
      }
      return rows.length;
    });
  }

  /** Delete finished runs past their retention (steps cascade). */
  async purge(tenantId: string): Promise<number> {
    return this.tx(tenantId, async (em) => {
      const t = this.tenant(em, tenantId);
      const rows = await em.execute<{ id: string }[]>(
        `DELETE FROM workflow_runs WHERE tenant_id = ?::uuid AND retain_until < ?::timestamptz
         RETURNING id::text AS id`,
        [t, iso(this.now())],
      );
      return rows.length;
    });
  }

  /* ---- async completion, retry, cancel ------------------------------------------------------- */

  /** Complete an async step (a webhook, a subscriber, a person). Idempotent. */
  async completeStep(
    tenantId: string,
    ref: StepRef,
    output: Json = null,
    o: { em?: EntityManager } = {},
  ): Promise<{ outcome: CompletionOutcome; runId: string | null }> {
    return this.settle(tenantId, ref, { ok: true, output }, o.em);
  }

  /** Fail an async step permanently (the run continues or compensates per the step's options). */
  async failStep(
    tenantId: string,
    ref: StepRef,
    reason: string,
    o: { em?: EntityManager } = {},
  ): Promise<{ outcome: CompletionOutcome; runId: string | null }> {
    return this.settle(tenantId, ref, { ok: false, reason: reason.slice(0, 500) }, o.em);
  }

  private async settle(
    tenantId: string,
    ref: StepRef,
    res: { ok: boolean; output?: Json; reason?: string },
    em0?: EntityManager,
  ): Promise<{ outcome: CompletionOutcome; runId: string | null }> {
    const r = parseRef(ref);
    const def = this.def(r.workflow);
    if (!def) throw new Error(`workflows: "${r.workflow}" is not registered with ${this.service}`);
    const idx = def.nodes.findIndex((n) => n.name === r.step);
    const node = def.nodes[idx];
    if (!node || node.kind !== "step" || !node.step.options.async)
      throw new Error(`workflows: "${r.step}" is not an async step of "${def.name}"`);
    if (res.ok) this.json(res.output ?? null, `completion of "${r.step}"`);
    const out = await this.tx(
      tenantId,
      async (em, events) => {
        const t = this.tenant(em, tenantId);
        let runUuid: string | null = null;
        if ("runId" in r) runUuid = tryFromPublicId("workflowRun", r.runId);
        else {
          const [x] = await em.execute<{ id: string }[]>(
            `SELECT id::text AS id FROM workflow_runs WHERE tenant_id = ?::uuid AND workflow = ? AND run_key = ?`,
            [t, def.name, r.runKey],
          );
          runUuid = x?.id ?? null;
        }
        if (!runUuid) return { outcome: "no_run" as const, runId: null };
        const runId = toPublicId("workflowRun", runUuid);
        const run = await this.lockRun(em, t, runId).catch(() => null);
        if (!run || run.workflow !== def.name) return { outcome: "no_run" as const, runId: null };
        if (run.state !== "running" && run.state !== "waiting")
          return { outcome: "run_closed" as const, runId };
        const row = await this.lockStep(em, t, run.id, idx);
        if (!row) return { outcome: "not_reached" as const, runId };
        if (row.state === "due" || row.state === "running") {
          await this.setStepJson(em, t, run.id, idx, { early_result: JSON.stringify(res) });
          return { outcome: "early" as const, runId };
        }
        if (row.state !== "waiting") return { outcome: "already_finished" as const, runId };
        const now = this.now();
        if (!res.ok) {
          await this.stepFailed(
            em,
            events,
            tenantId,
            run,
            def,
            node,
            row,
            res.reason ?? "failed",
            true,
          );
          return { outcome: "failed" as const, runId };
        }
        await this.setStepJson(em, t, run.id, idx, { output: JSON.stringify(res.output ?? null) });
        await this.setStep(em, t, run.id, idx, {
          state: "done",
          due_at: null,
          finished_at: now,
          error: null,
        });
        events.push(
          this.event("step.succeeded", tenantId, def.name, runId, node.name, row.attempt),
        );
        await this.afterSuccess(em, events, tenantId, run, def, idx);
        return { outcome: "completed" as const, runId };
      },
      em0,
    );
    if (!em0 && out.runId && (out.outcome === "completed" || out.outcome === "failed"))
      await this.drive(tenantId, out.runId);
    return out;
  }

  /**
   * A person retries: a step backing off runs now; a run that failed to undo a step retries its
   * compensation. Throws `WorkflowStateError` when there is nothing to retry.
   */
  async retry(tenantId: string, runId: string): Promise<void> {
    await this.tx(tenantId, async (em) => {
      const t = this.tenant(em, tenantId);
      const run = await this.lockRun(em, t, runId);
      const now = this.now();
      if (run.state === "failed") {
        const n = await em.execute<{ idx: number }[]>(
          `UPDATE workflow_steps SET state = 'compensate_due', compensate_attempt = 0, due_at = ?::timestamptz,
                  finished_at = NULL, updated_at = ?::timestamptz
            WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND state = 'compensation_failed' RETURNING idx`,
          [iso(now), iso(now), t, run.id],
        );
        if (n.length === 0) throw new WorkflowStateError("this run has nothing left to retry");
        await this.setRun(em, t, run.id, {
          state: "compensating",
          finished_at: null,
          retain_until: null,
        });
        return;
      }
      if (run.state !== "running" && run.state !== "waiting" && run.state !== "compensating")
        throw new WorkflowStateError("this run has finished");
      const n = await em.execute<{ idx: number }[]>(
        `UPDATE workflow_steps SET due_at = ?::timestamptz, updated_at = ?::timestamptz
          WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND state IN ('due', 'compensate_due')
            AND due_at > ?::timestamptz RETURNING idx`,
        [iso(now), iso(now), t, run.id, iso(now)],
      );
      if (n.length === 0) throw new WorkflowStateError("no step is waiting for a retry");
    });
    await this.drive(tenantId, runId);
  }

  /**
   * Cancel an open run: the current step stops (or, while it is running, the run stops right after
   * it) and the completed steps are compensated in reverse order; the run ends `cancelled`.
   */
  async cancel(tenantId: string, runId: string, by: string): Promise<{ state: RunState }> {
    const state = await this.tx(tenantId, async (em, events) => {
      const t = this.tenant(em, tenantId);
      // A step holding the run lock is mid-attempt: answer at once rather than queue behind it.
      await em.execute(`SET LOCAL lock_timeout = '3s'`);
      let run: RunRow;
      try {
        run = await this.lockRun(em, t, runId);
      } catch (e) {
        if (e instanceof WorkflowNotFoundError) throw e;
        throw new WorkflowStateError(
          "a step of this run is working right now; try again in a moment",
        );
      }
      if (run.state !== "running" && run.state !== "waiting")
        throw new WorkflowStateError(
          run.state === "compensating"
            ? "this run is already being undone"
            : "this run has finished",
        );
      const def = this.def(run.workflow);
      const reason = `cancelled by ${by.slice(0, 120)}`;
      await this.setRun(em, t, run.id, { error: reason, cancel_requested: true });
      run.cancel_requested = true;
      if (!def) {
        await this.finish(em, events, tenantId, run, "cancelled", null);
        return "cancelled" as RunState;
      }
      const [cur] = await em.execute<StepRow[]>(
        `SELECT ${STEP_COLS} FROM workflow_steps WHERE tenant_id = ?::uuid AND run_id = ?::uuid
          ORDER BY idx DESC LIMIT 1 FOR UPDATE`,
        [t, run.id],
      );
      if (cur?.state === "running") return "running" as RunState; // stops after this attempt
      if (cur && (cur.state === "due" || cur.state === "waiting"))
        await this.setStep(em, t, run.id, cur.idx, {
          state: "cancelled",
          due_at: null,
          lease_until: null,
          finished_at: this.now(),
        });
      await this.beginCompensation(em, events, tenantId, run, def, true);
      const [after] = await em.execute<{ state: RunState }[]>(
        `SELECT state FROM workflow_runs WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [t, run.id],
      );
      return after?.state ?? "compensating";
    });
    if (state !== "compensating") return { state };
    await this.drive(tenantId, runId);
    const after = await this.tx(tenantId, async (em) => {
      const t = this.tenant(em, tenantId);
      const [r] = await em.execute<{ state: RunState }[]>(
        `SELECT state FROM workflow_runs WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [t, fromPublicId("workflowRun", runId)],
      );
      return r?.state ?? state;
    });
    return { state: after };
  }

  /**
   * Open runs of `workflow` whose completed `step` output contains `match` (JSON containment) —
   * how an event that knows only a record id ("invoice inv_… paid") finds the run waiting on it.
   */
  async findOpenRuns(
    tenantId: string,
    workflow: string,
    step: string,
    match: Record<string, Json>,
  ): Promise<string[]> {
    return this.tx(tenantId, async (em) => {
      const t = this.tenant(em, tenantId);
      const rows = await em.execute<{ id: string }[]>(
        `SELECT r.id::text AS id FROM workflow_runs r
           JOIN workflow_steps s ON s.run_id = r.id AND s.tenant_id = r.tenant_id
          WHERE r.tenant_id = ?::uuid AND r.workflow = ? AND r.state IN ('running', 'waiting')
            AND s.step = ? AND s.state = 'done' AND s.output @> ?::jsonb
          ORDER BY r.created_at LIMIT 20`,
        [t, workflow, step, JSON.stringify(match)],
      );
      return rows.map((r) => toPublicId("workflowRun", r.id));
    });
  }

  /* ---- the console's view -------------------------------------------------------------------- */

  async listRuns(tenantId: string, q: WorkflowRunQuery = {}): Promise<WorkflowRunPage> {
    const limit = pageLimit(q.limit, 25);
    return this.tx(tenantId, async (em) => {
      const t = this.tenant(em, tenantId);
      const now = this.now();
      const where: string[] = ["r.tenant_id = ?::uuid"];
      const params: unknown[] = [iso(new Date(now.getTime() - this.lim.overdue)), iso(now), t];
      if (q.state) {
        where.push("r.state = ?");
        params.push(q.state);
      }
      if (q.workflow) {
        where.push("r.workflow = ?");
        params.push(q.workflow);
      }
      if (q.attention) where.push("attention");
      const cur = q.cursor ? decodeCursor(q.cursor) : null;
      if (cur) {
        const id = tryFromPublicId("workflowRun", cur.id);
        if (!id || typeof cur.k !== "string") throw new Error("Invalid cursor");
        where.push("(r.updated_at, r.id_uuid) < (?::timestamptz, ?::uuid)");
        params.push(cur.k, id);
      }
      params.push(limit + 1);
      const rows = await em.execute<
        (RunRow & { attention: boolean; current_step: string | null })[]
      >(
        `SELECT * FROM (
           SELECT r.id::text AS id, r.id AS id_uuid, r.tenant_id, r.workflow, r.run_key, r.state, r.actor,
                  r.input, r.result, r.error, r.failed_step, r.cancel_requested, r.created_at, r.updated_at,
                  r.finished_at,
                  (r.state = 'failed' OR EXISTS (
                     SELECT 1 FROM workflow_steps s WHERE s.tenant_id = r.tenant_id AND s.run_id = r.id
                       AND ((s.state IN ('due', 'compensate_due') AND s.due_at < ?::timestamptz)
                         OR (s.state IN ('running', 'compensating') AND s.lease_until < ?::timestamptz))
                  )) AS attention,
                  (SELECT s.step FROM workflow_steps s WHERE s.tenant_id = r.tenant_id AND s.run_id = r.id
                    ORDER BY s.idx DESC LIMIT 1) AS current_step
             FROM workflow_runs r
         ) r
         WHERE ${where.join(" AND ")}
         ORDER BY r.updated_at DESC, r.id_uuid DESC
         LIMIT ?`,
        params,
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map((r) => this.summary(r, r.attention, r.current_step)),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor({
                k: iso(asDate(last.updated_at)!),
                id: toPublicId("workflowRun", last.id),
              })
            : null,
      };
    });
  }

  async getRun(tenantId: string, runId: string): Promise<WorkflowRunDetail> {
    const id = tryFromPublicId("workflowRun", runId);
    if (!id) throw new WorkflowNotFoundError();
    return this.tx(tenantId, async (em) => {
      const t = this.tenant(em, tenantId);
      const now = this.now();
      const [run] = await em.execute<RunRow[]>(
        `SELECT ${RUN_COLS} FROM workflow_runs WHERE tenant_id = ?::uuid AND id = ?::uuid`,
        [t, id],
      );
      if (!run) throw new WorkflowNotFoundError();
      const steps = await em.execute<StepRow[]>(
        `SELECT ${STEP_COLS} FROM workflow_steps WHERE tenant_id = ?::uuid AND run_id = ?::uuid ORDER BY idx`,
        [t, id],
      );
      const overdueAt = now.getTime() - this.lim.overdue;
      const attention =
        run.state === "failed" ||
        steps.some(
          (s) =>
            ((s.state === "due" || s.state === "compensate_due") &&
              (asDate(s.due_at)?.getTime() ?? Infinity) < overdueAt) ||
            ((s.state === "running" || s.state === "compensating") &&
              (asDate(s.lease_until)?.getTime() ?? Infinity) < now.getTime()),
        );
      const def = this.def(run.workflow);
      let facts: Record<string, FactValue> = {};
      if (def?.facts)
        try {
          facts = (def.facts as (i: unknown) => Record<string, FactValue>)(run.input);
        } catch {
          facts = {};
        }
      const reached = steps.length;
      const open = run.state === "running" || run.state === "waiting";
      return {
        ...this.summary(run, attention, steps.at(-1)?.step ?? null),
        steps: steps.map((s) => this.stepView(s)),
        upcoming: def ? def.nodes.slice(reached).map((n) => n.name) : [],
        facts,
        canRetry:
          (run.state === "failed" && steps.some((s) => s.state === "compensation_failed")) ||
          ((open || run.state === "compensating") &&
            steps.some(
              (s) =>
                (s.state === "due" || s.state === "compensate_due") &&
                (asDate(s.due_at)?.getTime() ?? 0) > now.getTime(),
            )),
        canCancel: open,
      };
    });
  }

  private summary(run: RunRow, attention: boolean, current: string | null): WorkflowRunSummary {
    const def = this.def(run.workflow);
    const id = toPublicId("workflowRun", run.id);
    return {
      id,
      workflow: run.workflow,
      title: def?.title ?? run.workflow,
      state: run.state,
      key: run.run_key === id ? "" : run.run_key,
      startedBy: run.actor?.name ?? "",
      currentStep: run.failed_step ?? current,
      error: run.error,
      attention,
      createdAt: iso(asDate(run.created_at)!),
      updatedAt: iso(asDate(run.updated_at)!),
      finishedAt: run.finished_at ? iso(asDate(run.finished_at)!) : null,
    };
  }

  private stepView(s: StepRow): WorkflowStepView {
    const d = (v: Date | null) => (asDate(v) ? iso(asDate(v)!) : null);
    return {
      index: s.idx,
      name: s.step,
      kind: s.kind,
      state: s.state,
      attempts: s.attempt,
      compensationAttempts: s.compensate_attempt,
      error: s.error,
      dueAt: d(s.due_at),
      startedAt: d(s.started_at),
      finishedAt: d(s.finished_at),
    };
  }

  /* ---- rows ---------------------------------------------------------------------------------- */

  private async lockRun(em: EntityManager, t: string, runId: string): Promise<RunRow> {
    const id = tryFromPublicId("workflowRun", runId);
    if (!id) throw new WorkflowNotFoundError();
    const [run] = await em.execute<RunRow[]>(
      `SELECT ${RUN_COLS} FROM workflow_runs WHERE tenant_id = ?::uuid AND id = ?::uuid FOR UPDATE`,
      [t, id],
    );
    if (!run) throw new WorkflowNotFoundError();
    return run;
  }

  private async lockStep(
    em: EntityManager,
    t: string,
    runUuid: string,
    idx: number,
  ): Promise<StepRow | null> {
    const [row] = await em.execute<StepRow[]>(
      `SELECT ${STEP_COLS} FROM workflow_steps WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND idx = ? FOR UPDATE`,
      [t, runUuid, idx],
    );
    return row ?? null;
  }

  private async accumulator(
    em: EntityManager,
    t: string,
    run: RunRow,
    def: Workflow<never, unknown>,
  ): Promise<Record<string, unknown>> {
    const rows = await em.execute<{ idx: number; state: StepState; output: Json | null }[]>(
      `SELECT idx, state, output FROM workflow_steps WHERE tenant_id = ?::uuid AND run_id = ?::uuid ORDER BY idx`,
      [t, run.id],
    );
    const acc: Record<string, unknown> = { input: run.input };
    for (const r of rows) {
      const node = def.nodes[r.idx];
      if (!node || node.kind !== "step") continue;
      const has = r.state === "done" || r.state === "compensate_due" || r.state === "compensating";
      acc[node.name] = has ? r.output : undefined;
    }
    return acc;
  }

  private async insertStep(
    em: EntityManager,
    t: string,
    runUuid: string,
    idx: number,
    node: WorkflowNode,
    state: StepState,
    dueAt: Date | null,
    now: Date,
    error: string | null = null,
  ): Promise<void> {
    const final = state === "skipped" || state === "failed";
    await em.execute(
      `INSERT INTO workflow_steps (run_id, idx, tenant_id, step, kind, state, due_at, error, started_at, finished_at, updated_at)
       VALUES (?::uuid, ?, ?::uuid, ?, ?, ?, ?::timestamptz, ?, ?::timestamptz, ?::timestamptz, ?::timestamptz)
       ON CONFLICT (run_id, idx) DO NOTHING`,
      [
        runUuid,
        idx,
        t,
        node.name,
        node.kind,
        state,
        dueAt ? iso(dueAt) : null,
        error,
        state === "waiting" ? iso(now) : null,
        final ? iso(now) : null,
        iso(now),
      ],
    );
  }

  private async setStep(
    em: EntityManager,
    t: string,
    runUuid: string,
    idx: number,
    f: Partial<{
      state: StepState;
      compensate_attempt: number;
      error: string | null;
      due_at: Date | null;
      lease_until: Date | null;
      finished_at: Date | null;
    }>,
  ): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [k, v] of Object.entries(f)) {
      sets.push(k.endsWith("_at") || k === "lease_until" ? `${k} = ?::timestamptz` : `${k} = ?`);
      params.push(v instanceof Date ? iso(v) : v);
    }
    sets.push("updated_at = ?::timestamptz");
    params.push(iso(this.now()), t, runUuid, idx);
    await em.execute(
      `UPDATE workflow_steps SET ${sets.join(", ")} WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND idx = ?`,
      params,
    );
  }

  private async setStepJson(
    em: EntityManager,
    t: string,
    runUuid: string,
    idx: number,
    f: Partial<Record<"output" | "compensate_input" | "early_result", string>>,
  ): Promise<void> {
    const keys = Object.keys(f) as (keyof typeof f)[];
    if (keys.length === 0) return;
    await em.execute(
      `UPDATE workflow_steps SET ${keys.map((k) => `${k} = ?::jsonb`).join(", ")}
        WHERE tenant_id = ?::uuid AND run_id = ?::uuid AND idx = ?`,
      [...keys.map((k) => f[k]!), t, runUuid, idx],
    );
  }

  private async setRun(
    em: EntityManager,
    t: string,
    runUuid: string,
    f: Partial<{
      state: RunState;
      error: string | null;
      failed_step: string | null;
      cancel_requested: boolean;
      finished_at: Date | null;
      retain_until: Date | null;
    }>,
  ): Promise<void> {
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [k, v] of Object.entries(f)) {
      sets.push(k === "finished_at" || k === "retain_until" ? `${k} = ?::timestamptz` : `${k} = ?`);
      params.push(v instanceof Date ? iso(v) : v);
    }
    sets.push("updated_at = ?::timestamptz");
    params.push(iso(this.now()), t, runUuid);
    await em.execute(
      `UPDATE workflow_runs SET ${sets.join(", ")} WHERE tenant_id = ?::uuid AND id = ?::uuid`,
      params,
    );
  }

  /* ---- helpers ------------------------------------------------------------------------------- */

  /** JSON text of a value, or a PayloadError (not JSON, or larger than the cap). */
  private json(v: unknown, what: string): string {
    let s: string | undefined;
    try {
      s = JSON.stringify(v ?? null);
    } catch (e) {
      throw new PayloadError(`${what} is not JSON: ${errorText(e)}`);
    }
    if (s === undefined) throw new PayloadError(`${what} is not JSON`);
    if (Buffer.byteLength(s, "utf8") > this.lim.maxPayloadBytes)
      throw new PayloadError(
        `${what} is larger than ${Math.round(this.lim.maxPayloadBytes / 1024)} KB; store a file ref instead`,
      );
    return s;
  }

  private parse(s: string): Json {
    return JSON.parse(s) as Json;
  }

  private event(
    type: WorkflowLifecycleEvent["type"],
    tenantId: string,
    workflow: string,
    runId: string,
    step?: string,
    attempt?: number,
    error?: string,
  ): WorkflowLifecycleEvent {
    return {
      type,
      service: this.service,
      tenantId,
      workflow,
      runId,
      ...(step ? { step } : {}),
      ...(attempt !== undefined ? { attempt } : {}),
      ...(error ? { error } : {}),
    };
  }
}

/** A value that can't be stored (not JSON, too large): a permanent failure, never retried. */
export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}

function parseRef(
  ref: StepRef,
):
  | { workflow: string; step: string; runId: string }
  | { workflow: string; step: string; runKey: string } {
  if (typeof ref !== "string") return ref;
  const m = /^([a-z][a-z0-9-]*):(wfr_[0-9a-z]+):([a-z][a-z0-9-]*)$/.exec(ref);
  if (!m) throw new Error("workflows: a step key is workflow:wfr_…:step");
  return { workflow: m[1]!, runId: m[2]!, step: m[3]! };
}

/** Create a service's engine. Keep one per service (module scope). */
export function createWorkflowEngine(opts: EngineOptions): WorkflowEngine {
  return new WorkflowEngine(opts);
}
