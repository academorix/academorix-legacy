import {
  ACADEMY_PLAN_IDS,
  ADD_ON_IDS,
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  CATALOGUE_CURRENCIES,
  currencyExponent,
  FOUNDING_OFFER_DEFAULTS,
  isAddOnComing,
  PRICE_BOOK_VERSIONS,
  priceBookVersionAt,
  quotedPeriodMinor,
  type AcademyPlanId,
  type CatalogueBook,
  type CatalogueCurrency,
  type FoundingOffer,
  type PriceBookVersion,
  type Prices,
} from "@academorix/domain";

import { LOCALES, type Locale } from "../../promotions/functions/promotion-rule.function";

/*
 * The public price book, pure: any `CatalogueBook` (the code's, or a stored version) turned into the
 * response the website reads. Amounts are integer minor units plus a two-decimal string per locale.
 * One builder for both sources, so the code book and a record version answer in the same shape.
 */

/**
 * Always two decimals (three for BHD / KWD / OMR), in the visitor's locale: "AED 449.00".
 *
 * Why not `formatMoney` (`@academorix/domain`, AGENTS.md rule 3): that one drops the decimals of a whole
 * amount ("AED 449"), and the owner's rule for the public price book is the fixed form on every price, so a
 * list never mixes "449" and "449.50". It uses the same `currencyExponent` and integer minor units; if
 * `formatMoney` gains a "fixed decimals" option this becomes a one-line call to it.
 */
export function formatFixed(amountMinor: number, currency: string, locale: Locale): string {
  const exp = currencyExponent(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(amountMinor / 10 ** exp);
}

export interface AmountWire {
  amountMinor: number;
  formatted: Record<Locale, string>;
}
export type AmountsWire = Partial<Record<CatalogueCurrency, AmountWire>>;

export function amountWire(minor: number, currency: CatalogueCurrency): AmountWire {
  return {
    amountMinor: minor,
    formatted: Object.fromEntries(
      LOCALES.map((l) => [l, formatFixed(minor, currency, l)]),
    ) as Record<Locale, string>,
  };
}

export function amountsWire(prices: Partial<Prices> | null | undefined): AmountsWire | null {
  if (!prices) return null;
  const out: AmountsWire = {};
  for (const c of CATALOGUE_CURRENCIES) {
    const v = prices[c];
    if (v !== undefined) out[c] = amountWire(v, c);
  }
  return out;
}

export interface CatalogueMeta {
  version: number;
  decidedOn: string | null;
  /** "code" (the price book in code) or "record" (an approved version). */
  source: "code" | "record";
  effectiveAt: string | null;
}

export interface PlanWire {
  id: string;
  /** Enterprise's price is "from". */
  priceFrom: boolean;
  monthly: AmountsWire | null;
  /** What a yearly period is charged (`annualMonthsCharged` months for twelve, per-month price rounded down to a whole unit). */
  yearly: AmountsWire | null;
  annualMonthsCharged: number;
  capacity: {
    athletes: number;
    athleteTolerancePct: number;
    academies: number;
    /** null = unlimited. */
    branches: number | null;
    staffLogins: number | null;
  };
  athleteOverage: AmountsWire | null;
  allowances: Record<string, number>;
  includedAddOns: string[];
  payFeeBps: number;
  support: { level: string; hoursEst: number; words: string };
  minimumTermMonths: number;
}

/** How an add-on stands on one plan: `kind` is included, price, contract or not_sold. */
export interface AddOnOnPlanWire {
  kind: string;
  amount?: AmountsWire | null;
  setup?: AmountsWire | null;
  includedUnits?: number | null;
  quantity?: number | null;
  perUnit?: AmountsWire | null;
}

export interface AddOnWire {
  id: string;
  name: string;
  kind: string;
  billing: string;
  minimumPlan: string | null;
  /** live = on sale now; soon / after_launch = not on sale yet; unlisted = never shown. */
  launchState: string;
  perPlan: Record<string, AddOnOnPlanWire>;
}

export interface PackWire {
  id: string;
  meter: string;
  units: number;
  billing: string;
  prices: AmountsWire | null;
}

export interface UsageWire {
  key: string;
  unit: string;
  per: number;
  allowance: string | null;
  overage: AmountsWire | null;
}

export interface FoundingOfferWire {
  key: string;
  plan: string;
  /** The monthly price during the offer per currency (0 while it is free, the default). */
  monthly: AmountsWire | null;
  /** The plan's list monthly price: what the academy pays after the free months. */
  list: AmountsWire | null;
  /** Months free from the start date (`foundingOffer.freeMonths`). */
  lockMonths: number;
  /** Places (`foundingOffer.places`). */
  maxGrants: number;
  /** Days of notice before the first charge (`foundingOffer.noticeDays`). */
  noticeDays: number;
  /** True when nothing is charged during the offer's months. */
  free: boolean;
  /** Places left: only a number the founding count returns; null when unknown (show none). */
  placesLeft: number | null;
}

export interface CatalogueWire {
  version: number;
  /** The day the owner decided this version (the code book's date, or the day a record version was approved). */
  decidedOn: string | null;
  /** "code" = the price book in code; "record" = an approved version. */
  source: string;
  effectiveAt: string | null;
  currencies: string[];
  locales: string[];
  plans: PlanWire[];
  addOns: AddOnWire[];
  packs: PackWire[];
  usage: UsageWire[];
  trial: {
    days: number;
    plan: string;
    cardNeeded: boolean;
    messagesHeld: boolean;
    /** The trial's athlete cap; null = no cap. */
    athletesHardStop: number | null;
    allowances: Record<string, number>;
  };
  foundingOffers: FoundingOfferWire[];
}

/**
 * `placesLeft` is per founding offer key; an offer with no entry (or null) has none to show.
 * `liveTerms` are the founding offer's terms in force (Ops-global settings, ACA-2135); without an
 * entry the book's own (the settings' defaults in the code book) are shown.
 * Yearly amounts are what a yearly period is CHARGED (`quotedPeriodMinor`, the function billing
 * uses: "ten months for twelve" with the per-month price rounded down to a whole unit), never a
 * multiplication of the monthly price made here.
 */
export function catalogueWire(
  book: CatalogueBook,
  meta: CatalogueMeta,
  placesLeft: Readonly<Record<string, number | null>>,
  at: Date = new Date(),
  /** The price books billing charges from (`billingCatalogueAt`); the code's when not given. */
  versions: readonly PriceBookVersion[] = PRICE_BOOK_VERSIONS,
  liveTerms: Readonly<Record<string, FoundingOffer>> = {},
): CatalogueWire {
  const A = amountsWire;
  const bookVersion = priceBookVersionAt(at, versions).version;
  const yearlyOf = (plan: AcademyPlanId, c: CatalogueCurrency): number =>
    quotedPeriodMinor(
      { book: "high", version: bookVersion, currency: c },
      plan,
      "year",
      versions,
    ) ?? book.plans[plan].monthly[c] * ANNUAL_MONTHS_CHARGED;
  const plans: PlanWire[] = ACADEMY_PLAN_IDS.map((id) => {
    const p = book.plans[id];
    return {
      id,
      priceFrom: p.priceFrom,
      monthly: A(p.monthly),
      yearly: A(
        Object.fromEntries(
          CATALOGUE_CURRENCIES.map((c) => [c, yearlyOf(id, c)]),
        ) as unknown as Prices,
      ),
      annualMonthsCharged: ANNUAL_MONTHS_CHARGED,
      capacity: {
        athletes: p.capacity.athletes,
        athleteTolerancePct: p.capacity.athleteTolerancePct,
        academies: p.capacity.academies,
        branches: p.capacity.branches,
        staffLogins: p.capacity.staffLogins,
      },
      athleteOverage: A(p.athleteOverage),
      allowances: { ...p.allowances },
      includedAddOns: [...p.includedAddOns],
      payFeeBps: p.payFeeBps,
      support: { level: p.support.level, hoursEst: p.support.hoursEst, words: p.support.words },
      minimumTermMonths: p.minimumTermMonths,
    };
  });
  const addOns: AddOnWire[] = ADD_ON_IDS.filter(
    (id) => book.addOns[id].launchState !== "unlisted",
  ).map((id) => {
    const a = book.addOns[id];
    return {
      id,
      name: a.name,
      kind: a.kind,
      billing: a.billing,
      minimumPlan: a.minimumPlan,
      // The code's Coming wins over a stored version's word (an older version still says live for
      // the Ads connector, CTO 28 Nov): a version may take an add-on off sale, never put one on it.
      launchState: isAddOnComing(id) ? ADD_ONS[id].launchState : a.launchState,
      perPlan: Object.fromEntries(
        ACADEMY_PLAN_IDS.map((pl) => {
          const on = a.perPlan[pl];
          if (on.kind === "price")
            return [
              pl,
              {
                kind: on.kind,
                amount: A(on.amount),
                setup: A(on.setup),
                includedUnits: on.includedUnits ?? null,
                perUnit: A(on.perUnit),
              },
            ];
          if (on.kind === "included")
            return [pl, { kind: on.kind, quantity: on.quantity ?? null, perUnit: A(on.perUnit) }];
          return [pl, { kind: on.kind }];
        }),
      ),
    };
  });
  const packs: PackWire[] = Object.values(book.packs).map((k) => ({
    id: k.id,
    meter: k.meter,
    units: k.units,
    billing: k.billing,
    prices: A(k.prices),
  }));
  const usage: UsageWire[] = Object.values(book.meters)
    .filter((m) => m.overage)
    .map((m) => ({
      key: m.key,
      unit: m.unit,
      per: m.per,
      allowance: m.allowance,
      overage: A(m.overage),
    }));
  const offers: FoundingOfferWire[] = Object.entries(book.foundingOffers).map(([key, stored]) => {
    // A stored version written before ACA-2135 has no price or notice: the defaults fill them.
    const o: FoundingOffer = liveTerms[key] ?? { ...FOUNDING_OFFER_DEFAULTS, ...stored };
    const monthly: Partial<Record<CatalogueCurrency, number>> = {};
    for (const c of CATALOGUE_CURRENCIES) monthly[c] = o.monthlyPriceMinor;
    return {
      key,
      plan: o.plan,
      monthly: A(monthly),
      list: A(book.plans[o.plan].monthly),
      lockMonths: o.lockMonths,
      maxGrants: o.maxGrants,
      noticeDays: o.noticeDays,
      free: o.monthlyPriceMinor === 0,
      placesLeft: placesLeft[key] ?? null,
    };
  });
  const t = book.trial;
  return {
    version: meta.version,
    decidedOn: meta.decidedOn,
    source: meta.source,
    effectiveAt: meta.effectiveAt,
    currencies: [...CATALOGUE_CURRENCIES],
    locales: [...LOCALES],
    plans,
    addOns,
    packs,
    usage,
    trial: {
      days: t.days,
      plan: t.plan,
      cardNeeded: t.cardNeeded,
      messagesHeld: t.messagesHeld,
      athletesHardStop: t.athletesHardStop,
      allowances: { ...t.allowances },
    },
    foundingOffers: offers,
  };
}
