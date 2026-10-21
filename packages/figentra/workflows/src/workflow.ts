import type { Duration } from "./duration";
import { STEP_NAME, type StepDef } from "./step";

/** Everything a mapping function sees: the run input plus each earlier step's output by name. */
type Acc = Record<string, unknown>;

export interface WorkflowNode {
  readonly name: string;
  /** null for a timer (`.sleep`). */
  readonly step: StepDef<string, unknown, unknown, unknown> | null;
  readonly map: (acc: Acc) => unknown;
  readonly delay?: (acc: Acc) => Duration;
  /** Pure predicate; false marks the step skipped (output null) and moves on. */
  readonly when?: (acc: Acc) => boolean;
}

export interface Workflow<I, R> {
  readonly name: string;
  readonly nodes: readonly WorkflowNode[];
  readonly result: (acc: Acc) => R;
  /** Type-only marker for the input. */
  readonly __input?: I;
}

/**
 * A typed, linear builder (no Proxy DSL): each `.step()` adds its output to the accumulator under
 * the step's name. Mapping functions must be pure and synchronous — they are re-run on every
 * attempt and after a restart.
 */
export class WorkflowBuilder<I, A extends Acc> {
  constructor(
    private readonly name: string,
    private readonly nodes: readonly WorkflowNode[],
  ) {}

  private add<B extends Acc>(node: WorkflowNode): WorkflowBuilder<I, B> {
    if (!STEP_NAME.test(node.name) || node.name === "input")
      throw new Error(`Step name "${node.name}" is not allowed`);
    if (this.nodes.some((n) => n.name === node.name))
      throw new Error(`Workflow "${this.name}" already has a step "${node.name}"`);
    return new WorkflowBuilder<I, B>(this.name, [...this.nodes, node]);
  }

  step<N extends string, SI, SO, C>(
    step: StepDef<N, SI, SO, C>,
    map: (acc: A) => SI,
    opts: { when?: (acc: A) => boolean } = {},
  ): WorkflowBuilder<I, A & { [K in N]: SO | null }> {
    return this.add({
      name: step.name,
      step: step as unknown as StepDef<string, unknown, unknown, unknown>,
      map: map as (acc: Acc) => unknown,
      when: opts.when as ((acc: Acc) => boolean) | undefined,
    });
  }

  /** A durable timer: the next step runs after `wait` ("wait 10 min, then SMS"). */
  sleep<N extends string>(
    name: N,
    wait: Duration | ((acc: A) => Duration),
  ): WorkflowBuilder<I, A & { [K in N]: null }> {
    const delay = (typeof wait === "function" ? wait : () => wait) as (acc: Acc) => Duration;
    return this.add({ name, step: null, map: () => null, delay });
  }

  returns<R>(map: (acc: A) => R): Workflow<I, R> {
    if (!this.nodes.length) throw new Error(`Workflow "${this.name}" has no steps`);
    return { name: this.name, nodes: this.nodes, result: map as (acc: Acc) => R };
  }
}

export function createWorkflow<I>(name: string): WorkflowBuilder<I, { input: I }> {
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(name))
    throw new Error(`Workflow name "${name}" is not allowed`);
  return new WorkflowBuilder<I, { input: I }>(name, []);
}
