/*
 * Pure rules for the automation flow. The server accepts exactly one trigger (a saved audience), one wait
 * (0 to 90 days) and one message, in that order, so the flow is those three steps; steps that could be
 * added, moved, removed or made conditional are not offered (the server has no field for them).
 */
export const AUTOMATION_FLOW_STEPS = ["trigger", "wait", "message"] as const;
export type AutomationFlowStep = (typeof AUTOMATION_FLOW_STEPS)[number];

export interface AutomationFlowState {
  audienceId: string | null;
  delayDays: number;
  channelCount: number;
  contentValid: boolean;
  maxDelayDays: number;
}

/** True when the step holds a value the server would accept. */
export function stepIsValid(step: AutomationFlowStep, s: AutomationFlowState): boolean {
  if (step === "trigger") return !!s.audienceId;
  if (step === "wait") {
    return Number.isInteger(s.delayDays) && s.delayDays >= 0 && s.delayDays <= s.maxDelayDays;
  }
  return s.channelCount > 0 && s.contentValid;
}

/** The first step still needing attention, or null. */
export function firstInvalidStep(s: AutomationFlowState): AutomationFlowStep | null {
  return AUTOMATION_FLOW_STEPS.find((x) => !stepIsValid(x, s)) ?? null;
}

/** Arrow-key move through the steps; stays inside the list. */
export function moveStep(from: AutomationFlowStep, dir: 1 | -1): AutomationFlowStep {
  const i = AUTOMATION_FLOW_STEPS.indexOf(from) + dir;
  return AUTOMATION_FLOW_STEPS[Math.min(AUTOMATION_FLOW_STEPS.length - 1, Math.max(0, i))]!;
}

/** The step that holds a server field error, so a failed save opens where the problem is. */
const FIELD_STEP: Readonly<Record<string, AutomationFlowStep>> = {
  audienceId: "trigger",
  trigger: "trigger",
  delayDays: "wait",
  channels: "message",
  subject: "message",
  body: "message",
};

/** The first step (in flow order) with an error among the given fields, or null. */
export function stepOfErrors(fields: readonly string[]): AutomationFlowStep | null {
  const steps = new Set(fields.map((f) => FIELD_STEP[f]).filter(Boolean));
  return AUTOMATION_FLOW_STEPS.find((x) => steps.has(x)) ?? null;
}
