import type { AlertRuleRow, AlertThreshold, OfficialRole } from "@academorix/oversight-api";

/*
 * What the alert rules editor decides, with no React (the node test runs this file as it is).
 *
 * A rule is edited as a draft of the three things the server lets an official change: whether it is on,
 * its threshold (a rule with one) and the roles that receive its alerts. The server is the authority on
 * all of it (`saveAlertRule` refuses a value off the step, an empty audience, a statutory rule switched off);
 * what is here only keeps the editor from asking for a preview of a number the server would refuse, and
 * says which controls the server locked.
 */

export interface RuleDraft {
  enabled: boolean;
  /** `null` while the field is empty (or the rule has no threshold). */
  threshold: number | null;
  audience: readonly OfficialRole[];
}

export const draftOf = (rule: AlertRuleRow): RuleDraft => ({
  enabled: rule.enabled,
  threshold: rule.threshold ? rule.threshold.value : null,
  audience: [...rule.audience],
});

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** Whether the draft differs from the rule as the server last sent it. */
export const isChanged = (rule: AlertRuleRow, draft: RuleDraft): boolean =>
  draft.enabled !== rule.enabled ||
  (rule.threshold !== undefined && draft.threshold !== rule.threshold.value) ||
  !sameSet(draft.audience, rule.audience);

/** The chosen roles in the order the server listed the options (the matrix's order). */
export const audienceInOrder = (
  options: readonly OfficialRole[],
  chosen: readonly OfficialRole[],
): OfficialRole[] => options.filter((o) => chosen.includes(o));

export type ThresholdProblem = "missing" | "range" | "step";

/** Whether a number is on the rule's range and step. The step counts from `min`, in whole steps. */
export function thresholdProblem(
  threshold: AlertThreshold,
  value: number | null,
): ThresholdProblem | null {
  if (value === null || Number.isNaN(value)) return "missing";
  if (value < threshold.min || value > threshold.max) return "range";
  const steps = (value - threshold.min) / threshold.step;
  return Math.abs(steps - Math.round(steps)) > 1e-9 ? "step" : null;
}

/** What the server locked on a rule, as the server sent it (never worked out from the signal). */
export const lockOf = (rule: AlertRuleRow): { statutory: boolean; audience: boolean } => ({
  statutory: rule.locked?.statutory ?? false,
  audience: rule.locked?.audience ?? false,
});

/**
 * The preview to ask for, or `null`: only a rule with a threshold, an official who may edit, a value
 * that is on the range and step and that is not the value already in force.
 */
export function previewInput(
  rule: AlertRuleRow,
  threshold: number | null,
  canEdit: boolean,
): { ruleId: string; threshold: number } | null {
  if (!canEdit || !rule.threshold || threshold === null) return null;
  if (thresholdProblem(rule.threshold, threshold) !== null) return null;
  if (threshold === rule.threshold.value) return null;
  return { ruleId: rule.ruleId, threshold };
}

/** Whether Save may be pressed: something changed, and the rule is on only with someone to receive it. */
export function canSave(rule: AlertRuleRow, draft: RuleDraft): boolean {
  if (!isChanged(rule, draft)) return false;
  if (draft.enabled && draft.audience.length === 0) return false;
  if (rule.threshold && thresholdProblem(rule.threshold, draft.threshold) !== null) return false;
  return true;
}

/** A line of the list: what the rule is set to, for a collapsed row. */
export interface RuleSummary {
  enabled: boolean;
  threshold: AlertThreshold | null;
  audienceCount: number;
  locked: boolean;
  changed: boolean;
}

export const summaryOf = (rule: AlertRuleRow): RuleSummary => {
  const lock = lockOf(rule);
  return {
    enabled: rule.enabled,
    threshold: rule.threshold ?? null,
    audienceCount: rule.audience.length,
    locked: lock.statutory || lock.audience,
    changed: rule.changedBy !== undefined,
  };
};
