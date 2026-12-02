/**
 * New section types of the "pricing" area of the 2026-11 redesign, and the shapes of the optional
 * fields the redesign adds to the five pricing sections of `../pricing.constant.ts` (each of those sections
 * gains one optional field whose type lives here). Mirrored in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/pricing.constant.ts`; components in
 * `apps/academorix/landing/src/components/land/sections/pricing/`.
 *
 * Numbers never live here: prices, allowances and counts come from the price book and the pricing
 * catalogue in `@academorix/domain`. These fields hold the words around them.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { IconKey } from "../icons.constant";
import type { ProductShot, ShipStatus } from "../land.constant";
import type { PriceTable, PricingCurrency } from "../pricing.constant";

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
  /**
   * The rows a card keeps on phones (LandPricingPhone board), in `rows` order; the support row
   * shows on phones only when this is empty. Empty = every row everywhere.
   */
  phoneRows?: PlanRowKey[];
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
  /**
   * Add-ons the visitor can switch on (LandPricingAddOns board). Each plan's price comes from the
   * pricing catalogue (AED, SAR and USD): a plan missing from `prices` does not sell it, so the
   * estimator moves to a plan that does.
   */
  addOns?: {
    /** Label over the switches ("Add-ons"). */
    label: string;
    items: PricingEstimatorAddOn[];
    /** Before a price that grows with use: "from {price}". */
    from: string;
    /** Shown instead of the switches in a currency the catalogue has no prices in. */
    unavailable: string;
  };
  /** Add-ons switched on when the page opens (ids of `addOns.items`). */
  initialAddOns?: string[];
  /** The result's rows: "Extra athletes", "VAT", "None charged", "A month, excluding VAT". */
  extraAthletes?: string;
  vat?: string;
  vatValue?: string;
  total?: string;
}

/** One add-on of the estimator: a switch and its price on each plan. */
export interface PricingEstimatorAddOn {
  /** The add-on's catalogue id (`ADD_ONS`). */
  id: string;
  label: string;
  /** Its monthly price on each plan that sells it; `included` on a plan that includes it. */
  prices: { plan: string; price?: PriceTable; included?: boolean }[];
  /** Its price grows with use (payroll employees): the switch reads "from {price}". */
  from?: boolean;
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
  /** Over the plan column: "Prices in {currency}" (the currency's plural name). */
  caption: string;
  /** Rows of the document's groups that carry a status chip beside their name ("White label" · coming). */
  statuses?: { feature: string; status: ShipStatus }[];
  /** Cells drawn with a check before their words ("Never counted", "Included for 25"), exact texts. */
  checkCells?: string[];
  /** Cells drawn with a dash before their words ("Needs Pro"), exact texts. */
  dashCells?: string[];
  /** A line under each group's name in the phone view ("Monthly and yearly"), by group name. */
  groupNotes?: { module: string; note: string }[];
  /** After the caption on phones: "Open a group to see its rows." */
  phoneHint?: string;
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
    /** The featured card's price line ("AED 29.00 a month"), from the pricing catalogue. */
    price?: string;
    /** The featured card's one sentence ("From Pro: no Powered by Academorix."). */
    summary?: string;
    /** Shown first; the others open under `more`. */
    featured?: boolean;
    /** The add-on page's slug (`/pricing/add-ons/<slug>`): the card's "How it works" link. */
    slug?: string;
    /**
     * The card's 136 px "moment" strip (LandPricingAddOns v52): a small drawn piece of the real
     * interface. `alt` names it for a screen reader; `words` are the sample texts it shows, read
     * by key in `src/components/land/sections/pricing/addon-moments.tsx`.
     */
    moment?: { alt: string; words: { key: string; text: string }[] };
  }[];
  /** The card's link to the add-on's own page: "How it works", and its accessible name ({name}). */
  how?: { label: string; aria: string };
  /** The disclosure that shows the other add-ons ("See every add-on"). */
  more?: string;
  /** A link beside the head ("See every add-on and compare plans" → `/pricing/add-ons`). */
  link?: LinkRef;
  /**
   * The teaser on `/pricing` (LandPricing board): only the featured cards, each a link to this
   * address, with its price line and one sentence; no disclosure. Unset: every card with its facts.
   */
  href?: string;
  /** The section's accessible name when it has no visible head ("Add-ons"). */
  label?: string;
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
  currentLabel: string;
  /** Short lines under the table. */
  points?: string[];
}

/**
 * `pricingBestPrice` — the best-price promise (LandPricingAddOns board): a dark band with the claim
 * on the reading-start side and an example month beside it. The example's amounts are rated by the
 * pricing catalogue (`cappedMonth`), never typed.
 */
export interface PricingBestPriceSection extends SectionBase {
  _type: "pricingBestPrice";
  title: string;
  body: string;
  status?: ShipStatus;
  example: {
    /** "An example month on Pro". */
    title: string;
    /** Beside the title: "Prices exclude VAT". */
    note?: string;
    rows: { label: string; value: string; strong?: boolean }[];
    /** Under the rows. */
    footer?: string;
  };
}

/**
 * `pricingFaq` — the questions before choosing (LandPricing board): the head and a line on the
 * reading-start side, the questions beside it, the first open.
 */
export interface PricingFaqSection extends SectionBase {
  _type: "pricingFaq";
  title: string;
  items: { q: string; a: string }[];
  /** Emit FAQPage JSON-LD for these questions (one per page). */
  structuredData?: boolean;
}

/**
 * `pricingHero` — a pricing page's own hero (LandPricing, LandPricingAddOns boards): the words on
 * the reading-start side (breadcrumb, eyebrow, the h1 with its marked words, a lead, actions and
 * small chips) and the page's own subject beside them: the plan picker with the bill preview on
 * `/pricing` (`picker`, live: prices from the page's plans section), the Apps shelf on
 * `/pricing/add-ons` (`shot`). `toast` is the one element lifted in front of it. No slanted panel.
 * "Start free trial" is never the lime action (owner, 15 Nov): an action without a variant is
 * drawn as the outline button.
 */
export interface PricingHeroSection extends SectionBase {
  _type: "pricingHero";
  title: string;
  body: string;
  /** "Pricing" › "Add-ons and plans compared"; the last crumb is this page. */
  breadcrumb?: { label: string; href?: string }[];
  /** The breadcrumb's accessible name ("Breadcrumb"). */
  breadcrumbLabel?: string;
  ctas?: Cta[];
  /** Small chips under the actions ("No card needed"), and their list's accessible name. */
  chips?: string[];
  chipsLabel?: string;
  picker?: PricingHeroPicker;
  shot?: ProductShot;
  /** The note lifted in front of the picture ("Over a limit? You are told, never blocked"). */
  toast?: { title: string; body: string };
}

/** The hero's plan picker and bill preview (a client island; numbers from the plans section). */
export interface PricingHeroPicker {
  /** "Plan picker". */
  title: string;
  /** The picker's accessible name (what it does). */
  label?: string;
  /** Over the slider: "Athletes on your busiest day". */
  athletesLabel: string;
  athletes: { min: number; max: number; step: number; initial: number };
  /** Fixed rows under the slider: branches and staff logins of the example academy. */
  branches: { label: string; value: number };
  staff: { label: string; value: number };
  /** Accessible name of the plan chips ("Plans"). */
  plansLabel: string;
  /** The fitting plan's chip: "{plan} fits". */
  fits: string;
  bill: {
    /** "Bill preview". */
    title: string;
    /** "{billing}, {currency}, excluding VAT". */
    sub: string;
    /** "{plan} plan". */
    planLine: string;
    /** "Athletes, {athletes} of {included}". */
    athletesLine: string;
    /** "Total a month". */
    total: string;
    /** "Fits {plan}". */
    fit: string;
    /** When no self-serve plan fits: "Enterprise, priced with you". */
    over: string;
  };
  /** One add-on on the bill (own domain) with its monthly price from the pricing catalogue. */
  addOn?: { label: string; price: PriceTable };
}

/**
 * `pricingFounding` — the founding offer on `/pricing` (LandPricing board, `#founding-offer`): the
 * words and points on the start side, the offer's plan card beside them. The words carry the
 * founding `{tokens}` (`{months}`, `{places}`, `{noticeDays}`, `{trialDays}`, `{plan}`), filled by
 * the component from the offer's live terms, and a price token for the list price; drawn only
 * while the offer is open (places remain).
 */
export interface PricingFoundingSection extends SectionBase {
  _type: "pricingFounding";
  title: string;
  body: string;
  points?: string[];
  apply: LinkRef;
  terms?: LinkRef;
  card: {
    plan: string;
    /** "Founding offer". */
    chip: string;
    /** The large figure: "{months}" (the free months; the offer charges nothing during them). */
    price: string;
    /** Beside it: "months free". */
    perMonth: string;
    /** "Then {{price:founding.founding_2026.list}} a month, with {noticeDays} days' notice. Prices exclude VAT." */
    note: string;
    rows: { label: string; value: string }[];
  };
}

/** `pricingNext` — the previous / next cards of the Pricing group, above the closing band. */
export interface PricingNextSection extends SectionBase {
  _type: "pricingNext";
}

export type LandPricingSection =
  | PricingHeroSection
  | PricingFoundingSection
  | PricingNextSection
  | PricingIncludedSection
  | PricingBandSection
  | PricingCurrenciesSection
  | PricingBestPriceSection
  | PricingFaqSection;
