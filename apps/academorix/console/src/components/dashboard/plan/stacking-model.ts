/*
 * Stacking governance in the add-on cart (ACA-2492 AC3, the follow-up to ACA-769): the Buy
 * confirmation on Settings > Plan and Billing (the D28 self-serve purchase, ACA-750) asks the
 * stacking read with the add-on about to be bought (`adding`), so the academy sees, before it is
 * charged, that a higher self-serve plan includes it. The figures and the plan are the server's
 * (the academy's own quote, an Ops exception already removes the line there); this only decides
 * whether the cart shows the server's offer.
 */

/** The part of the server's stacking offer the cart decides on. */
export interface CartStackingOfferLike {
  /** The higher plan that includes the add-ons. */
  plan: string;
  /** The add-ons that plan includes (catalogue ids), the one being bought among them when it counts. */
  addOns: readonly string[];
}

/**
 * The offer the cart shows for buying `buying`, or null.
 *
 * Shown only when the plan the server offers includes the add-on being bought: the line is about
 * this purchase, so an offer that covers only add-ons the academy already runs stays on the Plan
 * page and is not repeated here. Never the plan the academy is already on.
 *
 * @param offer - The server's `offer` for the read with `adding: [buying]`, or null.
 * @param buying - The catalogue id of the add-on in the cart.
 * @param currentPlan - The academy's plan now, or null when unknown.
 * @returns The offer to show, or null.
 */
export function cartStackingOffer<T extends CartStackingOfferLike>(
  offer: T | null | undefined,
  buying: string,
  currentPlan: string | null,
): T | null {
  if (!offer) return null;
  if (currentPlan !== null && offer.plan === currentPlan) return null;
  return offer.addOns.includes(buying) ? offer : null;
}
