/*
 * The pure rules behind Settings > Pricing's "Schedule a new price" review: the terms the request
 * sends (the review's words come from this same object), the price in effect on the chosen day
 * (today's, or a later version already scheduled), the allowance mode's fields and check (spec 058
 * §3, ACA-1105), the first-cycle preview and the number checks of a booking policy.
 * No React, so `pricing-terms-model.test.ts` runs them. The server still decides every value.
 */

import type { PriceTerms } from "@academorix/api";
import {
  BOOKING_POLICY_LIMITS,
  InvalidInputError,
  firstCycle,
  offerTerms,
  type CycleAnchor,
} from "@academorix/domain";

type TermsIn = PriceTerms;

export type AllowanceMode = "fixed_cycle" | "weekly_frequency";

export const ALLOWANCE_MODES: readonly AllowanceMode[] = ["fixed_cycle", "weekly_frequency"];
export const CYCLE_ANCHORS: readonly CycleAnchor[] = ["calendar_month", "subscription_start"];

/**
 * The plan fields only one allowance mode has (CTO decision on ACA-1105): fixed_cycle counts
 * sessions per cycle; weekly_frequency counts sessions per week on the allowed days. The anchor,
 * grace days and reserve-on-booking belong to both. The other mode's fields are hidden and never
 * sent.
 */
export const MODE_FIELDS: Readonly<Record<AllowanceMode, readonly string[]>> = {
  fixed_cycle: ["sessionsPerCycle"],
  weekly_frequency: ["sessionsPerWeek", "allowedDays"],
};

/** The allowance mode a form value names; anything else reads as fixed_cycle. */
export const allowanceModeOf = (v: unknown): AllowanceMode =>
  v === "weekly_frequency" ? "weekly_frequency" : "fixed_cycle";

/** True when `field` belongs only to the other allowance mode, so the form hides it. */
export const hiddenForMode = (field: string, mode: AllowanceMode): boolean =>
  !MODE_FIELDS[mode].includes(field) &&
  Object.values(MODE_FIELDS).some((fields) => fields.includes(field));

export interface ScheduleValues {
  sessionsPerCycle: number | null;
  reserveOnBooking: boolean;
  credits: number | null;
  validityDays: number | null;
  /** Plan only; left out = the current version's mode (fixed_cycle when there is none). */
  allowanceMode?: AllowanceMode;
  sessionsPerWeek?: number | null;
  /** 0 = Sunday … 6 = Saturday; empty = any day. */
  allowedDays?: readonly number[];
  cycleAnchor?: CycleAnchor;
  /** Left out = the current version's; blank (null) = none. */
  graceDays?: number | null;
}

/** The terms a new version sends for a plan or a pack (null for pay as you go). */
export function sentTermsFor(
  kind: "plan" | "pack" | "payg",
  current: TermsIn | null,
  v: ScheduleValues,
): TermsIn | null {
  if (kind === "plan") {
    const mode = v.allowanceMode ?? current?.allowanceMode ?? "fixed_cycle";
    const weekly = mode === "weekly_frequency";
    const days = v.allowedDays ?? current?.allowedDays ?? [];
    return {
      ...current,
      allowanceMode: mode,
      // Only the chosen mode's fields: the other mode's are cleared, never carried over.
      sessionsPerCycle: weekly ? null : v.sessionsPerCycle,
      sessionsPerWeek: weekly ? (v.sessionsPerWeek ?? current?.sessionsPerWeek ?? null) : null,
      allowedDays: weekly ? [...new Set(days)].sort((a, b) => a - b) : [],
      cycleAnchor: v.cycleAnchor ?? current?.cycleAnchor ?? "calendar_month",
      graceDays: v.graceDays === undefined ? (current?.graceDays ?? 0) : (v.graceDays ?? 0),
      reserveOnBooking: v.reserveOnBooking,
    };
  }
  if (kind === "pack")
    return {
      credits: v.credits ?? 1,
      ...(v.validityDays ? { validityDays: v.validityDays } : {}),
    };
  return null;
}

/**
 * The first bad field of a plan's terms by the domain's own check (`offerTerms`, the one the server
 * runs before it publishes a version), with its message; null when the terms pass. Save is blocked
 * while this is not null.
 */
export function planTermsProblem(terms: TermsIn | null): { field: string; message: string } | null {
  try {
    offerTerms("plan", { ...terms });
    return null;
  } catch (e) {
    if (!(e instanceof InvalidInputError)) throw e;
    return { field: e.message.split(" ")[0] ?? "", message: e.message };
  }
}

export interface CyclePreview {
  /** The day the first full cycle starts (the 1st for calendar months, else the join day). */
  cycleStart: string;
  /** The joining day falls after the cycle start, so the first period is shorter than a cycle. */
  partial: boolean;
  /** The short first period is charged pro rata (the academy's prorate-first-period setting). */
  prorated: boolean;
  /** Known only with the plan's billing period in months. */
  periodEnd: string | null;
  nextBillOn: string | null;
  days: number | null;
  ofDays: number | null;
}

/**
 * The domain's `firstCycle()` for a member joining on `startsOn`: the cycle start and whether the
 * first period is partial do not depend on the billing period; the period end, the first renewal
 * and the day counts need it (`months`, null when unknown). Null for a day that is not a date.
 */
export function firstCyclePreview(input: {
  startsOn: string;
  anchor: CycleAnchor;
  months: number | null;
  prorateFirstPeriod: boolean;
}): CyclePreview | null {
  const { startsOn, anchor, months, prorateFirstPeriod } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn)) return null;
  const known = months !== null && Number.isInteger(months) && months > 0;
  const f = firstCycle(startsOn, known ? months : 1, anchor);
  return {
    cycleStart: f.cycleStart,
    partial: f.prorated,
    prorated: f.prorated && prorateFirstPeriod,
    periodEnd: known ? f.periodEnd : null,
    nextBillOn: known ? f.nextBillOn : null,
    days: known ? f.days : null,
    ofDays: known ? f.ofDays : null,
  };
}

interface VersionLike {
  priceMinor: number;
  currency: string;
  effectiveFrom: string;
  effectiveUntil: string | null;
  archivedAt?: string | null;
}

/**
 * The version whose price applies on `day`: the newest unarchived one that started on or before it
 * and has not ended. Looks at today's version and the scheduled ones, so a later change already
 * booked is what the new price replaces, not today's price.
 */
export function versionInEffectOn<T extends VersionLike>(
  current: T | null,
  scheduled: readonly T[],
  day: string,
): T | null {
  if (!day) return current;
  const live = [...(current ? [current] : []), ...scheduled]
    .filter(
      (x) =>
        !x.archivedAt && x.effectiveFrom <= day && (!x.effectiveUntil || x.effectiveUntil > day),
    )
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  return live[live.length - 1] ?? null;
}

/**
 * The booking-policy version a booking on `day` locks: the newest unarchived one started on or
 * before it and not ended (the higher version wins a tie). Null when none: the academy's defaults
 * apply. The plan review reads its extra-session policy from here.
 */
export function policyVersionOn<
  P extends {
    version: number;
    effectiveFrom: string;
    effectiveUntil: string | null;
    archivedAt?: string | null;
  },
>(versions: readonly P[], day: string): P | null {
  if (!day) return null;
  return (
    versions
      .filter(
        (v) =>
          !v.archivedAt && v.effectiveFrom <= day && (!v.effectiveUntil || v.effectiveUntil > day),
      )
      .sort((a, b) =>
        a.effectiveFrom === b.effectiveFrom
          ? b.version - a.version
          : b.effectiveFrom.localeCompare(a.effectiveFrom),
      )[0] ?? null
  );
}

/** A whole number inside the bounds the form shows; false for blank, fractions and NaN. */
export const numberInRange = (v: unknown, min: number, max: number): boolean =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/**
 * The policy number fields that are blank or out of range. The bounds are the domain's own
 * (BOOKING_POLICY_LIMITS: the settings definitions and every published version use them), never
 * restated here (check-5).
 */
export function badPolicyNumbers(values: Readonly<Record<string, unknown>>): string[] {
  return Object.entries(BOOKING_POLICY_LIMITS)
    .filter(([name, { min, max }]) => !numberInRange(values[name], min, max))
    .map(([name]) => name);
}
