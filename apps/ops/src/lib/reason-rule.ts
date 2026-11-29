/*
 * The length of the reason an operator types for an audited write, as the platform sets it
 * (settings `ops.reason.minLength`, default 10, 10 to 100, can only be raised; `ops.reason.maxLength`,
 * default 500, 100 to 2000). The server applies the same bounds on read and re-checks every
 * write; this only keeps an operator from sending a reason it will refuse and words the hint.
 * Pure, so a node test runs it as it is (`reason-rule.test.ts`).
 */

export interface ReasonRule {
  min: number;
  max: number;
}

export const REASON_MIN_KEY = "ops.reason.minLength";
export const REASON_MAX_KEY = "ops.reason.maxLength";

/** The built-in rule: used until the platform settings arrive, and whenever a value is unusable. */
export const DEFAULT_REASON_RULE: ReasonRule = { min: 10, max: 500 };

const intIn = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null;

/**
 * The rule from the platform scope's effective entries. A value that is missing, not an integer or
 * outside its bounds (min 10..100, max 100..2000) is the default for THAT value, so a bad row never
 * breaks a form; a maximum below the minimum cannot happen inside the bounds.
 */
export function reasonRuleFrom(
  entries: readonly { key: string; value: unknown }[] | null | undefined,
): ReasonRule {
  const value = (key: string) => entries?.find((e) => e.key === key)?.value;
  return {
    min: intIn(value(REASON_MIN_KEY), 10, 100) ?? DEFAULT_REASON_RULE.min,
    max: intIn(value(REASON_MAX_KEY), 100, 2000) ?? DEFAULT_REASON_RULE.max,
  };
}

/** A reason of `min` to `max` characters once trimmed (the server checks again). */
export function reasonOkFor(rule: ReasonRule, reason: string): boolean {
  const n = reason.trim().length;
  return n >= rule.min && n <= rule.max;
}
