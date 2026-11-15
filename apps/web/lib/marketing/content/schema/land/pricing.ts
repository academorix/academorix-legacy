/**
 * New section types of the "pricing" area of the 2026-11 redesign, and the shapes of the optional
 * fields the redesign adds to the five pricing sections of `../pricing.ts` (each of those sections
 * gains one optional field whose type lives here). Mirrored in
 * `apps/studio/schemaTypes/sections/land/pricing.ts`; components in
 * `apps/web/components/land/sections/pricing/`.
 *
 * Numbers never live here: prices, allowances and counts come from the price book and the pricing
 * catalogue in `@academorix/domain`. These fields hold the words around them.
 */
import type { LinkRef, SectionBase } from "../core";
import type { IconKey } from "../icons";
import type { ShipStatus } from "../land";
import type { PricingCurrency } from "../pricing";

/* ---------------------------------------------------------- fields on the existing sections */

/** A row of a plan card; its value comes from the plan and the price list. */
export type PlanRowKey =
  | "athletes"
  | "branches"
  | "academies"
  | "staff"
  | "aiCredits"
  | "storage"
  | "cardFee";

/**
 * The words of the display-currency picker beside the page head (LandPricingCurrencies board): a
 * picker without search (seven options), grouped, with the reason the currency was chosen.
 */
export interface PricingCurrencyWords {
  /** The picker's accessible name and the phone sheet's heading ("Currency"). */
  label: string;
  /** The trigger's text: "{code}, {name}". */
  trigger: string;
  /** Groups of the list, in order ("Gulf": the six Gulf currencies; "Elsewhere": USD). */
  groups: { label: string; currencies: PricingCurrency[] }[];
  /**
   * Each currency's name ("UAE dirham", on the trigger), its longer name in the list and the table
   * when it needs one ("US dollar, everywhere else"), its plural ("UAE dirhams") and its country.
   */
  names: {
    currency: PricingCurrency;
    name: string;
    long?: string;
    plural: string;
    country?: string;
  }[];
  /** When the currency comes from the visitor's country: "Shown in {currency} because you are visiting from {country}." */
  geoNote: string;
  /** Always under the list: "You are billed in the currency of the country your academy signs up in." */
  billedNote: string;
  /** The phone sheet's close button ("Close"). */
  close: string;
}

/** `pricingPlans.land` — the words of the 2026-11 plan cards (the founding callout is the founding area's). */
export interface PricingPlansLand {
  /** The rows of each card, in order, with their labels ("Athletes", "AI credits a month"). */
  rows: { key: PlanRowKey; label: string }[];
  /** Label of the support row ("Support"). */
  supportLabel: string;
  /** Support on each plan in a few words, by plan id ("Email", "Chat", "Named manager"). */
  support: { id: string; text: string }[];
  /** Label over each card's included add-ons (the plan's `features`), e.g. "Apps included". */
  appsLabel: string;
  /** After a price: "a month". */
  perMonth: string;
  /** Before a price agreed with the academy: "from". */
  from: string;
  /** Under a monthly price: "{price} a month if billed yearly". */
  yearlyLine: string;
  /** Under a yearly price: "{price} a month if billed monthly". */
  monthlyLine: string;
  /** Under the Enterprise price: "12 months minimum, yearly price agreed". */
  contractLine: string;
  /** Under the billing and currency switches. */
  headNote?: string;
  /** The display-currency picker's words; without it the site-wide picker is shown. */
  currency?: PricingCurrencyWords;
}

/** `pricingEstimator.land` — staff logins, the result's words and the trial link. */
export interface PricingEstimatorLand {
  staff: { label: string; min: number; max: number; step: number; initial: number };
  /** Accessible names of the stepper buttons ("Fewer", "More"). */
  fewer: string;
  more: string;
  /** Label beside the billing switch ("Billing"). */
  billingLabel: string;
  /** The result's chip label ("Best fit"). */
  bestFit: string;
  /** After the price: "a month". */
  perMonth: string;
  /** "{plan} plan, {athletes} of {included} athletes". */
  planLine: string;
  /** "{plan} plan" (a plan with unlimited athletes). */
  planOnly: string;
  /** "About {price} an athlete." */
  perAthlete: string;
  /** "Card fee on family payments: {fee}." */
  cardFee: string;
  /** "{plan} would cost {price} for the same academy." */
  nextPlan: string;
  /** "Start free trial" (`console:/sign-up`); the chosen plan is added to it. */
  trial: LinkRef;
}

/** `pricingComparison.priceGroup` — the first group, priced in the visitor's currency. */
export interface PricingComparePriceGroup {
  title: string;
  /** Row labels. */
  monthly: string;
  yearly: string;
  term: string;
  /** Cells. */
  agreed: string;
  termMonthly: string;
  /** "{count} months". */
  termMonths: string;
  /** Over the plan column: "Prices in {currency}". */
  caption: string;
}

/** `pricingAddOns.land` — the 2026-11 add-on cards. */
export interface PricingAddOnsLand {
  /** Presentation of each add-on of `items`, by its id. */
  items: {
    id: string;
    icon?: IconKey;
    status?: ShipStatus;
    /** Short facts under the card ("Included on" · "Pro, Business, Enterprise"). */
    facts?: { label: string; value: string }[];
    /** Shown first; the others open under `more`. */
    featured?: boolean;
  }[];
  /** The disclosure that shows the other add-ons ("See every add-on"). */
  more?: string;
  /** A link beside the head ("Compare every plan" → `#compare`). */
  link?: LinkRef;
}

/** `pricingEnterprise.card` — the Enterprise card beside the words. */
export interface PricingEnterpriseCard {
  /** The plan whose "from" price it shows (a plan id of the page's `pricingPlans`). */
  id: string;
  from: string;
  perMonth: string;
  note: string;
  link?: LinkRef;
}

/* --------------------------------------------------------------------------- new sections */

/** `pricingIncluded` — what every plan includes, as cards, with a line for the rest. */
export interface PricingIncludedSection extends SectionBase {
  _type: "pricingIncluded";
  items: {
    title: string;
    body: string;
    icon?: IconKey;
    /** Draw the Academorix AI mark instead of an icon. */
    ai?: boolean;
    status?: ShipStatus;
  }[];
  /** "Also on every plan: …" */
  note?: string;
}

/** `pricingBand` — a dark band: a short claim, one sentence, chips and a footnote. */
export interface PricingBandSection extends SectionBase {
  _type: "pricingBand";
  title: string;
  body: string;
  chips?: string[];
  note?: string;
  status?: ShipStatus;
}

/**
 * `pricingCurrencies` — every plan in every currency the price book carries (LandPricingCurrencies
 * board): a table on wide screens, one card per currency on phones, the visitor's currency marked.
 * Plans and prices come from the page's `pricingPlans` (the price book); names from its
 * `land.currency`.
 */
export interface PricingCurrenciesSection extends SectionBase {
  _type: "pricingCurrencies";
  /** Heading of the first column ("Currency"). */
  columnLabel: string;
  /** Under a monthly price: "{price} yearly" (the per-month price on yearly billing). */
  yearlyLine: string;
  /** An agreed price: "from {price}". */
  fromLine: string;
  /** Under an agreed price: "yearly price agreed". */
  agreed: string;
  /** Beside the visitor's own currency ("Shown above"). */
  current: string;
  /** Short lines under the table. */
  points?: string[];
}

export type LandPricingSection =
  | PricingIncludedSection
  | PricingBandSection
  | PricingCurrenciesSection;
