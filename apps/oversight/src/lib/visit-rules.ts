import type { SaveVisitRulesInput, VisitRules } from "@academorix/oversight-api";
import { VISIT_RULES_LIMITS } from "@academorix/oversight-api";

/*
 * The authority's rules for visits as a form (no React: the node test runs this file as it is): the presence lock
 * and the numbers beside it, a draft over what the server holds, what changed, which number is outside its range
 * and the input that is sent (only the fields that changed, with the revision the form was read at). The ranges are
 * the contract's (`VISIT_RULES_LIMITS`); the server refuses a number outside them at its field.
 */

export type RuleNumber = keyof typeof VISIT_RULES_LIMITS;
export const RULE_NUMBERS = Object.keys(VISIT_RULES_LIMITS) as RuleNumber[];

/** The form: the lock and the numbers as typed (a number the person is still typing is a string). */
export interface RulesDraft {
  presenceLock: VisitRules["presenceLock"];
  numbers: Record<RuleNumber, string>;
}

export function draftOf(rules: VisitRules): RulesDraft {
  return {
    presenceLock: rules.presenceLock,
    numbers: Object.fromEntries(RULE_NUMBERS.map((f) => [f, String(rules[f])])) as Record<
      RuleNumber,
      string
    >,
  };
}

/** A whole number typed in Latin digits, or `null` for anything else (never a decimal, never empty). */
export function wholeNumber(text: string): number | null {
  const t = text.trim();
  return /^\d{1,6}$/.test(t) ? Number(t) : null;
}

/** The numbers that are not whole or are outside their range. */
export function numberProblems(draft: RulesDraft): RuleNumber[] {
  return RULE_NUMBERS.filter((f) => {
    const n = wholeNumber(draft.numbers[f]);
    const { min, max } = VISIT_RULES_LIMITS[f];
    return n === null || n < min || n > max;
  });
}

/** The fields that differ from what the server holds. */
export function changedFields(
  rules: VisitRules,
  draft: RulesDraft,
): (RuleNumber | "presenceLock")[] {
  const out: (RuleNumber | "presenceLock")[] = [];
  if (draft.presenceLock !== rules.presenceLock) out.push("presenceLock");
  for (const f of RULE_NUMBERS) if (wholeNumber(draft.numbers[f]) !== rules[f]) out.push(f);
  return out;
}

/** What is sent: only what changed, and the revision the form was read at. Nothing when nothing changed. */
export function saveInputOf(
  rules: VisitRules,
  draft: RulesDraft,
): Omit<SaveVisitRulesInput, "idempotencyKey"> | null {
  const changed = changedFields(rules, draft);
  if (changed.length === 0) return null;
  const input: Omit<SaveVisitRulesInput, "idempotencyKey"> = { revision: rules.revision };
  for (const f of changed) {
    if (f === "presenceLock") input.presenceLock = draft.presenceLock;
    else input[f] = wholeNumber(draft.numbers[f]) ?? rules[f];
  }
  return input;
}

/** The values a picker offers beside the current one (the usual choices that are inside the range). */
export const USUAL_RULES: Readonly<Record<RuleNumber, readonly number[]>> = {
  placeMarginMeters: [50, 100, 150, 200, 300],
  attemptsBeforeNotice: [2, 3, 4, 5],
  reviewSamplePct: [5, 10, 20, 30],
  mysteryRevealDays: [7, 14, 30, 60],
  maxVisitsPerInspectorInARow: [1, 2, 3, 4],
  reportDays: [5, 10, 14, 30],
  licenceCodeValidMinutes: [10, 15, 30, 60],
  mysteryExtensionMaxMinutes: [30, 60, 120, 180],
  foreignUnsentMaxDays: [3, 7, 14, 30],
  immediateMeasureHours: [2, 4, 8, 12],
  immediateMeasureSecondPersonHours: [6, 12, 24, 48],
  supervisorCodeMinutes: [5, 10, 15, 30],
  codeAttempts: [3, 4, 5, 8],
  pressWindowHours: [6, 12, 24, 48],
  presenceChallengeMinutes: [2, 3, 5, 10],
  deviceBindingMinutes: [5, 10, 15, 30],
};

export function choicesOf(field: RuleNumber, current: number): number[] {
  const { min, max } = VISIT_RULES_LIMITS[field];
  const set = new Set(USUAL_RULES[field].filter((v) => v >= min && v <= max));
  if (Number.isFinite(current)) set.add(current);
  return [...set].sort((a, b) => a - b);
}
