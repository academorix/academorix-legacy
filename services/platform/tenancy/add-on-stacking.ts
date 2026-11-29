import {
  ACADEMY_PLAN_IDS,
  CATALOGUE_CURRENCIES,
  PLAN_CATALOGUE,
  SELF_SERVE_PLANS,
  stackingOffer,
  stackingOffers,
  type AcademyPlanId,
  type CatalogueCurrency,
  type StackingOffer,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";

import { can, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { quotedAdding } from "./add-on-sale-rule";
import { academyAddOnList } from "./add-ons";
import { billingCatalogue } from "./billing-catalogue";
import { getOrm } from "./orm";
import { planOf, planPrices, priceNow, pricingQuoteOf } from "./plans";
import { subscriptionRow } from "./subscription-row";

/*
 * Stacking governance (P23, ACA-769; the rule is `add-on-stacking.ts` in @academorix/domain): what
 * the add-ons an academy runs cost a month on its plan, against how much more a higher plan that
 * includes them costs. "These add-ons cost X a month; Business includes them for Y more."
 *
 *   GET  /tenancy/add-ons/stacking               the caller's academy (`settings.billing.manage`:
 *                                                it says what the academy pays); `adding` names
 *                                                add-ons about to be bought (checkout), so the line
 *                                                can show before the purchase. Self-serve plans only.
 *   POST /internal/tenancy/add-ons/stacking      the same for one academy, for Ops (support's
 *                                                operator console), every higher plan including
 *                                                Enterprise at its "from" price
 *
 * Prices are the academy's own quote (its price book and currency, the figures checkout charges);
 * add-on prices are the catalogue's in that currency. Display only: nothing is refused here. An
 * academy without a plan record, on a read-only plan, or quoted in a currency the add-on catalogue
 * has no prices for gets no comparison. Tenant ids come from the session or the calling service,
 * never from client input. Ids, plan ids and integer minor units only.
 */

export interface StackingOfferWire {
  /** The higher plan that includes the add-ons. */
  plan: string;
  /** The academy's add-ons that plan includes (catalogue ids, catalogue order). */
  addOns: string[];
  /** What those add-ons cost a month on the academy's plan, integer minor units. */
  stackedMonthlyMinor: number;
  /** How much more the higher plan costs a month, integer minor units (never below 0). */
  gapMonthlyMinor: number;
  /** The higher plan's monthly price as quoted to the academy (Enterprise: its "from" price). */
  planMonthlyMinor: number;
  /** True when the add-ons cost at least the step up: upgrading is the better deal. */
  passesGap: boolean;
  currency: string;
}

export interface AddOnStackingWire {
  /** The plan the add-ons are priced on; null when there is nothing to compare. */
  plan: string | null;
  /** The comparison to show (`stackingOffer`), or null. */
  offer: StackingOfferWire | null;
  /** Every higher plan that includes at least one of the add-ons, cheapest first. */
  offers: StackingOfferWire[];
}

const NONE: AddOnStackingWire = { plan: null, offer: null, offers: [] };

const asCurrency = (c: string): CatalogueCurrency | null => {
  const up = c.toUpperCase();
  return (CATALOGUE_CURRENCIES as readonly string[]).includes(up)
    ? (up as CatalogueCurrency)
    : null;
};

const toWire = (o: StackingOffer): StackingOfferWire => ({
  plan: o.plan,
  addOns: [...o.addOns],
  stackedMonthlyMinor: o.stackedMonthlyMinor,
  gapMonthlyMinor: o.gapMonthlyMinor,
  planMonthlyMinor: o.planMonthlyMinor,
  passesGap: o.passesGap,
  currency: o.currency,
});

/**
 * The stacking comparison of the academy `em` is bound to, for the add-ons it runs plus `adding`.
 * `targets` are the plans that may be offered.
 */
export async function stackingOf(
  em: EntityManager,
  addOns: readonly string[],
  targets: readonly AcademyPlanId[],
): Promise<AddOnStackingWire> {
  const s = await planOf(em);
  if (!s || s.status === "read_only") return NONE;
  const sub = await subscriptionRow(em);
  const now = priceNow();
  const quote = await pricingQuoteOf(em, sub, now);
  const currency = asCurrency(quote.currency);
  if (!currency) return NONE;
  const monthly: Partial<Record<AcademyPlanId, number | null>> = {};
  for (const p of planPrices(quote, sub, now, await billingCatalogue(now)))
    if (p.interval === "month" && p.currency.toUpperCase() === currency)
      monthly[p.plan as AcademyPlanId] = p.amountMinor;
  // Enterprise has no self-serve quote: Ops compares against its "from" price in the same currency.
  for (const p of ACADEMY_PLAN_IDS)
    if (!SELF_SERVE_PLANS.includes(p) && targets.includes(p))
      monthly[p] = PLAN_CATALOGUE[p].monthly[currency];
  const input = { plan: s.plan, addOns, currency, planMonthlyMinor: monthly, targets };
  const offer = stackingOffer(input);
  return {
    plan: s.plan,
    offer: offer ? toWire(offer) : null,
    offers: stackingOffers(input).map(toWire),
  };
}

/**
 * The running add-ons of one academy plus `adding` (each checked against the catalogue). An add-on
 * in `adding` that is Coming (the Ads connector, off sale since 28 Nov) cannot be bought, so it is
 * not quoted at checkout (`quotedAdding`); one the academy already runs is still counted.
 */
async function heldPlus(tenantId: string, adding: readonly string[]): Promise<string[]> {
  const list = await academyAddOnList(tenantId);
  const known = new Set<string>(list.map((x) => x.id));
  for (const id of adding)
    if (!known.has(id))
      throw coded.invalidArgument("tenancy_unknown_add_on", "not an add-on of the catalogue");
  return [...list.filter((x) => x.active).map((x) => x.id), ...quotedAdding(adding)];
}

/** At most this many add-ons may be named in one `adding` (the catalogue has fewer). */
const MAX_ADDING = 32;

/** `GET /tenancy/add-ons/stacking` — the caller's academy (checkout, Billing and usage). */
export const academyAddOnStacking = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/add-ons/stacking" },
  async (req: { adding?: Query<string[]> }): Promise<AddOnStackingWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.billing.manage", null))
        throw coded.permissionDenied(
          "tenancy_permission_denied",
          "you can't see what this academy pays for add-ons",
        );
      const adding = req.adding ?? [];
      if (adding.length > MAX_ADDING)
        throw coded.invalidArgument("tenancy_unknown_add_on", "too many add-ons named");
      const addOns = await heldPlus(a.tenantID, adding);
      return withTenant(await getOrm(), a, (em) => stackingOf(em, addOns, SELF_SERVE_PLANS));
    }),
);

/** `POST /internal/tenancy/add-ons/stacking` — one academy's comparison, for Ops (every plan). */
export const academyAddOnStackingInternal = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/stacking" },
  async (req: { tenantId: string }): Promise<AddOnStackingWire> =>
    guard(async () => {
      const addOns = await heldPlus(req.tenantId, []);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        stackingOf(em, addOns, ACADEMY_PLAN_IDS),
      );
    }),
);
