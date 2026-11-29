import {
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  CATALOGUE_CURRENCIES,
  addOnMonthlyMinor,
  type AcademyPlanId,
  type AddOnId,
  type BillingInterval,
  type CatalogueCurrency,
} from "@academorix/domain";

/*
 * Buying an add-on yourself (ACA-750, row 0.14: the own domain is a priced add-on on every plan
 * below Business; pricing decision D28; the pure part). Read from the catalogue's `perPlan`
 * (`ADD_ONS` in the domain's pricing-catalogue.ts), the same figures the stacking line shows.
 *
 * - Self-serve here: one flat price billed with the plan's interval (yearly = 10 months for 12,
 *   D20), live, with no setup fee, no per-unit part and no DPIA gate, and not a capacity add-on
 *   (extra academies, branches and staff logins are bought by the number, organization billing).
 *   Everything else (the branded app's yearly price, usage add-ons, SMS sender ids, Enterprise
 *   contract lines) is bought another way.
 * - Each bought add-on is its own Stripe Subscription on the academy's Customer (billing-provider
 *   `startAddOnSubscription`), so a plan, interval or price-book change never has to move it.
 * - Settling after the plan changed (`addOnSettlements`): a plan that includes the add-on stops its
 *   subscription at the end of the paid period (the record ends then too); a plan that no longer
 *   sells it stops the subscription at period end (the downgrade rule ends the record); a cancelled
 *   plan subscription ends every add-on subscription at once.
 */

export const isAddOnId = (v: unknown): v is AddOnId =>
  typeof v === "string" && Object.prototype.hasOwnProperty.call(ADD_ONS, v);

const asCatalogueCurrency = (c: string): CatalogueCurrency | null => {
  const up = c.toUpperCase();
  return (CATALOGUE_CURRENCIES as readonly string[]).includes(up)
    ? (up as CatalogueCurrency)
    : null;
};

export type AddOnNotSold =
  /** The plan includes it: nothing to buy. */
  | "included"
  /** Agreed in the Enterprise order form. */
  | "contract"
  /** Not sold on this plan (below its minimum plan). */
  | "not_sold"
  /** Sold, but not bought here (yearly-only, usage, setup fee, per unit, DPIA gate). */
  | "not_self_serve"
  /** No price in the academy's currency yet. */
  | "no_price";

export type AddOnTerms =
  | { sold: true; amountMinor: number; currency: CatalogueCurrency; interval: BillingInterval }
  | { sold: false; why: AddOnNotSold };

/** What one add-on costs the academy per billing period on its plan, or why it can't buy it here. */
export function addOnTerms(
  addOn: AddOnId,
  plan: AcademyPlanId,
  interval: BillingInterval,
  currency: string,
): AddOnTerms {
  const def = ADD_ONS[addOn];
  const on = def.perPlan[plan];
  if (on.kind === "included") return { sold: false, why: "included" };
  if (on.kind === "contract") return { sold: false, why: "contract" };
  if (on.kind === "not_sold") return { sold: false, why: "not_sold" };
  if (
    def.billing !== "plan_interval" ||
    def.launchState !== "live" ||
    def.needsDpia === true ||
    def.kind === "usage" ||
    def.kind === "one_off" ||
    def.kind === "capacity" ||
    on.setup !== undefined ||
    on.perUnit !== undefined ||
    on.includedUnits !== undefined
  )
    return { sold: false, why: "not_self_serve" };
  const cur = asCatalogueCurrency(currency);
  const monthly = cur ? addOnMonthlyMinor(addOn, plan, cur) : null;
  if (!cur || monthly === null) return { sold: false, why: "no_price" };
  return {
    sold: true,
    amountMinor: interval === "month" ? monthly : monthly * ANNUAL_MONTHS_CHARGED,
    currency: cur,
    interval,
  };
}

/** One add-on Subscription as billing sees it (ids, a status and dates only). */
export interface HeldAddOnSubscription {
  id: string;
  addOn: string;
  status: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

export interface AddOnSettlement {
  subscriptionRef: string;
  addOn: AddOnId;
  action: "cancel_now" | "cancel_at_period_end";
  /**
   * When the academy's add-on record ends: `now`, a date (the paid period's end), or null when the
   * downgrade rule (add-on-downgrade-rule.ts) already ends it.
   */
  endAt: "now" | Date | null;
  why: "plan_cancelled" | "included_on_plan" | "not_on_plan";
}

const LIVE = new Set(["active", "trialing", "past_due"]);
const GONE = new Set(["canceled", "incomplete_expired"]);

/** What the academy's add-on subscriptions need after its plan subscription changed. */
export function addOnSettlements(input: {
  plan: AcademyPlanId | null;
  planStatus: string | null;
  subs: readonly HeldAddOnSubscription[];
}): AddOnSettlement[] {
  const out: AddOnSettlement[] = [];
  for (const s of input.subs) {
    if (!isAddOnId(s.addOn) || GONE.has(s.status)) continue;
    if (input.planStatus && GONE.has(input.planStatus)) {
      out.push({
        subscriptionRef: s.id,
        addOn: s.addOn,
        action: "cancel_now",
        endAt: "now",
        why: "plan_cancelled",
      });
      continue;
    }
    if (!input.plan || !input.planStatus || !LIVE.has(input.planStatus)) continue;
    if (s.cancelAtPeriodEnd) continue;
    const kind = ADD_ONS[s.addOn].perPlan[input.plan].kind;
    if (kind === "price") continue;
    out.push(
      kind === "included"
        ? {
            subscriptionRef: s.id,
            addOn: s.addOn,
            action: "cancel_at_period_end",
            endAt: s.currentPeriodEnd ?? "now",
            why: "included_on_plan",
          }
        : {
            subscriptionRef: s.id,
            addOn: s.addOn,
            action: "cancel_at_period_end",
            endAt: null,
            why: "not_on_plan",
          },
    );
  }
  return out;
}
