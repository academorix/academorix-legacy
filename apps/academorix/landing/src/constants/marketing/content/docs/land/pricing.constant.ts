/**
 * Documents of the "pricing" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it:
 * this `page.pricing` replaces the one in `../pricing.ts`, keeping every section that is still true
 * and restructuring it to the canvas v43 boards (batch v21-4): `/pricing` (LandPricing P1–P3,
 * LandPricingPhone P1–P5, LandPricingCurrencies) and the new `/pricing/add-ons` (LandPricingAddOns
 * P1–P3: every add-on, the best-price promise, the estimator and the full comparison).
 *
 * Owner rules of 15 Nov shown here over the price book: your own domain is a priced add-on on every
 * plan (the catalogue still includes it from Pro: `OWN_DOMAIN`), safeguarding is on every plan,
 * "Start free trial" is never the lime action, the Showcase add-on reads "price shown at checkout".
 *
 * Numbers come from code: plan prices from the price book version checkouts quote
 * (`@academorix/domain` price books), limits, storage, payment fee and allowances from
 * `ACADEMY_PLANS` / `PLAN_CATALOGUE`, add-on prices and inclusion from `ADD_ONS` (the pricing
 * catalogue, D1–D29 accepted 2026-11-15, AED), usage prices from `METERS`, the example month from
 * the catalogue's rater (`cappedMonth`), the trial from `TRIAL_*`. Canvas v22 (LandPricing,
 * LandPricingAddOns, LandPricingCurrencies, LandPricingPhone) showed add-on prices with a "Coming"
 * chip; since the owner's review (16 Nov: every add-on is day one) no add-on card carries one.
 *
 * Academorix prices exclude VAT, and VAT is added where the law requires it (`VAT_NOTE`; the owner's
 * landing-claims decision of 29 Nov 2026, confirmed by the CTO on 2 Dec 2026, ACA-3112; it replaces
 * the 15 Nov wording). No page claims that VAT is waived, and none says "before VAT".
 * What families pay is set by their academy and includes any VAT it charges.
 *
 * The display currency (LandPricingCurrencies board): a picker without search beside the page head
 * (`pricingPlans.land.currency`) and a section with every plan in every currency of the price book
 * (`pricingCurrencies`).
 */
import {
  ACADEMY_PLANS,
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_KEY,
  MOST_POPULAR_PLAN,
  PLAN_CATALOGUE,
  TRIAL_PLAN,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  isAddOnComing,
  type AcademyPlanId,
  type AddOnId,
  type PriceQuote,
} from "../../../../../functions/marketing/plan-facts.function";

import {
  EXAMPLE_PAYROLL,
  EXAMPLE_PLAN,
  EXAMPLE_UP,
  EXTRA_BRANCHES,
  EXTRA_STAFF,
  exampleHasAdjustment,
} from "../../../prices/example.constant";
import {
  isAddOnNotConfigured,
  isChannelNotConfigured,
} from "../../../../../functions/marketing/production-config.function";
import { CURRENCY, amount as amountTok, price as priceTok } from "../../../prices/tokens.constant";
import { DEMO_HREF, START_TRIAL_HREF } from "../../../../../functions/marketing/site.function";
import type {
  AnyDoc,
  PageDoc,
  PriceTable,
  PricingAddOnsLand,
  PricingCell,
  PricingPlan,
  ShipStatus,
} from "../../schema";
import { TRIAL_DAYS_TOKEN, planValue } from "../../../prices/plan-tokens.constant";
import { ADDON_OF, NOT_ON_SALE, type AddOnSlug } from "./addons-prices.constant";

/* ------------------------------------------------------------------------ prices and limits */

/** The currencies the price book carries for the Gulf (`high`) book, in the page's order. */
const BOOK_CURRENCIES = ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"] as const;

/** When the page is built: the moment its prices are quoted at. */
const BUILT_AT = new Date();

const versionFor = (currency: string): number | null =>
  quotableVersionAt(BUILT_AT, "high", currency)?.version ?? null;

/** A price table from the price book, each currency on the version checkouts quote it on. */
const fromBook = (usd: number, amount: (q: PriceQuote) => number | null): PriceTable => {
  const usdVersion = versionFor("USD");
  const bookUsd =
    usdVersion === null ? null : amount({ book: "high", version: usdVersion, currency: "USD" });
  const table: PriceTable = { AED: 0, SAR: 0, USD: bookUsd ?? usd };
  for (const currency of BOOK_CURRENCIES) {
    const version = versionFor(currency) ?? priceBookVersionAt(BUILT_AT).version;
    const minor = amount({ book: "high", version, currency });
    if (minor === null) throw new Error(`price book v${version} has no ${currency} price`);
    table[currency] = minor;
  }
  return table;
};

/** A plan's monthly price from the price book; `usd` (cents) only while no book authors USD. */
const monthly = (plan: AcademyPlanId, usd: number): PriceTable =>
  fromBook(usd, (q) => quotedMonthlyMinor(q, plan));

/** A plan's per-month price on yearly billing (a year of the book's price / 12). */
const yearly = (plan: AcademyPlanId, usd: number): PriceTable =>
  fromBook(usd, (q) => {
    const year = quotedPeriodMinor(q, plan, "year");
    return year === null ? null : year / 12;
  });

const PLAN_IDS = ["starter", "pro", "business", "enterprise"] as const satisfies AcademyPlanId[];
const NAME = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].name;

const storageGb = (plan: AcademyPlanId): number | null => {
  const bytes = ACADEMY_PLANS[plan].storageBytes;
  return bytes === null ? null : bytes / 1024 ** 3;
};

const n = (value: number) => value.toLocaleString("en-US");
const count = (value: number, one: string, many: string) =>
  `${n(value)} ${value === 1 ? one : many}`;
/** A plan value's token and its noun, the noun chosen by the plan tables' figure. */
const countOf = (key: string, value: number, one: string, many: string) =>
  `${planValue(key)} ${value === 1 ? one : many}`;

/** A plan's limits: the card's numeric fields and its summary line. */
const limits = (plan: AcademyPlanId) => {
  const { athletes, branches, staffLogins } = ACADEMY_PLANS[plan].limits;
  const parts = [
    athletes === null
      ? "unlimited athletes"
      : countOf(`${plan}.athletes`, athletes, "athlete", "athletes"),
    branches === null
      ? "unlimited branches"
      : countOf(`${plan}.branches`, branches, "branch", "branches"),
    staffLogins === null
      ? "unlimited staff logins"
      : countOf(`${plan}.staff_logins`, staffLogins, "staff login", "staff logins"),
  ];
  return {
    limits: parts.join(" · "),
    includedAthletes: athletes,
    maxBranches: branches,
    staffLogins,
  };
};

/** The plan the free trial runs on, and its limits. */
const TRIAL_PLAN_NAME = NAME(TRIAL_PLAN);
const TRIAL_LIMITS = ACADEMY_PLANS[TRIAL_PLAN].limits;
const TRIAL_ATHLETES = countOf(
  `${TRIAL_PLAN}.athletes`,
  TRIAL_LIMITS.athletes ?? 0,
  "athlete",
  "athletes",
);

const ENTERPRISE_TERM = planValue("enterprise.term_months");

/** The VAT line every price display carries (the VAT rule, ACA-3112). */
export const VAT_NOTE = "Prices exclude VAT; VAT is added where the law requires it.";

/** Academies one subscription includes, by plan (`ACADEMY_PLANS[…].organization`). */
const ACADEMIES = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].organization.academies;

/* ------------------------------------------------------------ the catalogue, in words */

/**
 * Every amount this document prints is a price TOKEN (`src/constants/marketing/prices/tokens.constant.ts`): the
 * content loader fills it from the public catalogue, in the visitor's currency, with the currency's
 * own decimals. Nothing here formats or types a price.
 */
const tok = (key: string) => priceTok(key);
const tokAmount = (key: string) => amountTok(key);

/** An add-on on a plan (`ADD_ONS`, the pricing catalogue). */
const on = (id: AddOnId, plan: AcademyPlanId) => ADD_ONS[id].perPlan[plan];
/** Its flat AED price on a plan, or null when the plan does not sell it for a price (structure only). */
const aedOn = (id: AddOnId, plan: AcademyPlanId): number | null => {
  const a = on(id, plan);
  return a.kind === "price" ? a.amount.AED : null;
};
/** The token of its flat price on a plan; throws when the plan does not sell it. */
const priceOn = (id: AddOnId, plan: AcademyPlanId): string => {
  if (aedOn(id, plan) === null) throw new Error(`${id} has no price on ${plan}`);
  return `addon.${id}.${plan}`;
};
/** The token of its set-up fee (the first plan that charges one). */
const setupOf = (id: AddOnId): string => {
  for (const plan of PLAN_IDS) {
    const a = on(id, plan);
    if (a.kind === "price" && a.setup) return `addon.${id}.${plan}.setup`;
  }
  throw new Error(`${id} has no set-up fee`);
};
/** The token of the add-on's price for each unit past those on a plan. */
const perUnitOn = (id: AddOnId, plan: AcademyPlanId): string => {
  const a = on(id, plan);
  const v = a.kind === "price" || a.kind === "included" ? a.perUnit?.AED : undefined;
  if (v === undefined) throw new Error(`${id} has no unit price on ${plan}`);
  return `addon.${id}.${plan}.unit`;
};
/** "Pro or higher" / "Any plan" from an add-on's minimum plan. */
const needs = (id: AddOnId) => {
  const min = ADD_ONS[id].minimumPlan;
  return !min || min === "starter" ? "Any plan" : `${NAME(min)} or higher`;
};
/** The plans that include an add-on, by name ("Business, Enterprise"), or "No plan includes it". */
const includedOn = (id: AddOnId) =>
  PLAN_IDS.filter((p) => on(id, p).kind === "included")
    .map(NAME)
    .join(", ") || "No plan includes it";
/** "<price> on Pro, <amount> on Business" for the plans that sell it. */
const pricesOn = (id: AddOnId, suffix = "") => {
  const sold = PLAN_IDS.filter((p) => aedOn(id, p) !== null);
  return sold
    .map((p, i) => {
      const key = priceOn(id, p);
      return `${i === 0 ? tok(key) : tokAmount(key)}${suffix} on ${NAME(p)}`;
    })
    .join(", ");
};
/** One plan's price of an add-on in the estimator: its monthly price, or included. */
type EstimatorPrice = { plan: string; price?: PriceTable; included?: boolean };

/** The add-on's monthly price on each plan, as the estimator reads it (AED, SAR, USD). */
const estimatorPrices = (id: AddOnId): EstimatorPrice[] =>
  PLAN_IDS.flatMap((plan): EstimatorPrice[] => {
    // Owner rule (15 Nov): your own domain is the same priced add-on on every plan.
    if (id === "own_domain") return [{ plan, price: { ...OWN_DOMAIN.amount } }];
    const a = on(id, plan);
    if (a.kind === "included") return [{ plan, included: true }];
    if (a.kind === "price") return [{ plan, price: { ...a.amount } }];
    return [];
  });

/**
 * Your own domain (owner, 15 Nov 2026): a priced add-on on EVERY plan, never included. The price
 * book still includes it from Pro (`ADD_ONS.own_domain.perPlan.pro` is "included"); until its
 * owners change it the page shows the owner's rule with the catalogue's own price (Starter's), and
 * the conflict is reported. `OWN_DOMAIN.amount` is that price table (AED, SAR, USD).
 */
const OWN_DOMAIN = (() => {
  const a = on("own_domain", "starter");
  if (a.kind !== "price") throw new Error("own_domain has no price on starter");
  return { amount: a.amount, aed: a.amount.AED };
})();

/** A plan's card fee as a plan-value token and its sign: "{{plan:pro.fee_pct}}%" ("1%"). */
const fee = (plan: AcademyPlanId) => `${planValue(`${plan}.fee_pct`)}%`;
const FEES = PLAN_IDS.map((p) => `${fee(p)} on ${NAME(p)}`);
const FEE_LIST = `${FEES.slice(0, -1).join(", ")} and ${FEES.at(-1)}`;

/** The share above a plan's athletes that is never billed (5%), and the price past it. */
const TOLERANCE = planValue("plans.tolerance_pct");
const OVERAGE_LINE = `${tok("plan.starter.overage")}, ${PLAN_IDS.slice(1, -1)
  .map((p) => tokAmount(`plan.${p}.overage`))
  .join(", ")} or ${tokAmount("plan.enterprise.overage")}`;

/** A plan's extra-athlete price as a price table (the catalogue authors AED, SAR and USD). */
const overage = (plan: AcademyPlanId): PriceTable => ({
  ...PLAN_CATALOGUE[plan].athleteOverage,
});

/** Footage hours of Video Analytics a month on a plan (a plan-value token). */
const footageHours = (plan: AcademyPlanId) => planValue(`${plan}.video_hours`);

/* ---------------------------------------------------------------- comparison and add-ons */

/** A comparison row: true = "yes", false = "no", anything else is text. */
const row = (feature: string, ...cells: (boolean | string)[]) => ({
  feature,
  values: cells.map((c): PricingCell => (c === true ? "yes" : c === false ? "no" : { text: c })),
});
const perPlan = (feature: string, cell: (plan: AcademyPlanId) => boolean | string) =>
  row(feature, ...PLAN_IDS.map(cell));

/** How an add-on stands on a plan in the comparison: its price a month, included, or what it needs. */
const addOnCell = (id: AddOnId, plan: AcademyPlanId): boolean | string => {
  const a = on(id, plan);
  const def = ADD_ONS[id];
  // Off sale (the Ads connector, CTO 28 Nov): no price and no "included" on any plan.
  if (isAddOnComing(id)) return NOT_ON_SALE;
  switch (a.kind) {
    case "not_sold":
      return def.minimumPlan ? `Needs ${NAME(def.minimumPlan)}` : "Not available";
    case "contract":
      return "By contract";
    case "included":
      if (def.kind === "capacity") return "Unlimited";
      return a.quantity && def.unitMeter
        ? `Included for ${planValue(`addon.${id}.${plan}.included`)}`
        : true;
    case "price":
      return a.includedUnits
        ? `${tok(priceOn(id, plan))} for ${planValue(`addon.${id}.${plan}.included`)}`
        : tok(priceOn(id, plan));
  }
};

/** The employees payroll includes on a plan, and the developer API's requests (plan-value tokens). */
const payrollFor = (plan: AcademyPlanId) => planValue(`addon.payroll.${plan}.included`);
const apiFor = (plan: AcademyPlanId) => planValue(`addon.developer_api.${plan}.included`);

const SUPPORT: Record<AcademyPlanId, { card: string; table: string }> = {
  starter: { card: "Email", table: "Email, 2 working days" },
  pro: { card: "Chat", table: "Chat, 1 working day" },
  business: { card: "Priority, phone", table: "Priority, same day" },
  enterprise: { card: "Named manager", table: "Named manager" },
};

/** What each plan's card says it adds ("Apps included"), from what the catalogue includes. */
const APPS: Record<AcademyPlanId, string> = {
  starter: "Academy look and e-signatures.",
  // Owner rule: your own domain is an add-on on every plan, so no card lists it as included.
  pro: "Academy look and e-signatures.",
  business: `Adds white label, own email sender, payroll for ${payrollFor("business")} and the developer API.`,
  enterprise: `Adds live streaming, premium support, guided onboarding and payroll for ${payrollFor("enterprise")}.`,
};

/** "<price> a month": your own domain on every plan (owner rule, Starter's price from the catalogue). */
const DOMAIN_LINE = `${tok("addon.own_domain.starter")} a month`;

/** Comparison cells shown with a check or a dash beside their words (exact texts). */
const CHECK_CELLS = [
  "Never counted",
  ...PLAN_IDS.map((p) => addOnCell("payroll", p)).filter(
    (c): c is string => typeof c === "string" && c.startsWith("Included"),
  ),
];
const DASH_CELLS = [
  ...new Set(
    PLAN_IDS.flatMap((p) =>
      (
        [
          "white_label",
          "developer_api",
          "live_streaming",
          "branded_app",
          "ads_connector",
          "extra_academy",
        ] as AddOnId[]
      ).map((id) => addOnCell(id, p)),
    ).filter((c): c is string => typeof c === "string" && c.startsWith("Needs")),
  ),
];

/* ------------------------------------------------------------- the best-price example */

/**
 * An example month on Pro (LandPricingAddOns board), rated by the catalogue's own rater and capped
 * at what Business would bill (`cappedMonth`, G6). The usage is an illustration, not a customer.
 */
const EXAMPLE_ROWS = [
  { label: `${NAME(EXAMPLE_PLAN)} plan`, value: tok("example.plan") },
  {
    label: `White label, own email sender, ${EXTRA_BRANCHES === 1 ? "extra branch" : `${n(EXTRA_BRANCHES)} extra branches`} and ${count(EXTRA_STAFF, "staff login", "staff logins")}`,
    value: tok("example.addons"),
  },
  {
    label: `Payroll and WPS for ${n(EXAMPLE_PAYROLL)} employees`,
    value: tok("example.payroll"),
  },
  {
    label: "Use above the allowances",
    value: tok("example.use"),
  },
  { label: "Subtotal", value: tok("example.subtotal"), strong: true },
  ...(exampleHasAdjustment()
    ? [
        {
          label: `Best-price adjustment: ${NAME(EXAMPLE_UP)} would bill ${tok("example.next")}`,
          value: `-${tok("example.adjustment")}`,
        },
      ]
    : []),
  { label: "You pay", value: tok("example.total"), strong: true },
];

/* ------------------------------------------------------------------- the founding offer */

/**
 * The founding offer (owner, 23 Nov 2026, ACA-2135): free months on its plan for the first
 * academies to sign up, with no card, then the plan's list price with a card asked for before the
 * first charge; no founding price and no closing date. Its terms are Ops settings, so the words carry the founding
 * `{tokens}` (`{months}`, `{places}`, `{noticeDays}`, `{trialDays}`, `{plan}`) the section fills
 * from the live catalogue (`src/components/land/sections/founding/offer.ts`); the plan's limits come
 * from the code's default plan.
 */
const OFFER = FOUNDING_OFFER_DEFAULTS;
/** The plan's list price after the free months (a price token: the visitor's currency). */
const OFFER_LIST = tok(`founding.${FOUNDING_OFFER_KEY}.list`);
const OFFER_PLAN = ACADEMY_PLANS[OFFER.plan];

/* -------------------------------------------------------------------------------- document */

/** The catalogue's USD price, used only while no price book version authors USD. */
const usdMonthly = (plan: AcademyPlanId) => PLAN_CATALOGUE[plan].monthly.USD;
const usdYearly = (plan: AcademyPlanId) =>
  Math.round((PLAN_CATALOGUE[plan].monthly.USD * ANNUAL_MONTHS_CHARGED) / 12);

const PLAN_CARD = (
  plan: AcademyPlanId,
  forWho: string,
  cta: { label: string; href: string },
): PricingPlan => ({
  id: plan,
  name: NAME(plan),
  forWho,
  monthly: plan === "enterprise" ? null : monthly(plan, usdMonthly(plan)),
  yearly: plan === "enterprise" ? null : yearly(plan, usdYearly(plan)),
  ...(plan === "enterprise" ? { fromPrice: monthly(plan, usdMonthly(plan)) } : {}),
  ...limits(plan),
  overage: overage(plan),
  paymentFeeBps: ACADEMY_PLANS[plan].payFeeBps,
  storageGb: storageGb(plan),
  features: [APPS[plan]],
  cta,
});

const TRIAL_LABEL = `Start ${TRIAL_DAYS_TOKEN}-day free trial`;
/** "Start free trial" is never the lime action (owner, 15 Nov): always the secondary button. */
const TRIAL_CTA = { label: TRIAL_LABEL, href: START_TRIAL_HREF, variant: "secondary" as const };
const ADD_ONS_HREF = "/pricing/add-ons";
const VAT_FINE = `Own domain ${DOMAIN_LINE}, on every plan. Prices exclude VAT; VAT is added where the law requires it.`;

/** The plans (`pricingPlans`): the source of plans and regions for every priced section. */
const PLANS_SECTION = {
  _type: "pricingPlans",
  _key: "plans",
  anchor: "plans",
  eyebrow: "Plans",
  title: `${planValue("plans.count", "Word")} plans, sized to your academy`,
  annualMonthsCharged: ANNUAL_MONTHS_CHARGED,
  regions: [
    {
      currency: "AED",
      label: "AED",
      region: "United Arab Emirates",
      taxNote: "Prices in UAE dirhams.",
    },
    {
      currency: "SAR",
      label: "SAR",
      region: "Saudi Arabia",
      taxNote: "Prices in Saudi riyals.",
    },
    { currency: "QAR", label: "QAR", region: "Qatar", taxNote: "Prices in Qatari riyals." },
    { currency: "KWD", label: "KWD", region: "Kuwait", taxNote: "Prices in Kuwaiti dinars." },
    {
      currency: "BHD",
      label: "BHD",
      region: "Bahrain",
      taxNote: "Prices in Bahraini dinars.",
    },
    { currency: "OMR", label: "OMR", region: "Oman", taxNote: "Prices in Omani rials." },
    {
      currency: "USD",
      label: "USD",
      region: "Other regions",
      taxNote: "Prices in US dollars.",
    },
  ],
  plans: [
    PLAN_CARD("starter", "Small academies getting off spreadsheets.", {
      label: "Start free trial",
      href: `${START_TRIAL_HREF}?plan=starter`,
    }),
    {
      ...PLAN_CARD("pro", "Growing academies with more squads and programmes.", {
        label: "Start free trial",
        href: `${START_TRIAL_HREF}?plan=pro`,
      }),
      // MOST_POPULAR_PLAN in @academorix/domain; the free trial runs on this plan too.
      featured: MOST_POPULAR_PLAN === "pro",
      badge: "Most popular",
    },
    PLAN_CARD("business", "Multi-branch academies.", {
      label: "Start free trial",
      href: `${START_TRIAL_HREF}?plan=business`,
    }),
    PLAN_CARD("enterprise", "Groups, federations and schools.", {
      label: "Talk to sales",
      href: "/demo?plan=enterprise",
    }),
  ],
  assurances: [
    "No card needed",
    "No setup fee",
    "Monthly plans cancel any time",
    "Free for families to use",
  ],
  trialBand: {
    title: `${TRIAL_DAYS_TOKEN} days free, on ${TRIAL_PLAN_NAME}`,
    body: "Set up with your own teams and times. After the trial the academy is read-only until you choose a plan.",
    cta: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
  },
  land: {
    rows: [
      { key: "athletes", label: "Athletes" },
      { key: "branches", label: "Branches" },
      { key: "academies", label: "Academies" },
      { key: "staff", label: "Staff logins" },
      { key: "aiCredits", label: "AI credits a month" },
      { key: "storage", label: "Storage" },
      { key: "cardFee", label: "Card fee" },
    ],
    phoneRows: ["athletes", "branches", "staff", "aiCredits", "cardFee"],
    supportLabel: "Support",
    support: PLAN_IDS.map((id) => ({ id, text: SUPPORT[id].card })),
    appsLabel: "Apps included",
    perMonth: "a month",
    from: "from",
    yearlyLine: "{price} a month if billed yearly",
    monthlyLine: "{price} a month if billed monthly",
    contractLine: `${ENTERPRISE_TERM} months minimum, yearly price agreed`,
    headNote: `Prices exclude VAT. Also priced in ${BOOK_CURRENCIES.slice(1, -1).join(", ")} and ${BOOK_CURRENCIES.at(-1)}, each in its own currency.`,
    currency: {
      label: "Currency",
      trigger: "{code}, {name}",
      groups: [
        { label: "Gulf", currencies: ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"] },
        { label: "Elsewhere", currencies: ["USD"] },
      ],
      names: [
        { currency: "AED", name: "UAE dirham", plural: "UAE dirhams", country: "the UAE" },
        {
          currency: "SAR",
          name: "Saudi riyal",
          plural: "Saudi riyals",
          country: "Saudi Arabia",
        },
        { currency: "QAR", name: "Qatari riyal", plural: "Qatari riyals", country: "Qatar" },
        {
          currency: "KWD",
          name: "Kuwaiti dinar",
          plural: "Kuwaiti dinars",
          country: "Kuwait",
        },
        {
          currency: "BHD",
          name: "Bahraini dinar",
          plural: "Bahraini dinars",
          country: "Bahrain",
        },
        { currency: "OMR", name: "Omani rial", plural: "Omani rials", country: "Oman" },
        {
          currency: "USD",
          name: "US dollar",
          long: "US dollar, everywhere else",
          plural: "US dollars",
        },
      ],
      geoNote: "Shown in {currency} because you are visiting from {country}.",
      billedNote: "You are billed in the currency of the country your academy signs up in.",
      close: "Close",
    },
  },
} satisfies PageDoc["sections"][number];

/** Every add-on (LandPricingAddOns board), in the board's order. Facts from the catalogue. */
const ADD_ON_ITEMS = [
  {
    id: "own_domain",
    name: "Your own domain",
    body: "Your console and family sign-up page at an address you own.",
    price: null,
  },
  {
    id: "white_label",
    name: "White label",
    body: "No Powered by Academorix on your site, widgets, sign-in page and emails. Your own fonts.",
    price: null,
  },
  {
    id: "email_sender",
    name: "Own email sender",
    body: "Emails come from an address at your domain instead of via Academorix.",
    price: null,
  },
  {
    id: "whatsapp_number",
    name: "Own WhatsApp number",
    body: "Messages to families from your academy's own number.",
    price: null,
  },
  {
    id: "sms-sender",
    name: "SMS sender name",
    body: "Texts show your academy's name instead of a number, through your own provider account.",
    price: null,
  },
  {
    id: "branded_app",
    name: "Branded store app",
    body: "Your own app in the App Store and Google Play, with your name and icon.",
    price: null,
  },
  {
    id: "video-analysis",
    name: "Video analysis",
    body: "Coming: match and training footage turned into numbers your coaches approve.",
    price: null,
  },
  {
    id: "payroll",
    name: "Payroll and WPS",
    body: "Payslips and the WPS salary file each month, with bank details masked.",
    price: null,
  },
  {
    id: "e_signatures",
    name: "E-signatures",
    body: "Consents, pickup permissions and forms signed in the family app.",
    price: null,
  },
  {
    id: "developer_api",
    name: "Developer API",
    body: "Keys and webhooks to connect your own systems.",
    price: null,
  },
  {
    id: "live_streaming",
    name: "Live streaming",
    body: "Matches streamed to families in the app, with replays.",
    price: null,
  },
  {
    id: "ads_connector",
    name: "Ads connector",
    body: "Trial bookings reported to your ad accounts, for adults who said yes.",
    price: null,
  },
  {
    id: "background_checks",
    name: "Background check",
    body: "Order a check for a coach or staff member from their profile and keep the outcome with their credentials.",
    price: null,
  },
  {
    id: "showcase",
    name: "Showcase studio",
    body: "Coming: stylised player portraits and props for cards and posts, made only from a photo a guardian has agreed to share.",
    price: null,
  },
  {
    id: "shop",
    name: "Shop",
    body: "Coming: a kit and equipment shop for your families, with products, sizes and orders paid in the app.",
    price: null,
  },
  {
    id: "operations",
    name: "Workforce",
    body: "Coming: staff tasks and checklists and the duty rota, in one place for your team.",
    price: null,
  },
];

/** "Price shown at checkout": an add-on the price book does not price yet (owner, 15 Nov). */
const AT_CHECKOUT = "Price shown at checkout";

/** How each add-on card is drawn: icon, status chip and short facts (numbers from code). */
const ADD_ON_FACTS_BASE: PricingAddOnsLand["items"] = [
  {
    id: "own_domain",
    icon: "globe",
    featured: true,
    price: DOMAIN_LINE,
    summary: "A priced add-on on every plan.",
    facts: [
      { label: "Price", value: DOMAIN_LINE },
      { label: "Included on", value: "No plan includes it" },
      { label: "Needs", value: needs("own_domain") },
    ],
  },
  {
    id: "white_label",
    icon: "tag",
    featured: true,
    price: `${tok(priceOn("white_label", "pro"))} a month`,
    summary: `From ${NAME("pro")}: no Powered by Academorix. Included on ${includedOn("white_label").replace(", ", " and ")}.`,
    facts: [
      { label: "Price", value: `${tok(priceOn("white_label", "pro"))} a month` },
      { label: "Included on", value: includedOn("white_label") },
      { label: "Needs", value: needs("white_label") },
    ],
  },
  {
    id: "email_sender",
    icon: "mail",
    facts: [
      { label: "Price", value: `${tok(priceOn("email_sender", "starter"))} a month` },
      { label: "Included on", value: includedOn("email_sender") },
      { label: "Needs", value: needs("email_sender") },
    ],
  },
  {
    id: "whatsapp_number",
    icon: "comments",
    facts: [
      { label: "Price", value: pricesOn("whatsapp_number") },
      { label: "Set-up", value: `${tok(setupOf("whatsapp_number"))} once` },
      { label: "Included on", value: includedOn("whatsapp_number") },
    ],
  },
  {
    id: "sms-sender",
    icon: "phone",
    facts: [
      { label: "Price", value: "Free to connect" },
      { label: "Billed by", value: "Your Unifonic or Twilio account" },
      { label: "Needs", value: "Any plan" },
    ],
  },
  {
    id: "branded_app",
    icon: "phone",
    featured: true,
    price: `${tok(priceOn("branded_app", "business"))} a month`,
    summary: `From ${NAME("business")}, billed yearly, plus ${tok(setupOf("branded_app"))} to set up.`,
    facts: [
      {
        label: "Price",
        value: `${tok(priceOn("branded_app", "business"))} a month on ${NAME("business")}, ${tokAmount(priceOn("branded_app", "enterprise"))} on ${NAME("enterprise")}, billed yearly`,
      },
      { label: "Set-up", value: `${tok(setupOf("branded_app"))} once` },
      { label: "Needs", value: needs("branded_app") },
    ],
  },
  {
    id: "video-analysis",
    icon: "video",
    facts: [
      {
        label: "Allowance",
        value: `${PLAN_IDS.slice(0, -1)
          .map((p) => footageHours(p))
          .join(", ")} or ${footageHours("enterprise")} footage hours a month, by plan`,
      },
      {
        label: "Then",
        value: `${tok("meter.video.footage_minutes")} an hour, or ${planValue("pack.video_10h.hours")} hours for ${tok("pack.video_10h")}`,
      },
      { label: "Needs", value: "Any plan" },
    ],
  },
  {
    id: "payroll",
    icon: "wallet",
    facts: [
      {
        label: "Price",
        value: `${tok(priceOn("payroll", "starter"))} on ${NAME("starter")}, ${tokAmount(priceOn("payroll", "pro"))} on ${NAME("pro")}, with ${planValue("addon.payroll.starter.included")} employees`,
      },
      {
        label: "Then",
        value: `${tok(perUnitOn("payroll", "starter"))} an employee a month`,
      },
      {
        label: "Included on",
        value: `${NAME("business")} for ${payrollFor("business")}, ${NAME("enterprise")} for ${payrollFor("enterprise")}`,
      },
    ],
  },
  {
    id: "e_signatures",
    icon: "file",
    facts: [
      { label: "Price", value: "Included" },
      { label: "Fair use", value: ADD_ONS.e_signatures.fairUse ?? "" },
      { label: "Needs", value: "Any plan" },
    ],
  },
  {
    id: "developer_api",
    icon: "code",
    facts: [
      {
        label: "Allowance",
        value: `${apiFor("business")} requests on ${NAME("business")}, ${apiFor("enterprise")} on ${NAME("enterprise")}`,
      },
      {
        label: "Then",
        value: `${tok("meter.api.requests")} per ${planValue("meter.api.requests.per")}`,
      },
      { label: "Needs", value: needs("developer_api") },
    ],
  },
  {
    id: "live_streaming",
    icon: "video",
    facts: [
      { label: "Price", value: pricesOn("live_streaming") },
      { label: "Included on", value: includedOn("live_streaming") },
      { label: "Needs", value: needs("live_streaming") },
    ],
  },
  {
    id: "ads_connector",
    icon: "megaphone",
    facts: [
      { label: "Price", value: pricesOn("ads_connector") },
      { label: "Included on", value: includedOn("ads_connector") },
      { label: "Needs", value: needs("ads_connector") },
    ],
  },
  {
    id: "background_checks",
    icon: "shield",
    facts: [
      { label: "Price", value: `${tok(perUnitOn("background_checks", "starter"))} a check` },
      { label: "Billed", value: "Per check, no monthly fee" },
      { label: "Needs", value: needs("background_checks") },
    ],
  },
  // Showcase, Shop and Workforce (`operations`) are in the price book with no amount and Coming
  // (ACA-754): their cards are drawn by `comingCard` below. The facts here are read from the price
  // book too, so the day one goes on sale its card says what the price book says, never a hand list.
  {
    id: "showcase",
    icon: "person",
    facts: [
      { label: "Price", value: pricesOn("showcase") || AT_CHECKOUT },
      { label: "Consent", value: "A guardian's yes for every child" },
      { label: "Needs", value: needs("showcase") },
    ],
  },
  {
    id: "shop",
    icon: "briefcase",
    facts: [
      { label: "Price", value: pricesOn("shop") || AT_CHECKOUT },
      { label: "Included on", value: includedOn("shop") },
      { label: "Needs", value: needs("shop") },
    ],
  },
  {
    id: "operations",
    icon: "checklist",
    facts: [
      { label: "Price", value: pricesOn("operations") || AT_CHECKOUT },
      { label: "Included on", value: includedOn("operations") },
      { label: "Needs", value: needs("operations") },
    ],
  },
];

/**
 * Each card's link target and its "moment" strip (LandPricingAddOns v52): the sample words of a
 * small drawn piece of the real interface. Sample data, not prices: the add-ons' own prices stay in
 * the facts above (from the price book). Read by key in `addon-moments.tsx`.
 */
const moment = (alt: string, words: Record<string, string>) => ({
  alt,
  words: Object.entries(words).map(([key, text]) => ({ key, text })),
});
const ACADEMY = "Elite Sports Academy";
const DECOR: Record<string, Pick<PricingAddOnsLand["items"][number], "slug" | "moment">> = {
  own_domain: {
    slug: "own-domain",
    moment: moment(
      "The address console.elitesports.ae in a browser address bar with a lock, marked Verified",
      {
        url: "console.elitesports.ae",
        chip: "Verified",
        note: "Sign-in and family sign-up open at your address",
      },
    ),
  },
  white_label: {
    slug: "white-label",
    moment: moment("A sign-in card with the academy crest and name and no Powered by line", {
      academy: ACADEMY,
      field: "Email address",
      button: "Sign in",
    }),
  },
  email_sender: {
    slug: "email-sender",
    moment: moment(
      "An email header from Elite Sports Academy, hello@elitesports.ae, subject Term 2 timetable",
      {
        academy: ACADEMY,
        address: "hello@elitesports.ae",
        time: "09:10",
        subject: "Term 2 timetable",
      },
    ),
  },
  whatsapp_number: {
    slug: "whatsapp-number",
    moment: moment(
      "A WhatsApp message from Elite Sports Academy with a business tick: Session moved to 17:30",
      { academy: ACADEMY, tag: "Business", message: "Session moved to 17:30", time: "16:05" },
    ),
  },
  "sms-sender": {
    slug: "sms-sender",
    moment: moment("A text message preview whose sender reads ELITESPORT", {
      sender: "ELITESPORT",
      kind: "Text message",
      message: "Orange belts are at 17:30 today. See you at the hall.",
    }),
  },
  branded_app: {
    slug: "store-app",
    moment: moment(
      "A phone home-screen row of three app icons; the middle one is the academy crest with Elite Sports Academy under it",
      { first: "Calendar", own: ACADEMY, third: "Notes" },
    ),
  },
  "video-analysis": {
    slug: "video-analysis",
    moment: moment("A clip frame with a pitch, three tracked dots and a Sprints 14 chip", {
      chip: "Sprints 14",
    }),
  },
  payroll: {
    slug: "payroll-wps",
    moment: moment(
      "Two payslip rows with masked bank details such as AE07 •••• 3456 and a WPS file ready status",
      {
        name1: "Mariam Saleh",
        iban1: "AE07 •••• 3456",
        pay1: "AED 4,200.00",
        name2: "Omar Haddad",
        iban2: "AE07 •••• 8841",
        pay2: "AED 3,650.00",
        ready: "WPS file ready",
        count: "2 payslips",
      },
    ),
  },
  e_signatures: {
    slug: "e-signatures",
    moment: moment("A signature line with a drawn signature and the words Signed 14 Nov, 16:32", {
      doc: "Pickup permission, guardian",
      signed: "Signed",
      when: "Signed 14 Nov, 16:32",
    }),
  },
  developer_api: {
    slug: "developer-api",
    moment: moment(
      "A three-line code block: a GET request, an authorization line and a 200 status",
      {
        method: "GET",
        path: "/v1/sessions?date=today",
        auth: "Authorization: Bearer ••••••••",
        ok: "200 OK  4 sessions",
      },
    ),
  },
  live_streaming: {
    slug: "live-streaming",
    moment: moment("A video tile with a Live status and a viewer count chip, 42 watching", {
      live: "Live",
      watching: "42 watching",
    }),
  },
  ads_connector: {
    slug: "ads-connector",
    moment: moment(
      "A Trial booked row flowing to two connector chips, Meta and Google, sent with consent",
      { trial: "Trial booked", one: "Meta", two: "Google", sent: "Sent with consent" },
    ),
  },
  background_checks: {
    slug: "background-check",
    moment: moment(
      "A staff row with the status Clear, valid to Nov 2027 and the last four of a reference",
      {
        initials: "MS",
        name: "Mariam Saleh",
        role: "Coach",
        ref: "Ref •••• 4821",
        status: "Clear, valid to Nov 2027",
      },
    ),
  },
  showcase: {
    slug: "showcase-studio",
    moment: moment("A small reel frame with a caption bar and an Export button", {
      caption: "Player of the week",
      title: "Week 6 reel",
      sub: "Portrait, 0:12",
      button: "Export",
    }),
  },
  shop: {
    slug: "shop",
    // Coming (ACA-3144): the sample tile names sizes, never an amount.
    moment: moment(
      "A product tile for a training top in sizes 6 to 13 and a basket with a count of 2",
      { item: "Training top", price: "Sizes 6 to 13", basket: "Basket, 2 items", count: "2" },
    ),
  },
  // The card id is the price book's (`operations`); the page is Workforce (owner, 16 Nov, D2).
  operations: {
    slug: "workforce",
    moment: moment(
      "A staff checklist with two tasks done and one waiting, and the person on duty",
      {
        t1: "Open the hall",
        t2: "Set out the cones",
        t3: "Lock up",
        duty: "On duty: Mariam Saleh",
      },
    ),
  },
};
/** A card id that is a price book add-on (the others are pages the price book does not hold). */
const isAddOnId = (id: string): id is AddOnId => Object.hasOwn(ADD_ONS, id);

/**
 * The price-book entry behind a card: its own id, or the entry of the page it links to (the video
 * analysis card's id is its page's, `video-analysis`; `ADDON_OF` maps it to `video_analysis`).
 */
const bookIdOf = (cardId: string): AddOnId | null => {
  if (isAddOnId(cardId)) return cardId;
  const slug = DECOR[cardId]?.slug;
  return slug ? (ADDON_OF[slug as AddOnSlug] ?? null) : null;
};

/**
 * A card of an add-on the price book marks Coming (the Ads connector, CTO 28 Nov; Shop, Showcase
 * studio, Workforce and video analysis, ACA-754 / ACA-3144): the Coming chip, no price and nothing
 * to buy, only what it will need.
 */
const comingCard = (f: PricingAddOnsLand["items"][number]): PricingAddOnsLand["items"][number] => {
  const id = bookIdOf(f.id);
  if (!id || !isAddOnComing(id)) return f;
  const { price: _price, featured: _featured, summary: _summary, ...rest } = f;
  return {
    ...rest,
    status: "coming",
    facts: [
      { label: "Price", value: NOT_ON_SALE },
      { label: "Needs", value: needs(id) },
    ],
  };
};

/**
 * A card of an add-on production is not configured for yet (Own WhatsApp number, ACA-2971): it stays
 * listed with its price (owner decision) and carries the Coming chip.
 */
const notConfiguredCard = (
  f: PricingAddOnsLand["items"][number],
): PricingAddOnsLand["items"][number] =>
  isAddOnNotConfigured(f.id) ? { ...f, status: "coming" } : f;

const ADD_ON_FACTS: PricingAddOnsLand["items"] = ADD_ON_FACTS_BASE.map((f) => ({
  ...notConfiguredCard(comingCard(f)),
  ...DECOR[f.id],
}));

/** The comparison rows of the price book's add-ons, by their row name (for the Coming chip). */
const COMPARED_ADD_ONS: Readonly<Record<string, AddOnId>> = {
  "White label": "white_label",
  "Own email sender": "email_sender",
  "Own WhatsApp number": "whatsapp_number",
  "Payroll and WPS": "payroll",
  "Developer API": "developer_api",
  "Live streaming": "live_streaming",
  "Branded store app, billed yearly": "branded_app",
  "Ads connector": "ads_connector",
  "Showcase studio": "showcase",
  Shop: "shop",
  Workforce: "operations",
  "Extra branch": "extra_branch",
  "Extra academy": "extra_academy",
  "Extra staff login": "extra_staff_login",
  "Premium support, 4-hour response": "premium_support",
  "Guided onboarding, once": "guided_onboarding",
};
/** The plans' WhatsApp allowance row: listed, Coming until production can send WhatsApp (ACA-2971). */
const WHATSAPP_ALLOWANCE = "WhatsApp messages";
/** The plans' footage-hours row: Coming while the price book has video analysis Coming (ACA-3144). */
const FOOTAGE_ALLOWANCE = "Video analysis, footage hours";
const VIDEO_COMING = isAddOnComing("video_analysis");

const COMPARISON_STATUSES: { feature: string; status: ShipStatus }[] = [
  ...Object.entries(COMPARED_ADD_ONS)
    .filter(([, id]) => isAddOnComing(id) || isAddOnNotConfigured(id))
    .map(([feature]) => ({ feature, status: "coming" as const })),
  ...(isChannelNotConfigured("whatsapp")
    ? [{ feature: WHATSAPP_ALLOWANCE, status: "coming" as const }]
    : []),
  ...(VIDEO_COMING ? [{ feature: FOOTAGE_ALLOWANCE, status: "coming" as const }] : []),
];

/** The closing band of both pages: the page's one lime action (Book a demo), the trial beside it. */
const closing = (
  key: string,
  title: string,
  body: string,
  secondary: { label: string; href: string },
  eyebrow?: string,
) => ({
  _type: "cta" as const,
  _key: key,
  anchor: key,
  ...(eyebrow ? { eyebrow } : {}),
  title,
  body,
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary,
  fine: VAT_FINE,
});

/* ------------------------------------------------------------------------------- /pricing */

const PRICING: PageDoc = {
  _type: "page",
  _id: "page.pricing",
  slug: "pricing",
  path: "/pricing",
  title: "Pricing",
  seo: {
    title: "Pricing",
    description: `${planValue("plans.count", "Word")} plans for sports academies, Starter to Enterprise, in Gulf currencies or USD, and a ${TRIAL_DAYS_TOKEN}-day free trial. Coach, family and athlete apps in every plan.`,
  },
  sections: [
    {
      _type: "pricingHero",
      _key: "hero",
      eyebrow: "Pricing",
      title: "A bill you can read first",
      titleMark: "read first",
      body: `Per-seat pricing turns every new coach and every busy month into a surprise. Academorix plans differ by size only: move the slider, see the bill, then start ${TRIAL_DAYS_TOKEN} days of every ${TRIAL_PLAN_NAME} feature. Every plan includes the coach, family and athlete apps, guardian safety and an academy website.`,
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        TRIAL_CTA,
        { label: "Talk to sales", href: "/contact", variant: "tertiary" },
      ],
      chips: ["No card needed", "No setup fee", "Prices exclude VAT"],
      chipsLabel: "The trial",
      picker: {
        title: "Plan picker",
        label: "The plan picker: move the slider to your athletes and see the bill.",
        athletesLabel: "Athletes on your busiest day",
        athletes: { min: 0, max: 800, step: 5, initial: 180 },
        branches: { label: "Branches", value: 2 },
        staff: { label: "Staff logins", value: 12 },
        plansLabel: "Plans",
        fits: "{plan} fits",
        bill: {
          title: "Bill preview",
          sub: "{billing}, {currency}, excluding VAT",
          planLine: "{plan} plan",
          athletesLine: "Athletes, {athletes} of {included}",
          total: "Total a month",
          fit: "Fits {plan}",
          over: `${NAME("enterprise")}, priced with you`,
        },
        addOn: { label: "Your own domain", price: { ...OWN_DOMAIN.amount } },
      },
      toast: {
        title: "Over a limit? You are told, never blocked",
        body: "Alerts at 80% and 100%, extra billed at a price shown in advance",
      },
    },
    PLANS_SECTION,
    {
      _type: "pricingIncluded",
      _key: "every-plan",
      anchor: "every-plan",
      tone: "muted",
      eyebrow: "On every plan",
      title: "The whole academy, from the first plan",
      lede: "A bigger plan gives you room to grow. It never unlocks safety or the apps families use.",
      items: [
        {
          title: "Schedule and attendance",
          body: "Sessions, replies and a register that works with no signal and syncs later.",
          icon: "calendar",
        },
        {
          title: "Guardian safety",
          body: "Pickup by code, the medical card for the on-duty coach, and the access log families read.",
          icon: "shield",
        },
        {
          title: "Coach, family and athlete apps",
          body: "One app on iPhone and Android, opened on what matters to each person.",
          icon: "phone",
        },
        {
          title: "Online payments and invoices",
          body: "Card, Apple Pay and Google Pay, paid straight to your academy's Stripe account.",
          icon: "card",
        },
        {
          title: "Player cards and Coach Studio",
          body: "A card shaped by each sport, and boards for sessions and tactics.",
          icon: "medal",
        },
        {
          title: "Your academy website",
          body: "Built from your teams and times, with Powered by Academorix in the footer.",
          icon: "globe",
        },
        {
          title: "Messages and notices",
          body: "A guardian is copied on every thread between staff and an athlete under 18.",
          icon: "comments",
        },
        {
          title: "The Assistant",
          body: "Monthly AI credits for answers with their sources and drafts you confirm.",
          ai: true,
        },
      ],
      note: "Also on every plan: your crest and colours in the apps, e-signatures for consents and pickup permissions, memberships and payment plans, and reports.",
    },
    {
      _type: "featureRow",
      _key: "never-blocked",
      anchor: "never-blocked",
      tone: "night",
      flip: true,
      eyebrow: "Never blocked",
      title: "Grow past a plan without hitting a wall",
      body: "Each plan comes with monthly allowances. Go over one and the academy keeps working: you are told at 80% and at 100%, and the extra is billed at a price shown in advance.",
      checks: [
        `Athletes are counted on the busiest day, free up to the cap plus ${TOLERANCE}%`,
        `Then ${OVERAGE_LINE} an athlete a month, by plan`,
        "The card fee is a share of each family card payment, on top of the card provider's own fee",
        "Set your own spending cap: only optional use such as AI or video pauses",
        "Packs of AI credits, video hours and messages for busy months",
      ],
      shot: {
        frame: "browser",
        url: "console.academorix.com",
        tray: true,
        flush: ["b"],
        src: "/shots/pricing/billing-usage.webp",
        width: 1600,
        height: 853,
        alt: "Billing and usage in the console: athletes, AI credits, SMS, storage and WhatsApp against the plan's allowances, with alerts at 80% and 100%.",
        caption: "Every meter against its allowance, with the price above it shown in advance.",
      },
    },
    {
      _type: "pricingBand",
      _key: "safety",
      anchor: "safety",
      eyebrow: "Child safety",
      title: "Safety is never counted",
      body: "On every plan, safety is never metered and never locked, on any channel, even when an allowance runs out or a payment is late.",
      chips: [
        "Registers",
        "Check-in and out",
        "Pickup",
        "Safeguarding",
        "Medical",
        "Incidents",
        "Emergency alerts",
      ],
      note: "The messages these send, by push, email or SMS, are never counted against an allowance.",
    },
    {
      _type: "pricingEnterprise",
      _key: "enterprise",
      anchor: "enterprise",
      eyebrow: "Enterprise",
      title: "Running schools, federations or several brands?",
      body: `${NAME("enterprise")} starts at ${planValue("enterprise.athletes")} athletes and ${planValue("enterprise.academies", "word")} academies under one organization, with a named manager and terms agreed with you.`,
      points: [
        `${planValue("enterprise.academies", "Word")} academies and unlimited branches, more by contract`,
        "A named manager and a 4-hour response",
        "Guided onboarding with your data imported",
        `A card fee of ${fee("enterprise")} on family payments`,
        `A ${ENTERPRISE_TERM}-month minimum term`,
      ],
      cta: { label: "Talk to sales", href: "/contact" },
      pictogram: "class",
      card: {
        id: "enterprise",
        from: "from",
        perMonth: "a month",
        note: "Prices exclude VAT. The yearly price is agreed with you.",
        link: { label: "Compare every plan", href: `${ADD_ONS_HREF}#compare` },
      },
    },
    {
      // The teaser: the three featured add-ons, each a link to /pricing/add-ons.
      _type: "pricingAddOns",
      _key: "add-ons",
      anchor: "add-ons",
      tone: "muted",
      eyebrow: "Add-ons",
      title: "Add only what you need",
      lede: "Extras are add-ons, each priced once in Apps. Higher plans include more of them, so moving up is the better deal once you need several.",
      items: ADD_ON_ITEMS.filter((a) => ADD_ON_FACTS.find((f) => f.id === a.id)?.featured),
      land: {
        href: ADD_ONS_HREF,
        link: { label: "See every add-on and compare plans", href: ADD_ONS_HREF },
        items: ADD_ON_FACTS.filter((f) => f.featured),
      },
    },
    {
      _type: "pricingCurrencies",
      _key: "currencies",
      anchor: "currencies",
      eyebrow: "Your currency",
      title: "Every plan in every Gulf currency",
      lede: "The same plans in the UAE, Saudi Arabia, Qatar, Kuwait, Bahrain and Oman, each priced in its own currency, never converted on the day. Everywhere else pays in US dollars.",
      columnLabel: "Currency",
      yearlyLine: "{price} yearly",
      fromLine: "from {price}",
      agreed: "yearly price agreed",
      currentLabel: "Shown above",
      points: [
        `Monthly prices; yearly billing charges ${planValue("plans.annual_months", "word")} months for twelve`,
        "Prices exclude VAT; VAT is added where the law requires it",
        "Dinar and rial prices show three decimals, as they are charged",
      ],
    },
    {
      _type: "pricingFounding",
      _key: "founding-offer",
      anchor: "founding-offer",
      tone: "muted",
      eyebrow: "Founding offer",
      title: "{months} months free on {plan} for founding academies",
      body: `The first {places} academies to sign up are founding academies, with {months} months of {plan} free and no card. Then the list price of ${OFFER_LIST} a month: we ask for a card {noticeDays} days before the first charge. Prices exclude VAT.`,
      points: [
        "Free for {months} months from the day you create your academy",
        "No card to start, and none until the first charge",
        "Automatic while places remain, with no closing date",
      ],
      apply: { label: "Start as a founding academy", href: START_TRIAL_HREF },
      terms: { label: "Read the plain terms", href: "/founding#terms" },
      card: {
        plan: OFFER_PLAN.name,
        chip: "Founding offer",
        price: "{months}",
        perMonth: "months free",
        note: `Then ${OFFER_LIST} a month, with {noticeDays} days' notice. Prices exclude VAT.`,
        rows: [
          { label: "Athletes", value: n(OFFER_PLAN.limits.athletes ?? 0) },
          { label: "Branches", value: n(OFFER_PLAN.limits.branches ?? 0) },
          { label: "Joining", value: "Sign up, no card" },
        ],
      },
    },
    {
      _type: "pricingFaq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: "Before you choose",
      lede: "Prices exclude VAT; VAT is added where the law requires it. What families pay is set by your academy and includes any VAT it charges.",
      structuredData: true,
      items: [
        {
          q: "What happens after the free trial?",
          a: `The trial runs for ${TRIAL_DAYS_TOKEN} days on ${TRIAL_PLAN_NAME}, with no card. We remind you on day ${planValue("trial.reminder_1")} and day ${planValue("trial.reminder_2")}. If you don't choose a plan, the academy turns read-only: nothing is deleted, and safety features keep working.`,
        },
        {
          q: "What if we pass our plan's athletes?",
          a: `The academy keeps working. Athletes are counted on the busiest day of the month, and up to ${TOLERANCE}% above your plan's athletes is free. Past that, each athlete costs ${OVERAGE_LINE} a month, by plan. The free trial stops at ${TRIAL_ATHLETES}, so you choose a plan to add more.`,
        },
        {
          q: "Is VAT included?",
          a: `${VAT_NOTE} What families pay is set by your academy and includes any VAT it charges.`,
        },
        {
          q: "Do families pay to use the app?",
          a: "No. The coach, family and athlete app is included in every plan. Families only pay the fees your academy sets.",
        },
        {
          q: "Can we change plan later?",
          a: "Yes. Upgrades apply straight away and are prorated; downgrades apply at the end of your billing period. Your data, history and settings come with you.",
        },
        {
          q: "What is the card fee on family payments?",
          a: `A percentage of each online payment families make to your academy through Academorix: ${FEE_LIST}. Card processing fees charged by the payment provider apply on top of the Academorix payment fee, and are shown before you switch payments on. When you refund a family, the matching part of our fee is refunded too.`,
        },
        {
          q: "Which currencies can we pay in?",
          a: "Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in US dollars (USD). Each currency has its own prices, set in advance and never converted on the day.",
        },
      ],
    },
    { _type: "pricingNext", _key: "keep-exploring", anchor: "keep-exploring" },
    closing(
      "get-a-price",
      "Get a price for your academy",
      "Tell us your sports, branches and size. We set up a practice academy with them and show you what you would pay.",
      { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      "Pricing",
    ),
  ],
};

/* ----------------------------------------------------------------------- /pricing/add-ons */

const PRICING_ADD_ONS: PageDoc = {
  _type: "page",
  _id: "page.pricing-add-ons",
  slug: "pricing-add-ons",
  path: ADD_ONS_HREF,
  title: "Add-ons",
  seo: {
    title: "Add-ons and plans compared",
    description:
      "Every Academorix add-on with one price, the same on this page, in the console and on your invoice. Estimate your month and compare every plan. Prices exclude VAT.",
  },
  sections: [
    {
      _type: "pricingHero",
      _key: "hero",
      breadcrumb: [{ label: "Pricing", href: "/pricing" }, { label: "Add-ons and plans compared" }],
      breadcrumbLabel: "Breadcrumb",
      eyebrow: "Add-ons",
      title: "Every extra, one honest price",
      titleMark: "honest price",
      body: "Hidden extras are how a cheap plan gets expensive. Plans differ by size. Everything else is an add-on with a single price, the same on this page, in the console and on your invoice, and higher plans include more of them.",
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        TRIAL_CTA,
        { label: "Compare plans", href: "#compare", variant: "tertiary" },
      ],
      chips: ["Bought in Apps, in the console", `${CURRENCY}, excluding VAT`],
      chipsLabel: "How add-ons are bought",
      shot: {
        frame: "browser",
        url: "console.academorix.com",
        tray: true,
        src: "/shots/pricing/apps-add-ons.webp",
        width: 1600,
        height: 1051,
        alt: "The Apps shelf in the console: add-on tiles with switches, own domain, payroll and video analysis on, and a price line of the add-ons on Pro a month.",
      },
      toast: {
        title: "Payroll and WPS switched on",
        body: `${tok(priceOn("payroll", "pro"))} a month, on your next invoice`,
      },
    },
    {
      // Every add-on, without a head of its own (the hero is the head).
      _type: "pricingAddOns",
      _key: "all-add-ons",
      anchor: "all-add-ons",
      items: ADD_ON_ITEMS,
      note: `Add-ons are bought in Apps, in the console. Prices in ${CURRENCY}, excluding VAT.`,
      land: {
        label: "Add-ons",
        items: ADD_ON_FACTS,
        how: { label: "How it works", aria: "How {name} works" },
      },
    },
    {
      _type: "pricingBestPrice",
      _key: "best-price",
      anchor: "best-price",
      eyebrow: "Best price",
      title: "Stacking never beats moving up",
      body: `On ${NAME("starter")} and ${NAME("pro")}, your bill never passes what the next plan would cost for the same month. The difference comes off as a best-price adjustment.`,
      example: {
        title: `An example month on ${NAME(EXAMPLE_PLAN)}`,
        note: "Prices exclude VAT",
        rows: EXAMPLE_ROWS,
        footer: `At 85% of the step up, the console shows what ${NAME(EXAMPLE_UP)} would include for the difference.`,
      },
    },
    {
      _type: "pricingEstimator",
      _key: "estimator",
      anchor: "estimate",
      tone: "muted",
      eyebrow: "Estimator",
      title: "Estimate your monthly price",
      lede: "Move the sliders to your size and pick your add-ons. We choose the lowest-cost plan that fits, counting extra athletes where that costs less than moving up a plan.",
      athletes: { label: "Athletes", min: 5, max: 2000, step: 5, initial: 180 },
      branches: { label: "Branches", min: 1, max: 12, step: 1, initial: 2 },
      note: "Estimate only, before card processing fees. Your quote is confirmed on the demo call.",
      overLimit: {
        title: "You're Enterprise-sized",
        body: `More than ${planValue("business.branches")} branches is an ${NAME("enterprise")} plan. We price it with you, based on your branches, programmes and rollout.`,
        cta: { label: "Talk to sales", href: "/contact" },
      },
      cta: { label: "Get an exact quote", href: DEMO_HREF },
      land: {
        staff: { label: "Staff logins", min: 1, max: 60, step: 1, initial: 12 },
        fewer: "Fewer",
        more: "More",
        billingLabel: "Billing",
        bestFit: "Best fit",
        perMonth: "a month, excluding VAT",
        planLine: "{plan} plan, {athletes} of {included} athletes",
        planOnly: "{plan} plan",
        perAthlete: "About {price} an athlete.",
        cardFee: "Card fee on family payments {fee}.",
        nextPlan: "{plan} would cost {price} for the same academy.",
        trial: { label: "Start free trial", href: START_TRIAL_HREF },
        addOns: {
          label: "Add-ons",
          from: "from {price}",
          unavailable:
            "Add-on prices are set in UAE dirhams, Saudi riyals and US dollars. Choose one of them to add add-ons.",
          items: [
            { id: "own_domain", label: "Your own domain", prices: estimatorPrices("own_domain") },
            {
              id: "email_sender",
              label: "Own email sender",
              prices: estimatorPrices("email_sender"),
            },
            {
              id: "payroll",
              label: "Payroll and WPS",
              prices: estimatorPrices("payroll"),
              from: true,
            },
            { id: "white_label", label: "White label", prices: estimatorPrices("white_label") },
          ],
        },
        initialAddOns: ["own_domain"],
        extraAthletes: "Extra athletes",
        vat: "VAT",
        vatValue: "None charged",
        total: "A month, excluding VAT",
      },
    },
    {
      _type: "pricingComparison",
      _key: "compare",
      anchor: "compare",
      eyebrow: "Compare",
      title: "Everything in each plan",
      planIds: [...PLAN_IDS],
      priceGroup: {
        title: "Price, excluding VAT",
        monthly: "A month",
        yearly: "A month, billed yearly",
        term: "Minimum term",
        agreed: "Agreed with you",
        termMonthly: "Monthly",
        termMonths: "{count} months",
        caption: "Prices in {currency}",
        phoneHint: "Prices exclude VAT. Open a group to see its rows.",
        checkCells: CHECK_CELLS,
        dashCells: DASH_CELLS,
        ...(COMPARISON_STATUSES.length ? { statuses: COMPARISON_STATUSES } : {}),
        groupNotes: [
          { module: "Price, excluding VAT", note: "Monthly and yearly" },
          { module: "Capacity", note: "Athletes, academies, branches, staff" },
          { module: "Allowances each month", note: "AI credits, storage, video, messages" },
          { module: "On every plan", note: "Schedule, safety, apps, payments, website" },
          {
            module: "Add-ons: included, or their price a month",
            note: "Included, or their price a month",
          },
          { module: "Fees and support", note: "Card fee and how we help" },
        ],
      },
      groups: [
        {
          module: "Capacity",
          pictogram: "venue",
          rows: [
            perPlan("Athletes, on the busiest day", (p) => {
              const a = ACADEMY_PLANS[p].limits.athletes;
              return a === null ? "Unlimited" : planValue(`${p}.athletes`);
            }),
            perPlan(`Each athlete above the cap plus ${TOLERANCE}%`, (p) =>
              tok(`plan.${p}.overage`),
            ),
            perPlan("Academies", (p) => {
              const a = ACADEMIES(p);
              return a === null ? "Unlimited" : planValue(`${p}.academies`);
            }),
            perPlan("Branches", (p) => {
              const b = ACADEMY_PLANS[p].limits.branches;
              return b === null ? "Unlimited" : planValue(`${p}.branches`);
            }),
            perPlan("Staff logins", (p) => {
              const s = ACADEMY_PLANS[p].limits.staffLogins;
              return s === null ? "Unlimited" : planValue(`${p}.staff_logins`);
            }),
          ],
        },
        {
          module: "Allowances each month",
          pictogram: "report",
          rows: [
            perPlan("AI credits", (p) => planValue(`${p}.ai_credits`)),
            perPlan("Storage", (p) => `${planValue(`${p}.storage_gb`)} GB`),
            // Coming (ACA-3144): no plan is said to include footage hours before it opens.
            perPlan(FOOTAGE_ALLOWANCE, (p) => (VIDEO_COMING ? NOT_ON_SALE : footageHours(p))),
            perPlan("SMS segments", (p) => planValue(`${p}.sms`)),
            perPlan(WHATSAPP_ALLOWANCE, (p) => planValue(`${p}.whatsapp`)),
            perPlan("Bulk and marketing email", (p) => planValue(`${p}.email_bulk`)),
            perPlan("Child safety and its messages", () => "Never counted"),
          ],
        },
        {
          module: "On every plan",
          pictogram: "guardian",
          rows: [
            perPlan("Schedule, attendance and the offline register", () => true),
            perPlan("Guardian safety, pickup and the family access log", () => true),
            perPlan("Coach, family and athlete apps", () => true),
            perPlan("Online payments, invoices and memberships", () => true),
            perPlan("Academy website, look and e-signatures", () => true),
          ],
        },
        {
          module: "Add-ons: included, or their price a month",
          pictogram: "class",
          rows: [
            // Owner rule: the same priced add-on on every plan.
            perPlan("Your own domain", () => tok("addon.own_domain.starter")),
            perPlan("White label", (p) => addOnCell("white_label", p)),
            perPlan("Own email sender", (p) => addOnCell("email_sender", p)),
            perPlan("Own WhatsApp number", (p) => addOnCell("whatsapp_number", p)),
            perPlan("Payroll and WPS", (p) => addOnCell("payroll", p)),
            perPlan("Developer API", (p) => addOnCell("developer_api", p)),
            perPlan("Live streaming", (p) => addOnCell("live_streaming", p)),
            perPlan("Branded store app, billed yearly", (p) => addOnCell("branded_app", p)),
            perPlan("Ads connector", (p) => addOnCell("ads_connector", p)),
            perPlan("Background check, each", (p) => tok(perUnitOn("background_checks", p))),
            // From the price book like every row above: Coming (ACA-754) reads "Not on sale yet".
            perPlan("Showcase studio", (p) => addOnCell("showcase", p)),
            perPlan("Shop", (p) => addOnCell("shop", p)),
            perPlan("Workforce", (p) => addOnCell("operations", p)),
            perPlan("Extra branch", (p) => addOnCell("extra_branch", p)),
            perPlan("Extra academy", (p) => addOnCell("extra_academy", p)),
            perPlan("Extra staff login", (p) => addOnCell("extra_staff_login", p)),
            perPlan("Premium support, 4-hour response", (p) => addOnCell("premium_support", p)),
            perPlan("Guided onboarding, once", (p) => addOnCell("guided_onboarding", p)),
          ],
        },
        {
          module: "Fees and support",
          pictogram: "report",
          rows: [
            perPlan("Card fee on family payments", (p) => fee(p)),
            perPlan("Support", (p) => SUPPORT[p].table),
          ],
        },
      ],
      note: "Prices exclude VAT; VAT is added where the law requires it. Usage above an allowance is billed monthly at the price shown in the console. The card fee is on top of the card provider's own fee.",
    },
    closing(
      "not-sure",
      "Not sure which plan fits?",
      "Tell us your sports, branches and size. We set up a practice academy and show you the plan and add-ons you would pay for.",
      { label: "Talk to sales", href: "/contact" },
    ),
  ],
};

export const PRICING_PAGES: PageDoc[] = [PRICING, PRICING_ADD_ONS];

export const DOCS: AnyDoc[] = PRICING_PAGES;
