import type { UnitEntry } from "./entitlements";
import type { LedgerEntry, LedgerTxnKind } from "./ledger";

/*
 * Spec 058 §6 — deferred revenue for session lots, as pure rules. A paid-for lot (a pack line, a
 * plan cycle's allowance) carries a net value V over its U units. When the lot is granted, V moves
 * from `revenue` to `deferred_revenue` (`revenue_deferred`); as units are used or forfeited their
 * value comes back to `revenue` (`revenue_recognised`), as they expire to `breakage`
 * (`deferred_breakage`); a correction that gives units back reverses it (`revenue_reversed`).
 *
 * Nothing is stored: the lot's deferred balance is a SUM of its `deferred_revenue` entries, and
 * every posting trues it up to `deferredTarget` — so a replay, a reversal or a late correction
 * always lands on the same figure, and the ledger reconciles with live units × unit value.
 *
 * The academy's `revenue.recognition` setting picks the books: `consumption` (default) defers;
 * `invoice` leaves everything in revenue at issue (cash-like books, no deferral posted).
 */

export type RevenueRecognition = "consumption" | "invoice";

export const revenueRecognitionOf = (v: unknown): RevenueRecognition =>
  v === "invoice" ? "invoice" : "consumption";

/**
 * Value released after `spent` of a lot's `units`: the unit value is V ÷ U rounded down, and the
 * remainder rides on the last unit, so a fully spent lot releases exactly V.
 */
export function lotReleased(valueMinor: number, units: number, spent: number): number {
  if (units <= 0 || valueMinor <= 0) return 0;
  const k = Math.min(Math.max(spent, 0), units);
  return k >= units ? valueMinor : k * Math.floor(valueMinor / units);
}

/** What should still sit in `deferred_revenue` for a lot with `live` (available + reserved) units. */
export const deferredTarget = (valueMinor: number, units: number, live: number): number =>
  valueMinor - lotReleased(valueMinor, units, units - live);

/** Which way a unit txn moved a lot: the bucket that decides revenue vs breakage and the report column. */
export type DeferredClass = "consumed" | "forfeited" | "expired" | "other";

export function deferredClassOf(entries: readonly UnitEntry[], lotId: string): DeferredClass {
  for (const bucket of ["expired", "forfeited", "consumed"] as const) {
    const net = entries
      .filter((e) => e.grantId === lotId && e.bucket === bucket)
      .reduce((s, e) => s + e.units, 0);
    if (net !== 0) return bucket;
  }
  return "other";
}

/** Grant-time deferral: Dr revenue, Cr deferred_revenue (the lot). */
export const deferralEntries = (
  lotId: string,
  valueMinor: number,
  currency: string,
): LedgerEntry[] => [
  { account: "revenue", amountMinor: valueMinor, currency },
  { account: "deferred_revenue", amountMinor: -valueMinor, currency, lotId },
];

/** E.38 carry-over: the carried units' value moves from the ending lot to the carry-over lot. */
export const carryoverEntries = (
  fromLotId: string,
  toLotId: string,
  valueMinor: number,
  currency: string,
): LedgerEntry[] => [
  { account: "deferred_revenue", amountMinor: valueMinor, currency, lotId: fromLotId },
  { account: "deferred_revenue", amountMinor: -valueMinor, currency, lotId: toLotId },
];

/**
 * The posting that trues a lot's deferred balance up to its target, or null when it is there.
 * `deferredMinor` is the lot's current liability (credit-normal, so positive = still owed).
 */
export function deferredTrueUp(input: {
  lotId: string;
  valueMinor: number;
  units: number;
  live: number;
  deferredMinor: number;
  currency: string;
  cls: DeferredClass;
}): { kind: LedgerTxnKind; entries: LedgerEntry[] } | null {
  const delta = input.deferredMinor - deferredTarget(input.valueMinor, input.units, input.live);
  if (delta === 0) return null;
  const counter = input.cls === "expired" ? "breakage" : "revenue";
  return {
    kind:
      delta < 0
        ? "revenue_reversed"
        : counter === "breakage"
          ? "deferred_breakage"
          : "revenue_recognised",
    entries: [
      {
        account: "deferred_revenue",
        amountMinor: delta,
        currency: input.currency,
        lotId: input.lotId,
      },
      { account: counter, amountMinor: -delta, currency: input.currency },
    ],
  };
}
