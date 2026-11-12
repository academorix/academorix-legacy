import type { Duration } from "./duration";
import {
  createStep,
  STEP_NAME,
  type StepContext,
  type StepDef,
  type StepOptions,
  type StepResponse,
} from "./step";

/** Everything a mapping function sees: the run input plus each earlier step's output by name. */
type Acc = Record<string, unknown>;

export interface WorkflowNode {
  readonly name: string;
  /** null for a timer (`.sleep`) and for a sub-workflow (`.workflow`). */
  readonly step: StepDef<string, unknown, unknown, unknown> | null;
  readonly map: (acc: Acc) => unknown;
  readonly delay?: (acc: Acc) => Duration;
  /** Pure predicate; false marks the step skipped (output null) and moves on. */
  readonly when?: (acc: Acc) => boolean;
  /** Siblings of one `.parallel([...])` share a group: the run moves on when all have settled. */
  readonly group?: string;
  /** `.workflow(name, child, …)`: the child run this step starts and waits for. */
  readonly child?: Workflow<unknown, unknown>;
}

/** Registers one handler on a hook. Module load only: an error once a run has started. */
export type HookRegistrar<HI> = <O, C = O>(
  invoke: (input: HI, ctx: StepContext) => Promise<StepResponse<O, C>>,
  compensate?: (input: C, ctx: StepContext) => Promise<void>,
  options?: StepOptions,
) => void;

type NoHooks = Record<never, never>;

export interface Workflow<I, R, HK extends Record<string, unknown> = NoHooks> {
  readonly name: string;
  /** The steps in order, hook handlers included (fixed once `seal()` has been called). */
  readonly nodes: readonly WorkflowNode[];
  readonly result: (acc: Acc) => R;
  /** Extension points: `wf.hooks.<name>(invoke, compensate?)` adds a handler step. */
  readonly hooks: { readonly [K in keyof HK]: HookRegistrar<HK[K]> };
  /** Called by the engine before the first run: later hook registrations throw. */
  seal(): void;
  /** Type-only marker for the input. */
  readonly __input?: I;
}

interface HookSlot {
  readonly hook: string;
  readonly map: (acc: Acc) => unknown;
  readonly validate?: (output: unknown) => void;
}

type Item = WorkflowNode | HookSlot;
const isHook = (i: Item): i is HookSlot => "hook" in i;

/** A step of any shape (the input is contravariant, so `never` accepts them all). */
type AnyStep = StepDef<string, never, unknown, never>;
type InputsOf<S extends readonly AnyStep[]> = {
  [K in S[number] as K["name"]]: K extends StepDef<string, infer SI, unknown, infer _C>
    ? SI
    : never;
};
type OutputsOf<S extends readonly AnyStep[]> = {
  [K in S[number] as K["name"]]: K extends StepDef<string, infer _SI, infer SO, infer _C>
    ? SO | null
    : never;
};

/**
 * A typed builder (no Proxy DSL): each `.step()` adds its output to the accumulator under the
 * step's name. Mapping functions must be pure and synchronous — they are re-run on every attempt
 * and after a restart.
 */
export class WorkflowBuilder<I, A extends Acc, HK extends Record<string, unknown> = NoHooks> {
  constructor(
    private readonly name: string,
    private readonly items: readonly Item[],
  ) {}

  private add<B extends Acc, H extends Record<string, unknown> = HK>(
    ...items: Item[]
  ): WorkflowBuilder<I, B, H> {
    const taken = this.items.map((i) => (isHook(i) ? i.hook : i.name));
    for (const item of items) {
      const name = isHook(item) ? item.hook : item.name;
      if (!STEP_NAME.test(name) || name === "input")
        throw new Error(`Step name "${name}" is not allowed`);
      if (taken.includes(name))
        throw new Error(`Workflow "${this.name}" already has a step "${name}"`);
      taken.push(name);
    }
    return new WorkflowBuilder<I, B, H>(this.name, [...this.items, ...items]);
  }

  step<N extends string, SI, SO, C>(
    step: StepDef<N, SI, SO, C>,
    map: (acc: A) => SI,
    opts: { when?: (acc: A) => boolean } = {},
  ): WorkflowBuilder<I, A & { [K in N]: SO | null }, HK> {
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
  ): WorkflowBuilder<I, A & { [K in N]: null }, HK> {
    const delay = (typeof wait === "function" ? wait : () => wait) as (acc: Acc) => Duration;
    return this.add({ name, step: null, map: () => null, delay });
  }

  /**
   * Siblings: every step is queued at once, each with its own retries; the run moves on when all
   * of them have settled (done, skipped, or failed with `continueOnPermanentFailure`). `map`
   * returns one input per step, keyed by step name. A sibling that fails for good compensates the
   * run, its finished siblings included.
   */
  parallel<const S extends readonly AnyStep[]>(
    steps: S,
    map: (acc: A) => InputsOf<S>,
    opts: { when?: (acc: A) => boolean } = {},
  ): WorkflowBuilder<I, A & OutputsOf<S>, HK> {
    if (!steps.length) throw new Error(`Workflow "${this.name}": .parallel needs a step`);
    const group = `parallel:${steps.map((s) => s.name).join("+")}`;
    const all = map as unknown as (acc: Acc) => Record<string, unknown>;
    return this.add(
      ...steps.map((s): WorkflowNode => ({
        name: s.name,
        step: s as unknown as StepDef<string, unknown, unknown, unknown>,
        map: (acc) => all(acc)[s.name],
        when: opts.when as ((acc: Acc) => boolean) | undefined,
        group,
      })),
    );
  }

  /**
   * A sub-workflow as one step: starts a run of `child` (id `<runId>:<name>`, same tenant and
   * actor), waits for it, and takes its result as the step's output. A child that fails fails the
   * step; compensating the step cancels an open child and reverts a finished one.
   */
  workflow<N extends string, CI, CR>(
    name: N,
    child: Workflow<CI, CR>,
    map: (acc: A) => CI,
    opts: { when?: (acc: A) => boolean } = {},
  ): WorkflowBuilder<I, A & { [K in N]: CR | null }, HK> {
    if (child.name === this.name)
      throw new Error(`Workflow "${this.name}" cannot run itself as a step`);
    return this.add({
      name,
      step: null,
      map: map as (acc: Acc) => unknown,
      when: opts.when as ((acc: Acc) => boolean) | undefined,
      child: child as unknown as Workflow<unknown, unknown>,
    });
  }

  /**
   * A named extension point: a no-op until another module registers handlers with
   * `workflow.hooks.<name>(invoke, compensate?)`. Handlers run in registration order, each as its
   * own step (`<name>-1`, `<name>-2` …) with its own retries and compensation. `validate` throws
   * to reject a handler's output (the step then fails for good).
   */
  hook<N extends string, HI>(
    name: N,
    map: (acc: A) => HI,
    opts: { validate?: (output: unknown) => void } = {},
  ): WorkflowBuilder<I, A, HK & { [K in N]: HI }> {
    return this.add<A, HK & { [K in N]: HI }>({
      hook: name,
      map: map as (acc: Acc) => unknown,
      validate: opts.validate,
    });
  }

  returns<R>(map: (acc: A) => R): Workflow<I, R, HK> {
    const { name, items } = this;
    if (!items.length) throw new Error(`Workflow "${name}" has no steps`);
    const handlers = new Map<string, WorkflowNode[]>();
    let sealed: readonly WorkflowNode[] | null = null;

    const expand = (): readonly WorkflowNode[] => {
      const nodes = items.flatMap((i) => (isHook(i) ? (handlers.get(i.hook) ?? []) : [i]));
      const seen = new Set<string>();
      for (const n of nodes) {
        if (seen.has(n.name)) throw new Error(`Workflow "${name}" already has a step "${n.name}"`);
        seen.add(n.name);
      }
      return nodes;
    };

    const hooks: Record<string, HookRegistrar<unknown>> = {};
    for (const slot of items.filter(isHook)) {
      const list: WorkflowNode[] = [];
      handlers.set(slot.hook, list);
      hooks[slot.hook] = (invoke, compensate, options = {}) => {
        if (sealed)
          throw new Error(
            `Hook "${slot.hook}" of workflow "${name}" is registered at module load only`,
          );
        const stepName = `${slot.hook}-${list.length + 1}`;
        const step = createStep(
          stepName,
          async (input: unknown, ctx: StepContext) => {
            const res = await invoke(input, ctx);
            if (res.outcome === "ok") slot.validate?.(res.output);
            return res;
          },
          compensate,
          options,
        );
        list.push({
          name: stepName,
          step: step as unknown as StepDef<string, unknown, unknown, unknown>,
          map: slot.map,
        });
      };
    }

    return {
      name,
      get nodes() {
        return sealed ?? expand();
      },
      result: map as (acc: Acc) => R,
      hooks: hooks as Workflow<I, R, HK>["hooks"],
      seal() {
        sealed ??= expand();
      },
    };
  }
}

export function createWorkflow<I>(name: string): WorkflowBuilder<I, { input: I }> {
  if (!/^[a-z][a-z0-9-]{0,62}$/.test(name))
    throw new Error(`Workflow name "${name}" is not allowed`);
  return new WorkflowBuilder<I, { input: I }>(name, []);
}
