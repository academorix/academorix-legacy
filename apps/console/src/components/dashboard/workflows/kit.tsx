import type { WorkflowRunState, WorkflowStepState } from "@academorix/api";

import { LifecycleChip } from "@/components/platform/status";
import { useT, type useI18n } from "@/lib/i18n";

import { humanise, RUN_LIFECYCLE, STEP_LIFECYCLE } from "./model";

export { stepTone } from "./model";

/*
 * Shared bits of Settings → Background processes: state chips (icon + word, never colour
 * alone), and the words for workflows and steps — translated by name, falling back to the
 * server's title / a readable step name for a workflow the catalogue doesn't know yet.
 */

type Translate = ReturnType<typeof useI18n>["t"];

export function RunStateChip({ state }: { state: WorkflowRunState }) {
  const t = useT();
  return (
    <LifecycleChip
      label={t.dynamic(`console.workflows.state.${state}`, state)}
      status={RUN_LIFECYCLE[state] ?? "inactive"}
    />
  );
}

export function StepStateChip({ state }: { state: WorkflowStepState }) {
  const t = useT();
  return (
    <LifecycleChip
      label={t.dynamic(`console.workflows.stepState.${state}`, state)}
      status={STEP_LIFECYCLE[state] ?? "inactive"}
    />
  );
}

export const workflowTitle = (t: Translate, name: string, fallback: string) =>
  t.dynamic(`console.workflows.name.${name}`, fallback || humanise(name));

export const stepLabel = (t: Translate, name: string) =>
  t.dynamic(`console.workflows.step.${name}`, humanise(name));

export const factLabel = (t: Translate, key: string) =>
  t.dynamic(`console.workflows.fact.${key}`, humanise(key));
