import { branchFlow, regionFlow, seasonFlow } from "./m1";
import * as stubs from "./stubs";
import type { CreateFlowDefinition } from "./types";

export { CreateFlow, type CreateFlowProps, type FlowMode, type FlowResult } from "./create-flow";
export { InlineEdit } from "./inline-edit";
export {
  branchFlow,
  regionFlow,
  seasonFlow,
  type BranchFlowValues,
  type RuleDraft,
  type SeasonFlowData,
  type SeasonFlowValues,
  type WindowDraft,
} from "./m1";
export * from "./stubs";
export {
  defineCreateFlow,
  type CreateFlowDefinition,
  type FlowStep,
  type FlowTier,
  type FlowValues,
} from "./types";

/**
 * Every create flow, keyed by id — the coded registry the step map in TASKS.md mirrors.
 * (Live flows have an `onSubmit` where they're mounted; stubs are `stub: true`.)
 */
export const CREATE_FLOWS: Readonly<Record<string, CreateFlowDefinition<never, never>>> =
  Object.fromEntries(
    [seasonFlow, branchFlow, regionFlow, ...Object.values(stubs)].map((f) => [
      f.id,
      f as unknown as CreateFlowDefinition<never, never>,
    ]),
  );
