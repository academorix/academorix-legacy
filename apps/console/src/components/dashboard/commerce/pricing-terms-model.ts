/*
 * The pure rules behind Settings > Pricing's "Schedule a new price" review: the terms the request
 * sends (the review's words come from this same object), the price in effect on the chosen day
 * (today's, or a later version already scheduled), and the number checks of a booking policy.
 * No React, so `pricing-terms-model.test.ts` runs them. The server still decides every value.
 */

import type { PriceTerms } from "@academorix/api";

type TermsIn = PriceTerms;

export interface ScheduleValues {
  sessionsPerCycle: number | null;
  reserveOnBooking: boolean;
  credits: number | null;
  validityDays: number | null;
}

/** The terms a new version sends for a plan or a pack (null for pay as you go). */
export function sentTermsFor(
  kind: "plan" | "pack" | "payg",
  current: TermsIn | null,
  v: ScheduleValues,
): TermsIn | null {
  if (kind === "plan")
    return {
      ...current,
      allowanceMode: current?.allowanceMode ?? "fixed_cycle",
      sessionsPerCycle: v.sessionsPerCycle,
      reserveOnBooking: v.reserveOnBooking,
    };
  if (kind === "pack")
    return {
      credits: v.credits ?? 1,
      ...(v.validityDays ? { validityDays: v.validityDays } : {}),
    };
  return null;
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

/** A whole number inside the bounds the form shows; false for blank, fractions and NaN. */
export const numberInRange = (v: unknown, min: number, max: number): boolean =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** The booking-policy number fields and their bounds (the form's own min and max). */
export const POLICY_NUMBER_BOUNDS: Readonly<Record<string, readonly [number, number]>> = {
  cancelWindowHours: [0, 168],
  holdMinutes: [1, 60],
  creditExpiryDays: [1, 730],
};

/** The policy number fields that are blank or out of range. */
export function badPolicyNumbers(values: Readonly<Record<string, unknown>>): string[] {
  return Object.entries(POLICY_NUMBER_BOUNDS)
    .filter(([name, [min, max]]) => !numberInRange(values[name], min, max))
    .map(([name]) => name);
}
