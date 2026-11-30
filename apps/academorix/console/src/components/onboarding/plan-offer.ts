/*
 * The plan step's decision (backlog L13): an academy invited with a founding offer sees one
 * confirmation card, everyone else sees the plan cards. Pure and tested. Money stays integer minor
 * units; the screen formats them with `formatMoney`. Nothing here holds a price: the amount is the
 * server's, from the plan view (`useAcademyPlan().offer`); the figure for each interval is decided by
 * `planPrice` (`@/functions/plan-price.function`), the same rule Settings and the billing card use.
 */

import { planPrice } from "../../functions/plan-price.function.ts";

/** The plan view's offer (`AcademyPlanView["offer"]`), as the screen receives it. */
export interface PlanOfferInput {
  key: string;
  plan: string;
  monthly: { amountMinor: number; currency: string } | null;
  yearly?: { amountMinor: number; currency: string } | null;
  lockMonths: number;
  lockedUntil?: string | null;
  /** ACA-2135: nothing is charged during the offer's months (absent on older answers: false). */
  free?: boolean;
  /** When the first charge at list price falls (ISO), or null. */
  firstChargeAt?: string | null;
  /** Days of notice before that charge. */
  noticeDays?: number;
  applies: boolean;
}

/** What the card shows, all of it from the server's offer and the plan table. */
export interface OfferView {
  kind: "offer";
  offerKey: string;
  planId: string;
  planName: string;
  amountMinor: number;
  currency: string;
  /** The server's yearly figure (12 × monthly, no stacking), or null when it sent none usable. */
  yearlyAmountMinor: number | null;
  lockMonths: number;
  /** When the server says the price ends (ISO), or null. */
  lockedUntil: string | null;
  /** ACA-2135: true when the offer's months are free (the amount is 0). */
  free: boolean;
  /** When the first charge at list price falls (ISO), or null. */
  firstChargeAt: string | null;
  /** Days of notice before the first charge, or null when the server sent none. */
  noticeDays: number | null;
  athletes: number;
  branches: number;
}

export type PlanStepView = OfferView | { kind: "cards" };

interface PlanRow {
  name: string;
  limits: { athletes?: number | null; branches?: number | null };
}

/**
 * Which view the plan step shows. The offer card only when the server says the offer applies (the
 * academy is billed in the offer's currency), the plan is one the console knows, and the amount is
 * a whole, non-negative number of minor units. Anything else is today's plan cards.
 */
export function planStepView(
  offer: PlanOfferInput | null | undefined,
  plans: Readonly<Record<string, PlanRow>>,
): PlanStepView {
  if (!offer || offer.applies !== true || !offer.monthly) return { kind: "cards" };
  const plan = Object.hasOwn(plans, offer.plan) ? plans[offer.plan] : undefined;
  const monthly = planPrice(offer, offer.plan, "month", null, "");
  if (!plan || monthly?.source !== "offer") return { kind: "cards" };
  const yearly = planPrice(offer, offer.plan, "year", null, "");
  return {
    kind: "offer",
    offerKey: offer.key,
    planId: offer.plan,
    planName: plan.name,
    amountMinor: monthly.amountMinor,
    currency: monthly.currency,
    yearlyAmountMinor:
      yearly?.source === "offer" && yearly.currency === monthly.currency
        ? yearly.amountMinor
        : null,
    lockMonths: Math.max(0, Math.trunc(offer.lockMonths)),
    lockedUntil: monthly.lockedUntil,
    free: offer.free === true && monthly.amountMinor === 0,
    firstChargeAt: typeof offer.firstChargeAt === "string" ? offer.firstChargeAt : null,
    noticeDays:
      typeof offer.noticeDays === "number" && Number.isInteger(offer.noticeDays)
        ? offer.noticeDays
        : null,
    athletes: plan.limits.athletes ?? 0,
    branches: plan.limits.branches ?? 0,
  };
}

/**
 * What the step records on Continue. With the offer card: the offer's plan and the offer key, and
 * nothing else; with the plan cards: the chosen plan, exactly as before.
 */
export function planAnswers(
  view: PlanStepView,
  chosenPlan: string,
): { plan: string; offer?: string } {
  return view.kind === "offer" ? { plan: view.planId, offer: view.offerKey } : { plan: chosenPlan };
}
