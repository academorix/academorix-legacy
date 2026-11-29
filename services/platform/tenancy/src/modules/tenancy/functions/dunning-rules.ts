/*
 * Automatic suspension stages (row 2.71, owner decision D-10). Pure: the hourly sweep
 * (dunning.ts) and its tests share it.
 *
 *   unpaid < readOnlyDays            → none       (Stripe is still retrying; the console warns)
 *   readOnlyDays ≤ unpaid < suspend  → read_only  (staff view / export only; families unaffected)
 *   unpaid ≥ suspendDays             → suspended  (every call refused; data kept)
 *
 * Days count from the first failed renewal that is still unpaid. An operator hold
 * (`dunning_hold_until` in the future) keeps the academy at `none`; a paid invoice clears it all.
 */

export type DunningStage = "read_only" | "suspended";

export interface DunningThresholds {
  readOnlyDays: number;
  suspendDays: number;
}

/** The decided defaults; both are platform settings an operator can change per academy. */
export const DUNNING_DEFAULTS: DunningThresholds = { readOnlyDays: 14, suspendDays: 30 };

const DAY_MS = 86_400_000;

export function dunningStage(
  unpaidSince: Date | null,
  now: Date,
  t: DunningThresholds = DUNNING_DEFAULTS,
  holdUntil: Date | null = null,
): DunningStage | null {
  if (!unpaidSince) return null;
  if (holdUntil && holdUntil.getTime() > now.getTime()) return null;
  const days = (now.getTime() - unpaidSince.getTime()) / DAY_MS;
  // A suspend threshold at or below the read-only one skips read-only, never the other way round.
  if (days >= t.suspendDays) return "suspended";
  if (days >= t.readOnlyDays) return "read_only";
  return null;
}

/** Thresholds from the Effective Values, falling back to the defaults on anything unusable. */
export function dunningThresholds(values: ReadonlyMap<string, unknown>): DunningThresholds {
  const num = (k: string, d: number) => {
    const v = values.get(k);
    return Number.isInteger(v) && (v as number) >= 1 ? (v as number) : d;
  };
  return {
    readOnlyDays: num("billing.dunning.readOnlyDays", DUNNING_DEFAULTS.readOnlyDays),
    suspendDays: num("billing.dunning.suspendDays", DUNNING_DEFAULTS.suspendDays),
  };
}
