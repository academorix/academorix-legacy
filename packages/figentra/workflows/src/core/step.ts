import type { EntityManager } from "@mikro-orm/postgresql";

import type { Json, StepOptions, WorkflowActor } from "../contracts";

/*
 * Steps (Medusa's createStep / StepResponse, without the container): a named async function,
 * an optional compensation that undoes it, and retry / timeout options. The engine runs each
 * attempt in ONE transaction, inside `withTenant` for the run's tenant: the step's own writes,
 * its state row and any `emit()`ed events commit together or not at all.
 */

export interface RunInfo {
  /** `wfr_…` */
  id: string;
  workflow: string;
  /** `ten_…` — from the session that started the run, never from its input. */
  tenantId: string;
  actor: WorkflowActor;
  /** The run's key (`provision:scp_…`), or its id when the caller gave none. */
  key: string;
}

export interface StepContext {
  /** The step's transaction, already inside `withTenant` for the run's tenant. */
  tx: EntityManager;
  run: RunInfo;
  /** 1 on the first attempt. */
  attempt: number;
  /** The engine's clock (a test's fake clock). */
  now: Date;
  /** `workflow:runId:step` — what `completeStep` / `failStep` take for an async step. */
  key: string;
  /**
   * Stage an event in the transactional outbox: published only after this attempt commits, never
   * if it rolls back. At least once — subscribers dedupe (put an id in the payload).
   */
  emit(topic: string, payload: Json): Promise<void>;
}

/** What a step returns: its output and, separately, what its compensation needs. */
export class StepResponse<O, C = O> {
  readonly skipped: boolean;
  /** An async step whose outside result is already known: done now, no wait. */
  readonly completesNow: boolean;
  constructor(
    readonly output: O,
    readonly compensateInput: C = output as unknown as C,
    skipped = false,
    completesNow = false,
  ) {
    this.skipped = skipped;
    this.completesNow = completesNow;
  }

  /**
   * From an async step's invoke: the result it would wait for is already there (the invoice was
   * paid before the step began), so the step is done at once with `output`.
   */
  static completed<O, C = null>(output: O, compensateInput: C = null as C): StepResponse<O, C> {
    return new StepResponse<O, C>(output, compensateInput, false, true);
  }

  /** Mark the step skipped: no output (`undefined` downstream), nothing to compensate. */
  static skip<O = never, C = never>(): StepResponse<O, C> {
    return new StepResponse<O, C>(undefined as O, undefined as C, true);
  }

  /** Fail without retrying: the run compensates its completed steps (throws). */
  static permanentFailure(reason: string): never {
    throw new PermanentFailure(reason);
  }
}

/** A failure that is not retried. Throw it (or `StepResponse.permanentFailure`) from a step. */
export class PermanentFailure extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "PermanentFailure";
  }
}

export type StepInvoke<I, O, C> = (
  input: I,
  ctx: StepContext,
) => Promise<StepResponse<O, C> | O> | StepResponse<O, C> | O;

export type StepCompensate<C> = (compensateInput: C, ctx: StepContext) => Promise<void> | void;

export interface StepDefinition<N extends string = string, I = unknown, O = unknown, C = O> {
  readonly kind: "step";
  readonly name: N;
  readonly invoke: StepInvoke<I, O, C>;
  readonly compensate: StepCompensate<C> | null;
  readonly options: Readonly<StepOptions>;
}

const NAME = /^[a-z][a-z0-9-]{0,62}$/;

export function assertName(what: string, name: string): void {
  if (!NAME.test(name))
    throw new Error(`workflows: ${what} "${name}" must be kebab-case (a-z, 0-9, -), ≤ 63 chars`);
}

/**
 * Define a step. `compensate` gets the step's compensate input (the output unless the step
 * returned a separate one) and runs in reverse order when a later step fails or the run is
 * cancelled; it is retried like a step.
 */
export function createStep<N extends string, I, O, C = O>(
  name: N,
  invoke: StepInvoke<I, O, C>,
  compensate?: StepCompensate<C> | null,
  options: StepOptions = {},
): StepDefinition<N, I, O, C> {
  assertName("step", name);
  if (
    options.maxRetries !== undefined &&
    (!Number.isInteger(options.maxRetries) || options.maxRetries < 0)
  )
    throw new Error(`workflows: step "${name}" maxRetries must be a whole number ≥ 0`);
  return Object.freeze({
    kind: "step" as const,
    name,
    invoke,
    compensate: compensate ?? null,
    options: Object.freeze({ ...options }),
  });
}

/**
 * An async step whose output is what `completeStep(key, output)` delivers (type `O`). The invoke
 * starts the outside work and returns what its compensation needs. Curried so `O` is explicit
 * while the rest is inferred:
 *
 *   const awaitPayment = createAsyncStep<{ paidAt: string }>()("await-payment", (i: { invoiceId: string }) => i);
 */
export function createAsyncStep<O>() {
  return <N extends string, I, C = null>(
    name: N,
    invoke: (
      input: I,
      ctx: StepContext,
    ) => Promise<C | StepResponse<O, C>> | C | StepResponse<O, C>,
    compensate?: StepCompensate<C> | null,
    options: Omit<StepOptions, "async"> = {},
  ): StepDefinition<N, I, O, C> =>
    createStep<N, I, O, C>(
      name,
      async (input, ctx) => {
        const r = await invoke(input, ctx);
        // `StepResponse.completed(…)` / `.skip()` pass through; anything else is the compensate input.
        return r instanceof StepResponse ? r : new StepResponse<O, C>(null as O, r ?? (null as C));
      },
      compensate,
      { ...options, async: true },
    );
}
