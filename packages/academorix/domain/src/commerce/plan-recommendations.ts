import type { Cadence } from "../billing";
import { assertMinor, mulDivRound } from "./amounts";

/*
 * Spec 058 E.44 — plan recommendations from attendance. Pure and explainable: every
 * recommendation carries value-only reason codes (numbers, ids) the client words in en/ar/ru,
 * never a name, so it is safe to log or count. Off by default — the caller decides whether the
 * academy turned it on; this rule never runs on its own.
 */

const PERIOD_MONTHS: Record<Cadence, number> = { monthly: 1, termly: 4, annual: 12 };

export type RecommendationOffer =
  | {
      kind: "plan";
      id: string;
      cadence: Cadence;
      priceMinor: number;
      currency: string;
    }
  | {
      kind: "pack";
      id: string;
      /** Sessions the pack funds. */
      sessions: number;
      priceMinor: number;
      currency: string;
    };

export interface PlanRecommendationInput {
  /** Sessions attended in each of the last full months, oldest first. */
  attendedPerMonth: readonly number[];
  /** What the family pays per month today for this child, in minor units. */
  currentMonthlyMinor: number;
  currency: string;
  /** The offers the child is eligible for (the caller filters by team / region / active). */
  offers: readonly RecommendationOffer[];
  /** Least saving worth suggesting, basis points of today's cost. Default 10 %. */
  minSavingBps?: number;
  /** Least history before suggesting anything. Default 3 months. */
  minMonths?: number;
}

export type RecommendationReason =
  | { code: "typical_attendance"; sessionsPerMonth: number; months: number }
  | { code: "monthly_cost"; currentMinor: number; offerMinor: number; currency: string }
  | { code: "saving"; savingMinor: number; savingBps: number; currency: string };

export interface PlanRecommendation {
  offerId: string;
  kind: RecommendationOffer["kind"];
  monthlyMinor: number;
  savingMinor: number;
  reasons: RecommendationReason[];
}

/** Median, so one holiday month or one camp month doesn't swing the suggestion. */
function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

/** Monthly cost of an offer at a given attendance, in minor units. */
export function offerMonthlyMinor(offer: RecommendationOffer, sessionsPerMonth: number): number {
  assertMinor(offer.priceMinor, "priceMinor");
  if (offer.kind === "plan") return mulDivRound(offer.priceMinor, 1, PERIOD_MONTHS[offer.cadence]);
  if (!Number.isSafeInteger(offer.sessions) || offer.sessions <= 0)
    throw new Error("pack sessions must be a positive integer");
  return mulDivRound(offer.priceMinor, sessionsPerMonth, offer.sessions);
}

/**
 * The cheapest eligible offer for how this child actually attends, or null when there isn't
 * enough history, the child doesn't attend, or nothing saves at least `minSavingBps`.
 */
export function recommendPlan(input: PlanRecommendationInput): PlanRecommendation | null {
  const minMonths = input.minMonths ?? 3;
  const minSavingBps = input.minSavingBps ?? 1000;
  assertMinor(input.currentMonthlyMinor, "currentMonthlyMinor");
  if (input.attendedPerMonth.length < minMonths || input.currentMonthlyMinor <= 0) return null;

  const sessionsPerMonth = median(input.attendedPerMonth);
  if (sessionsPerMonth <= 0) return null;

  let best: { offer: RecommendationOffer; monthlyMinor: number } | null = null;
  for (const offer of input.offers) {
    if (offer.currency !== input.currency) continue;
    const monthlyMinor = offerMonthlyMinor(offer, sessionsPerMonth);
    if (!best || monthlyMinor < best.monthlyMinor) best = { offer, monthlyMinor };
  }
  if (!best) return null;

  const savingMinor = input.currentMonthlyMinor - best.monthlyMinor;
  const savingBps = mulDivRound(savingMinor, 10_000, input.currentMonthlyMinor);
  if (savingMinor <= 0 || savingBps < minSavingBps) return null;

  return {
    offerId: best.offer.id,
    kind: best.offer.kind,
    monthlyMinor: best.monthlyMinor,
    savingMinor,
    reasons: [
      { code: "typical_attendance", sessionsPerMonth, months: input.attendedPerMonth.length },
      {
        code: "monthly_cost",
        currentMinor: input.currentMonthlyMinor,
        offerMinor: best.monthlyMinor,
        currency: input.currency,
      },
      { code: "saving", savingMinor, savingBps, currency: input.currency },
    ],
  };
}
