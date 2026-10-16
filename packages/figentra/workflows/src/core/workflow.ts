import type { Duration } from "../contracts";

import { toMs } from "./duration";
import { assertName, type StepDefinition } from "./step";

/*
 * Workflows — an explicit, typed builder (docs/plans/workflows.md "no Proxy DSL"):
 *
 *   const wf = defineWorkflow<Input>("enrol-athlete", { title: "Enrolment" })
 *     .step(reserveSeat, ({ input }) => ({ sessionId: input.sessionId }))
 *     .sleep("cooling-off", "10m")
 *     .when(({ input }) => input.payNow, (b) =>
 *       b.step(collectPayment, ({ reserveSeat }) => ({ holdId: reserveSeat.holdId })))
 *     .returns(({ reserveSeat }) => ({ holdId: reserveSeat.holdId }));
 *
 * Each step's output joins the typed accumulator under the step's name. Mapping functions and
 * predicates are pure and synchronous: the engine calls them again whenever it rebuilds the
 * accumulator from the stored outputs (after a crash, on another instance), so they must give
 * the same answer every time (`assertPureMappers` in /testing checks it).
 *
 * Steps run one after another; a `.when` block's steps are skipped (recorded as `skipped`) when
 * its predicate is false. Parallel branches, hooks and sub-workflows are not in v1.
 */

export type Predicate<A> = (acc: A) => boolean;

export interface StepNode {
  readonly kind: "step";
  readonly name: string;
  readonly step: StepDefinition<string, unknown, unknown, unknown>;
  readonly map: (acc: Record<string, unknown>) => unknown;
  readonly when: Predicate<Record<string, unknown>> | null;
}

export interface SleepNode {
  readonly kind: "sleep";
  readonly name: string;
  readonly duration: (acc: Record<string, unknown>) => number;
  readonly when: Predicate<Record<string, unknown>> | null;
}

export type WorkflowNode = StepNode | SleepNode;

export type FactValue = string | number | boolean | null;

export interface WorkflowOptions<I> {
  /** For people, in the console's run list ("WhatsApp delivery check"). */
  title: string;
  /**
   * A redacted summary of the input for the console (ids, counts, channel names) — never a name,
   * a number, an address or anything special-category. Without it the console shows no input.
   */
  facts?: (input: I) => Record<string, FactValue>;
}

export interface Workflow<I = unknown, R = unknown> {
  readonly name: string;
  readonly title: string;
  readonly nodes: readonly WorkflowNode[];
  readonly returns: ((acc: Record<string, unknown>) => R) | null;
  readonly facts: ((input: I) => Record<string, FactValue>) | null;
  /** Phantom: the input type (`Workflow<I>` keeps it for `engine.start`; contravariant). */
  readonly __input?: (input: I) => void;
}

type Acc = Record<string, unknown>;

function and(a: Predicate<Acc> | null, b: Predicate<Acc> | null): Predicate<Acc> | null {
  if (!a) return b;
  if (!b) return a;
  return (acc) => a(acc) && b(acc);
}

export class WorkflowBuilder<I, A extends { input: I }> {
  /** @internal */
  constructor(
    private readonly name: string,
    private readonly options: WorkflowOptions<I>,
    private readonly nodes: readonly WorkflowNode[],
    private readonly guard: Predicate<Acc> | null,
  ) {}

  /** Run `step` with the input `map` builds from the accumulator. */
  step<N extends string, SI, O, C>(
    step: StepDefinition<N, SI, O, C>,
    map: (acc: A) => SI,
  ): WorkflowBuilder<I, A & { [K in N]: O }> {
    const node: StepNode = {
      kind: "step",
      name: step.name,
      step: step as unknown as StepDefinition<string, unknown, unknown, unknown>,
      map: map as unknown as (acc: Acc) => unknown,
      when: this.guard,
    };
    return new WorkflowBuilder(this.name, this.options, [...this.nodes, node], this.guard);
  }

  /** A durable timer: the run waits (no worker held) and resumes after `duration`. */
  sleep(name: string, duration: Duration | ((acc: A) => Duration)): WorkflowBuilder<I, A> {
    assertName("sleep", name);
    const d = typeof duration === "function" ? duration : () => duration;
    if (typeof duration !== "function") toMs(duration); // fail at definition, not at run time
    const node: SleepNode = {
      kind: "sleep",
      name,
      duration: (acc) => toMs((d as (acc: A) => Duration)(acc as A)),
      when: this.guard,
    };
    return new WorkflowBuilder(this.name, this.options, [...this.nodes, node], this.guard);
  }

  /** Steps that run only when `predicate` holds; their outputs are optional afterwards. */
  when<A2 extends A>(
    predicate: (acc: A) => boolean,
    block: (b: WorkflowBuilder<I, A>) => WorkflowBuilder<I, A2>,
  ): WorkflowBuilder<I, A & Partial<Omit<A2, keyof A>>> {
    const inner = block(
      new WorkflowBuilder<I, A>(
        this.name,
        this.options,
        [],
        and(this.guard, predicate as Predicate<Acc>),
      ),
    );
    return new WorkflowBuilder(
      this.name,
      this.options,
      [...this.nodes, ...inner.nodes],
      this.guard,
    );
  }

  /** Finish the definition; `map` builds the run's result from the accumulator. */
  returns<R>(map: (acc: A) => R): Workflow<I, R> {
    return this.finish(map as unknown as (acc: Acc) => R);
  }

  /** Finish the definition without a result (`null`). */
  build(): Workflow<I, null> {
    return this.finish<null>(null);
  }

  private finish<R>(returns: ((acc: Acc) => R) | null): Workflow<I, R> {
    if (this.nodes.length === 0) throw new Error(`workflows: "${this.name}" has no steps`);
    const seen = new Set<string>(["input"]);
    for (const n of this.nodes) {
      if (seen.has(n.name))
        throw new Error(`workflows: "${this.name}" uses the name "${n.name}" twice`);
      seen.add(n.name);
    }
    return Object.freeze({
      name: this.name,
      title: this.options.title,
      nodes: Object.freeze([...this.nodes]),
      returns,
      facts: this.options.facts ?? null,
    });
  }
}

/** Start a workflow definition. `name` is stored on every run: keep it stable across deploys. */
export function defineWorkflow<I>(
  name: string,
  options: WorkflowOptions<I>,
): WorkflowBuilder<I, { input: I }> {
  assertName("workflow", name);
  if (!options.title.trim()) throw new Error(`workflows: "${name}" needs a title`);
  return new WorkflowBuilder<I, { input: I }>(name, options, [], null);
}

/** Medusa's name for the same thing. */
export const createWorkflow = defineWorkflow;
