import type { EntityManager } from "@mikro-orm/postgresql";

import type { Duration } from "./duration";
import type { Workflow } from "./workflow";

export interface StepOptions {
  /** Retries after the first attempt before the step fails permanently (default 3). */
  maxRetries?: number;
  /** Wait before a retry (default `"30s"`). */
  retryInterval?: Duration;
  /** `exponential` (default) doubles the interval per attempt, capped at one hour. */
  backoff?: "fixed" | "exponential";
  /**
   * The step stays `waiting` after it runs until `engine.completeStep(stepKey(runId, name), output)`
   * or `failStep(…)` is called — by a webhook, a subscriber or a person.
   */
  async?: boolean;
  /** Async steps: fail (and compensate) when not completed within this time. */
  timeout?: Duration;
  /** Never compensate this step, even when it has a compensation function. */
  noCompensation?: boolean;
  /** A permanent failure skips to the next step instead of compensating the run. */
  continueOnPermanentFailure?: boolean;
}

export interface RunInfo {
  id: string;
  workflow: string;
  /** Public tenant id; null for a system run. */
  tenantID: string | null;
  actor: string;
}

export interface StepContext {
  /** The step's transaction, inside withTenant (or withSystem) for the run's tenant. */
  tx: EntityManager;
  run: RunInfo;
  /** 1 on the first attempt. */
  attempt: number;
  /** Queue an event; it is published only after this step's transaction commits. */
  emit(topic: string, payload: unknown): Promise<void>;
  /** System runs only: start (idempotently) one child run of `workflow` for `tenantID`. */
  startChild<I>(workflow: Workflow<I, unknown>, input: I, tenantID: string): Promise<string>;
}

type Outcome = "ok" | "skip" | "fail";

/** What a step returns: its output and, separately, what its compensation needs. */
export class StepResponse<O, C = O> {
  readonly compensateInput: C;

  constructor(
    readonly output: O,
    compensateInput?: C,
    /** @internal */ readonly outcome: Outcome = "ok",
    /** @internal */ readonly reason: string | null = null,
  ) {
    this.compensateInput =
      compensateInput === undefined ? (output as unknown as C) : compensateInput;
  }

  /** No retries: the step fails now and the run compensates. */
  static permanentFailure(reason: string): StepResponse<never, never> {
    return new StepResponse(null as never, null as never, "fail", reason);
  }

  /** Mark the step skipped; its output is null. */
  static skip(): StepResponse<never, never> {
    return new StepResponse(null as never, null as never, "skip");
  }
}

export interface StepDef<N extends string, I, O, C> {
  readonly name: N;
  invoke(input: I, ctx: StepContext): Promise<StepResponse<O, C>>;
  readonly compensate?: (input: C, ctx: StepContext) => Promise<void>;
  readonly options: StepOptions;
}

export const STEP_NAME = /^[a-z][a-z0-9-]{0,62}$/;

export function createStep<N extends string, I, O, C = O>(
  name: N,
  invoke: (input: I, ctx: StepContext) => Promise<StepResponse<O, C>>,
  compensate?: (input: C, ctx: StepContext) => Promise<void>,
  options: StepOptions = {},
): StepDef<N, I, O, C> {
  if (!STEP_NAME.test(name)) throw new Error(`Step name "${name}" must match ${STEP_NAME}`);
  return { name, invoke, compensate, options };
}
