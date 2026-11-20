/*
 * The split rule of a school billing account (ACA-783, slice 1): how much of one athlete's
 * invoices a school pays. Pure rules, no database. Slice 1 stores the rule; the invoice maths
 * that applies it comes later.
 *
 *   percent      a whole percent, 1 to 100, of the athlete's invoice total
 *   fixed_minor  a fixed amount in minor units (an integer, never a float) per invoice
 *
 * An athlete may sit on several accounts (a school and a sponsor), but the percent shares that
 * are valid on the same day may not add up to more than 100. Fixed amounts are not part of that
 * total: they are a ceiling per invoice and the later invoice slice decides how they combine.
 */

export type SplitKind = "percent" | "fixed_minor";

export const SPLIT_KINDS: readonly SplitKind[] = ["percent", "fixed_minor"];

export interface SplitRow {
  splitKind: SplitKind;
  splitValue: number;
  /** First day it applies, `YYYY-MM-DD`. */
  validFrom: string;
  /** Last day it applies (inclusive), `YYYY-MM-DD`; null = open ended. */
  validTo: string | null;
}

/** The column is a 32-bit integer. */
export const MAX_SPLIT_VALUE = 2_147_483_647;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` that is a real calendar day. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Why a kind + value pair is not a split, or null when it is one. */
export function splitProblem(kind: unknown, value: unknown): string | null {
  if (kind !== "percent" && kind !== "fixed_minor")
    return "Choose a percent or a fixed amount for the school's share";
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0)
    return kind === "percent"
      ? "The share is a whole percent from 1 to 100"
      : "The fixed amount is a whole number of minor units above zero";
  if (kind === "percent" && value > 100) return "The share is a whole percent from 1 to 100";
  if (value > MAX_SPLIT_VALUE) return "The fixed amount is too large";
  return null;
}

/** Why two dates are not a valid window, or null. */
export function windowProblem(validFrom: unknown, validTo: unknown): string | null {
  if (!isIsoDay(validFrom)) return "Give the first day as YYYY-MM-DD";
  if (validTo !== null && validTo !== undefined) {
    if (!isIsoDay(validTo)) return "Give the last day as YYYY-MM-DD, or leave it empty";
    if (validTo < validFrom) return "The last day cannot be before the first day";
  }
  return null;
}

const activeOn = (r: SplitRow, day: string) =>
  r.validFrom <= day && (!r.validTo || day <= r.validTo);

/**
 * Whether adding `candidate` keeps every day's percent total at 100 or less. `existing` holds the
 * athlete's other rows (the candidate's own key already left out when it is an update). Fixed
 * rows never count. A candidate that is not a percent row always passes.
 */
export function splitTotalOk(existing: readonly SplitRow[], candidate: SplitRow): boolean {
  if (candidate.splitKind !== "percent") return true;
  const percents = existing.filter((r) => r.splitKind === "percent");
  // The total only rises on a day a row starts, so the candidate's first day and every start
  // inside its window are the only days that need checking.
  const days = new Set<string>([candidate.validFrom]);
  for (const r of percents) if (activeOn(candidate, r.validFrom)) days.add(r.validFrom);
  for (const day of days) {
    let total = candidate.splitValue;
    for (const r of percents) if (activeOn(r, day)) total += r.splitValue;
    if (total > 100) return false;
  }
  return true;
}
