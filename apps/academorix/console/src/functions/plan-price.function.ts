/*
 * Which price a screen shows for one plan and billing interval (backlog L13, review finding 4).
 * Settings → Plan, the billing card and the onboarding offer card all decide here, so they agree
 * with each other and with Stripe Checkout (the server charges the offer while it applies).
 *
 * The rule: when the server says the academy's founding offer applies (`offer.applies`) and the
 * plan is the offer's plan, the figure is the server's offer amount for that interval (`monthly`
 * or `yearly`, never computed here). Every other plan, and any offer that does not apply, shows the
 * list price the caller read from the academy's price book. Pure and tested
 * (`scripts/__tests__/plan-price.test.mjs`). Money stays integer minor units; screens format with
 * `formatMoney`. Nothing here holds a price.
 */

/** An amount as the server sends it: integer minor units and an ISO currency. */
export interface ServerAmount {
  amountMinor: number;
  currency: string;
}

/** The plan view's offer (`AcademyPlanView["offer"]`), the fields this decision reads. */
export interface PlanOfferFigures {
  plan: string;
  monthly: ServerAmount | null;
  yearly?: ServerAmount | null;
  lockedUntil?: string | null;
  applies: boolean;
}

export type PriceInterval = "month" | "year";

/** The figure to show: the offer's (with the date it is held until) or the list price. */
export type PlanPrice =
  | { source: "offer"; amountMinor: number; currency: string; lockedUntil: string | null }
  | { source: "list"; amountMinor: number; currency: string };

/**
 * One row of the plan view's `prices` (H1): what the server charges for a plan and interval now,
 * the same quote `subscribeAcademyPlan` uses. `held` marks a grandfathered price the academy keeps
 * while it stays on that plan.
 */
export interface ServerPlanPrice {
  plan: string;
  interval: PriceInterval;
  amountMinor: number | null;
  currency: string;
  held: boolean;
}

/**
 * The server's list charge for `plan` billed every `interval` (feed it to `planPrice` as the list
 * price), or null when the view doesn't price it. Screens never work a price out of the price
 * book themselves: a plan change is charged on the version in force, a running plan on its pin.
 */
export function serverListPrice(
  prices: readonly ServerPlanPrice[] | null | undefined,
  plan: string,
  interval: PriceInterval,
): ServerPlanPrice | null {
  return prices?.find((p) => p.plan === plan && p.interval === interval) ?? null;
}

/** Which first-charge sentence Settings → Plan shows before Checkout opens. */
export type FirstChargeKind = "trial" | "monthly" | "yearly";

/**
 * The first-charge sentence for an academy without a running subscription (D19, review
 * 2026-11-14), matching what Checkout does: a trial with more than 2 days left is carried into
 * Stripe and converts on its last day (Checkout can't anchor a trial); otherwise a monthly plan is
 * anchored on the 1st with a prorated first charge, and a yearly plan starts on the purchase day.
 */
export function firstChargeKind(
  status: string | null | undefined,
  daysLeft: number | null | undefined,
  interval: PriceInterval,
): FirstChargeKind {
  if (status === "trialing" && typeof daysLeft === "number" && daysLeft > 2) return "trial";
  return interval === "year" ? "yearly" : "monthly";
}

const wholeMinor = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

const usable = (a: ServerAmount | null | undefined): a is ServerAmount =>
  !!a && wholeMinor(a.amountMinor) && typeof a.currency === "string" && a.currency.length > 0;

/** True when the server says the offer prices this plan now. */
export function offerPricesPlan(
  offer: PlanOfferFigures | null | undefined,
  plan: string | null | undefined,
): offer is PlanOfferFigures {
  return !!offer && offer.applies === true && !!plan && offer.plan === plan;
}

/**
 * The price to show for `plan` billed every `interval`. `listMinor` / `listCurrency` are the
 * academy's list price for that plan and interval (`quotedPeriodMinor` on its price book).
 *
 * Null means show no figure: no list price for the plan, or an applying offer whose amount for the
 * interval is missing or not a whole number of minor units. An applying offer never falls back to
 * list price, because Stripe Checkout charges the offer.
 */
export function planPrice(
  offer: PlanOfferFigures | null | undefined,
  plan: string | null | undefined,
  interval: PriceInterval,
  listMinor: number | null | undefined,
  listCurrency: string,
): PlanPrice | null {
  if (offerPricesPlan(offer, plan)) {
    const figure = interval === "year" ? offer.yearly : offer.monthly;
    if (!usable(figure)) return null;
    return {
      source: "offer",
      amountMinor: figure.amountMinor,
      currency: figure.currency,
      lockedUntil: typeof offer.lockedUntil === "string" ? offer.lockedUntil : null,
    };
  }
  if (!wholeMinor(listMinor) || !listCurrency) return null;
  return { source: "list", amountMinor: listMinor, currency: listCurrency };
}

/**
 * The date an offer price is held until, in the reader's language (long date), or null when the
 * server sent none or an unreadable one.
 */
export function heldUntilLabel(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(d);
}
