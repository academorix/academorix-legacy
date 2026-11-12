import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * What the engine needs from storage. `postgresStore` is the real one (the service's own
 * SQLDatabase via MikroORM); `memoryStore` backs unit tests and `drain()`.
 *
 * Tenant ids here are public (`ten_…`); null means a system run (BL 14.19).
 */

export type RunState =
  | "running"
  | "waiting"
  | "compensating"
  | "done"
  | "failed"
  | "reverted"
  | "cancelled";

export type StepState = "due" | "waiting" | "done" | "skipped" | "failed" | "compensated";

/** invoke = run the step · wait = an async step's deadline · compensate · outbox = publish leftovers. */
export type QueueKind = "invoke" | "wait" | "compensate" | "outbox";

export interface RunRow {
  id: string;
  workflow: string;
  tenantId: string | null;
  parentRunId: string | null;
  actor: string;
  state: RunState;
  input: unknown;
  result: unknown;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StepRow {
  runId: string;
  tenantId: string | null;
  step: string;
  idx: number;
  state: StepState;
  attempt: number;
  output: unknown;
  compensateInput: unknown;
  error: string | null;
  updatedAt: Date;
}

export interface QueueKey {
  runId: string;
  step: string;
  kind: QueueKind;
}

/** A scheduling pointer: ids and times only, no tenant data (the claimer spans tenants). */
export interface QueueRow extends QueueKey {
  tenantId: string | null;
  dueAt: Date;
  leaseUntil: Date | null;
  /** Times claimed — the attempt counter, and the token that makes a stale worker back off. */
  claims: number;
}

export interface OutboxRow {
  id: string;
  runId: string;
  tenantId: string | null;
  topic: string;
  payload: unknown;
  createdAt: Date;
  publishedAt: Date | null;
}

export interface RunFilter {
  states?: readonly RunState[];
  workflow?: string;
  /** Only runs not updated since (the console's "stuck" view). */
  updatedBefore?: Date;
  limit: number;
}

/** One transaction scoped to a tenant (or the system). Run / step / outbox rows are under RLS. */
export interface StoreTx {
  readonly em: EntityManager;
  /** false when the id exists (idempotent start). */
  insertRun(run: RunRow): Promise<boolean>;
  getRun(id: string): Promise<RunRow | null>;
  /** `getRun` that also row-locks the run: one worker at a time settles a run's steps. */
  lockRun(id: string): Promise<RunRow | null>;
  updateRun(
    id: string,
    patch: Partial<Pick<RunRow, "state" | "result" | "error" | "updatedAt">>,
  ): Promise<void>;
  /** Ordered by idx. */
  getSteps(runId: string): Promise<StepRow[]>;
  upsertStep(row: StepRow): Promise<void>;
  patchStep(
    runId: string,
    step: string,
    patch: Partial<Pick<StepRow, "state" | "error" | "attempt" | "updatedAt">>,
  ): Promise<void>;
  /** Row-locks the queue row if it still carries `claims`; false when gone or re-claimed. */
  lockQueue(q: QueueKey & { claims: number }): Promise<boolean>;
  putQueue(row: QueueRow): Promise<void>;
  deleteQueue(key: QueueKey): Promise<void>;
  deleteRunQueue(runId: string, kinds: readonly QueueKind[]): Promise<void>;
  insertOutbox(row: OutboxRow): Promise<void>;
  /** Unpublished rows of a run, locked (skip-locked), oldest first. */
  takeOutbox(runId: string, limit: number): Promise<OutboxRow[]>;
  markPublished(ids: readonly string[], at: Date): Promise<void>;
  listRuns(filter: RunFilter): Promise<RunRow[]>;
}

export interface WorkflowStore {
  /** A transaction for `tenantId` (withTenant) or, when null, for system rows (withSystem). */
  inTenant<T>(tenantId: string | null, fn: (tx: StoreTx) => Promise<T>): Promise<T>;
  /**
   * The store over a transaction the caller already holds (`em` from its own withTenant for
   * `tenantId`), so a run starts in the same commit as the caller's writes (`engine.startIn`).
   */
  inEm(em: EntityManager, tenantId: string | null): StoreTx;
  /**
   * Claims due, unleased queue rows across tenants: `claims + 1`, lease until now + leaseMs.
   * With `runId`, only that run's rows (`engine.drive`).
   */
  claim(now: Date, leaseMs: number, limit: number, runId?: string): Promise<QueueRow[]>;
  /** The wait row of an async step (to find its tenant from a webhook). */
  findWait(runId: string, step: string): Promise<QueueRow | null>;
}
