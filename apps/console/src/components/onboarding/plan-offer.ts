/*
 * The plan step's decision (backlog L13): an academy invited with a founding offer sees one
 * confirmation card, everyone else sees the plan cards. Pure and tested. Money stays integer minor
 * units; the screen formats them with `formatMoney`. Nothing here holds a price: the amount is the
 * server's, from the plan view (`useAcademyPlan().offer`).
 */

/** The plan view's offer (`AcademyPlanView["offer"]`), as the screen receives it. */
export interface PlanOfferInput {
  key: string;
  plan: string;
  monthly: { amountMinor: number; currency: string } | null;
  yearly?: { amountMinor: number; currency: string } | null;
  lockMonths: number;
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
  lockMonths: number;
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
  const { amountMinor, currency } = offer.monthly;
  if (!plan || !Number.isInteger(amountMinor) || amountMinor < 0 || !currency)
    return { kind: "cards" };
  return {
    kind: "offer",
    offerKey: offer.key,
    planId: offer.plan,
    planName: plan.name,
    amountMinor,
    currency,
    lockMonths: Math.max(0, Math.trunc(offer.lockMonths)),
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
