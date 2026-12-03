/**
 * @file step-up-model.ts
 * @description Purpose: the "Confirm it's you" settings page's pure model (ACA-3565, board
 * SettingsStepUp): the always-asked rows in board order with their window, the academy's own rows,
 * the draft read from the stored value, and the save bar's line. Boundary: presentation only; the
 * rule and the check are the server's (@academorix/domain step-up-policy.ts, AGENTS.md rule 5).
 * Governing contract: services/platform/service-kit/step-up-policy.ts.
 */
import {
  DEFAULT_STEP_UP_POLICY,
  STEP_UP_ALWAYS,
  STEP_UP_ALWAYS_ACTIONS,
  STEP_UP_ALWAYS_WINDOW_MINUTES,
  STEP_UP_OPTIONAL_ACTIONS,
  parseStepUpPolicy,
  stepUpPolicyChanges,
  type StepUpAlwaysAction,
  type StepUpOptionalAction,
  type StepUpPolicy,
  type StepUpWindowChoice,
} from "@academorix/domain";

/** One always-asked row: "Every time" or "Again after 10 min". */
export interface AlwaysRow {
  action: StepUpAlwaysAction;
  everyTime: boolean;
  minutes: number;
}

/** The always-asked rows, in the board's order (the role row, CTO 3 Dec, last). */
export const ALWAYS_ROWS: readonly AlwaysRow[] = STEP_UP_ALWAYS_ACTIONS.map((action) => ({
  action,
  everyTime: STEP_UP_ALWAYS[action].everyTime,
  minutes: STEP_UP_ALWAYS_WINDOW_MINUTES,
}));

/** The academy's own rows, in the board's order. */
export const OPTIONAL_ROWS: readonly StepUpOptionalAction[] = STEP_UP_OPTIONAL_ACTIONS;

/** The stored value as a draft (the default while nothing valid is stored). */
export function draftFrom(value: unknown): StepUpPolicy {
  return parseStepUpPolicy(value) ?? DEFAULT_STEP_UP_POLICY;
}

/** The draft with one row's switch set. */
export function withOn(p: StepUpPolicy, action: StepUpOptionalAction, on: boolean): StepUpPolicy {
  return { ...p, [action]: { ...p[action], on } };
}

/** The draft with one row's window set. */
export function withMinutes(
  p: StepUpPolicy,
  action: StepUpOptionalAction,
  minutes: StepUpWindowChoice,
): StepUpPolicy {
  return { ...p, [action]: { ...p[action], minutes } };
}

/** The draft with the refund threshold set (integer minor units; null when cleared keeps it). */
export function withAmount(p: StepUpPolicy, amountMinor: number | null): StepUpPolicy {
  if (amountMinor === null || !Number.isSafeInteger(amountMinor) || amountMinor < 0) return p;
  return { ...p, refunds: { ...p.refunds, amountMinor } };
}

/** What the save bar says about the latest change. */
export type SaveLine =
  | { kind: "asked"; action: StepUpOptionalAction }
  | { kind: "notAsked"; action: StepUpOptionalAction }
  | { kind: "edited" };

/** The save bar's line: a row switched on or off is named; a window or amount alone is "edited". */
export function saveLine(saved: StepUpPolicy, draft: StepUpPolicy): SaveLine {
  const changed = stepUpPolicyChanges(saved, draft);
  const switched = changed.filter((a) => saved[a].on !== draft[a].on);
  const last = switched[switched.length - 1];
  if (!last) return { kind: "edited" };
  return draft[last].on ? { kind: "asked", action: last } : { kind: "notAsked", action: last };
}

/** The window choices as the segmented control's ids. */
export const WINDOW_IDS = ["5", "10", "30"] as const;
export type WindowId = (typeof WINDOW_IDS)[number];

export const windowId = (m: StepUpWindowChoice): WindowId =>
  m === 5 ? "5" : m === 30 ? "30" : "10";

export const windowOf = (id: WindowId): StepUpWindowChoice =>
  id === "5" ? 5 : id === "30" ? 30 : 10;
