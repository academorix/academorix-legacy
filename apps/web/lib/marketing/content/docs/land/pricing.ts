/**
 * Documents of the "pricing" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it:
 * this `page.pricing` replaces the one in `../pricing.ts`, keeping every section that is still true
 * and restructuring it to the LandPricing, LandPricingAddOns and LandPricingPhone boards.
 *
 * Numbers come from code: plan prices from the price book version checkouts quote
 * (`@academorix/domain` price books), limits, storage, payment fee and allowances from
 * `ACADEMY_PLANS` / `PLAN_CATALOGUE`, add-on prices and inclusion from `ADD_ONS` (the pricing
 * catalogue, D1–D29 accepted 2026-11-15, AED), usage prices from `METERS`, the example month from
 * the catalogue's rater (`cappedMonth`), the trial from `TRIAL_*`. Canvas v22 (LandPricing,
 * LandPricingAddOns, LandPricingCurrencies, LandPricingPhone) shows add-on prices with a "Coming"
 * chip where the purchase flow is not built yet; the chips follow the boards.
 *
 * Figentra Technologies FZ-LLC is not VAT-registered: wherever prices show, the page says no VAT
 * is charged (`VAT_NOTE`; owner, 15 Nov 2026: "No VAT charged", never "before VAT").
 *
 * The display currency (LandPricingCurrencies board): a picker without search beside the page head
 * (`pricingPlans.land.currency`) and a section with every plan in every currency of the price book
 * (`pricingCurrencies`).
 */
import {
  ACADEMY_PLANS,
  ADD_ONS,
  ANNUAL_MONTHS_CHARGED,
  cappedMonth,
  currencyExponent,
  MOST_POPULAR_PLAN,
  PLAN_CATALOGUE,
  TRIAL_DAYS,
  TRIAL_PLAN,
  AI_TOKEN_CREDITS_PER_MONTH,
  METERS,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  rateMonth,
  VIDEO_PACKS,
  type AcademyPlanId,
  type AddOnId,
  type MonthUsage,
  type PriceQuote,
} from "@academorix/domain";

import { START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc, PriceTable, PricingCell, PricingPlan } from "../../schema";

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

/** A plan's limits: the card's numeric fields and its summary line. */
const limits = (plan: AcademyPlanId) => {
  const { athletes, branches, staffLogins } = ACADEMY_PLANS[plan].limits;
  const parts = [
    athletes === null ? "unlimited athletes" : count(athletes, "athlete", "athletes"),
    branches === null ? "unlimited branches" : count(branches, "branch", "branches"),
    staffLogins === null
      ? "unlimited staff logins"
      : count(staffLogins, "staff login", "staff logins"),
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
const TRIAL_ATHLETES = count(TRIAL_LIMITS.athletes ?? 0, "athlete", "athletes");

/** The largest self-serve plan: past it, the estimator says Enterprise. */
const LARGEST = ACADEMY_PLANS.business.limits;
const ENTERPRISE = ACADEMY_PLANS.enterprise;
const ENTERPRISE_TERM = PLAN_CATALOGUE.enterprise.minimumTermMonths;

/** The VAT line every price display carries: Figentra is not VAT-registered. */
export const VAT_NOTE =
  "No VAT charged: Figentra Technologies FZ-LLC is not registered for VAT, so no Academorix price, plan or add-on carries VAT.";

/** Academies one subscription includes, by plan (`ACADEMY_PLANS[…].organization`). */
const ACADEMIES = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].organization.academies;

/* ------------------------------------------------------------ the catalogue, in words */

/** Integer minor units as "AED 29.00" (the currency's own decimals: three for dinars and rials). */
const money = (minor: number, currency = "AED") => {
  const exp = currencyExponent(currency);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "code",
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  })
    .format(minor / 10 ** exp)
    .replace(/\u00a0/g, " ");
};
/** The same amount without its currency ("99.00"), after a first amount that names it. */
const amount = (minor: number, currency = "AED") => {
  const exp = currencyExponent(currency);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(minor / 10 ** exp);
};

/** Small counts in words ("five academies"), as the boards write them. */
const WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
const word = (value: number) => WORDS[value] ?? n(value);
const Word = (value: number) => {
  const w = word(value);
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** An add-on on a plan (`ADD_ONS`, the pricing catalogue). */
const on = (id: AddOnId, plan: AcademyPlanId) => ADD_ONS[id].perPlan[plan];
/** Its flat AED price on a plan, or null when the plan does not sell it for a price. */
const aedOn = (id: AddOnId, plan: AcademyPlanId): number | null => {
  const a = on(id, plan);
  return a.kind === "price" ? a.amount.AED : null;
};
const priceOn = (id: AddOnId, plan: AcademyPlanId): number => {
  const v = aedOn(id, plan);
  if (v === null) throw new Error(`${id} has no price on ${plan}`);
  return v;
};
/** Its set-up fee in AED (the first plan that charges one). */
const setupOf = (id: AddOnId): number => {
  for (const plan of PLAN_IDS) {
    const a = on(id, plan);
    if (a.kind === "price" && a.setup) return a.setup.AED;
  }
  throw new Error(`${id} has no set-up fee`);
};
/** The add-on's units included with its price on a plan (payroll: 5 employees). */
const unitsWith = (id: AddOnId, plan: AcademyPlanId): number => {
  const a = on(id, plan);
  return a.kind === "price" ? (a.includedUnits ?? 0) : 0;
};
/** The add-on's price for each unit past those on a plan, in AED. */
const perUnitOn = (id: AddOnId, plan: AcademyPlanId): number => {
  const a = on(id, plan);
  const v = a.kind === "price" || a.kind === "included" ? a.perUnit?.AED : undefined;
  if (v === undefined) throw new Error(`${id} has no unit price on ${plan}`);
  return v;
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
/** "AED 249.00 on Pro, 199.00 on Business" for the plans that sell it. */
const pricesOn = (id: AddOnId, suffix = "") => {
  const sold = PLAN_IDS.filter((p) => aedOn(id, p) !== null);
  return sold
    .map((p, i) => {
      const v = priceOn(id, p);
      return `${i === 0 ? money(v) : amount(v)}${suffix} on ${NAME(p)}`;
    })
    .join(", ");
};
/** The add-on's monthly price on each plan, as the estimator reads it (AED, SAR, USD). */
const estimatorPrices = (id: AddOnId) =>
  PLAN_IDS.flatMap((plan) => {
    const a = on(id, plan);
    if (a.kind === "included") return [{ plan, included: true }];
    if (a.kind === "price") return [{ plan, price: { ...a.amount } }];
    return [];
  });

/** A basis-point fee as words: 150 → "1.5%". */
const fee = (bps: number) => `${n(bps / 100)}%`;
const FEES = PLAN_IDS.map((p) => `${fee(ACADEMY_PLANS[p].payFeeBps)} on ${NAME(p)}`);
const FEE_LIST = `${FEES.slice(0, -1).join(", ")} and ${FEES.at(-1)}`;

/** The share above a plan's athletes that is never billed (5%), and the price past it. */
const TOLERANCE = PLAN_CATALOGUE.starter.capacity.athleteTolerancePct;
const OVERAGE_LINE = `${money(PLAN_CATALOGUE.starter.athleteOverage.AED)}, ${PLAN_IDS.slice(1, -1)
  .map((p) => amount(PLAN_CATALOGUE[p].athleteOverage.AED))
  .join(", ")} or ${amount(PLAN_CATALOGUE.enterprise.athleteOverage.AED)}`;

/** A plan's extra-athlete price as a price table (the catalogue authors AED, SAR and USD). */
const overage = (plan: AcademyPlanId): PriceTable => ({
  ...PLAN_CATALOGUE[plan].athleteOverage,
});

/** Footage hours of Video Analytics a month on a plan. */
const footageHours = (plan: AcademyPlanId) =>
  PLAN_CATALOGUE[plan].allowances["video.footage_minutes"] / 60;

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
  switch (a.kind) {
    case "not_sold":
      return def.minimumPlan ? `Needs ${NAME(def.minimumPlan)}` : "Not available";
    case "contract":
      return "By contract";
    case "included":
      if (def.kind === "capacity") return "Unlimited";
      return a.quantity && def.unitMeter ? `Included for ${n(a.quantity)}` : true;
    case "price":
      return a.includedUnits
        ? `${money(a.amount.AED)} for ${n(a.includedUnits)}`
        : money(a.amount.AED);
  }
};

const payrollFor = (plan: AcademyPlanId) => {
  const a = on("payroll", plan);
  return a.kind === "included" ? (a.quantity ?? 0) : 0;
};
const apiFor = (plan: AcademyPlanId) => {
  const a = on("developer_api", plan);
  return a.kind === "included" ? (a.quantity ?? 0) : 0;
};

const SUPPORT: Record<AcademyPlanId, { card: string; table: string }> = {
  starter: { card: "Email", table: "Email, 2 working days" },
  pro: { card: "Chat", table: "Chat, 1 working day" },
  business: { card: "Priority, phone", table: "Priority, same day" },
  enterprise: { card: "Named manager", table: "Named manager" },
};

/** What each plan's card says it adds ("Apps included"), from what the catalogue includes. */
const PRO_DOMAIN = on("own_domain", "pro").kind === "included";
const APPS: Record<AcademyPlanId, string> = {
  starter: "Academy look and e-signatures.",
  pro: PRO_DOMAIN
    ? "Academy look, e-signatures and your own domain."
    : "Academy look and e-signatures.",
  business: `Adds white label, own email sender, payroll for ${payrollFor("business")} and the developer API.`,
  enterprise: `Adds live streaming, premium support, guided onboarding and payroll for ${payrollFor("enterprise")}.`,
};

/* ------------------------------------------------------------- the best-price example */

/**
 * An example month on Pro (LandPricingAddOns board), rated by the catalogue's own rater and capped
 * at what Business would bill (`cappedMonth`, G6). The usage is an illustration, not a customer.
 */
const EXAMPLE_PLAN: AcademyPlanId = "pro";
const EXAMPLE_UP: AcademyPlanId = "business";
const EXAMPLE_PAYROLL = 19;
const EXAMPLE_USAGE: MonthUsage = {
  athletesPeak: 180,
  academies: 1,
  branches: 3,
  staffLogins: 17,
  addOns: [
    { id: "email_sender" },
    { id: "whatsapp_number" },
    { id: "payroll", units: EXAMPLE_PAYROLL },
  ],
  meters: {
    "ai.credits": 1_800,
    "video.footage_minutes": 300,
    "sms.segments.ae": 120,
    "whatsapp.utility.ae": 900,
  },
};
const EXAMPLE = cappedMonth(EXAMPLE_PLAN, EXAMPLE_USAGE);
const EXAMPLE_NEXT = rateMonth(EXAMPLE_UP, EXAMPLE_USAGE);
const lineSum = (test: (key: string) => boolean) =>
  EXAMPLE.lines.filter((l) => test(l.key)).reduce((sum, l) => sum + l.amountMinor, 0);
const EXTRA_BRANCHES = Math.max(
  0,
  EXAMPLE_USAGE.branches - (ACADEMY_PLANS[EXAMPLE_PLAN].limits.branches ?? EXAMPLE_USAGE.branches),
);
const EXTRA_STAFF = Math.max(
  0,
  EXAMPLE_USAGE.staffLogins -
    (ACADEMY_PLANS[EXAMPLE_PLAN].limits.staffLogins ?? EXAMPLE_USAGE.staffLogins),
);
const EXAMPLE_ADDONS = [
  "add_on:email_sender",
  "add_on:whatsapp_number",
  "add_on:extra_branch",
  "add_on:extra_staff_login",
];
const ADJUSTMENT = lineSum((k) => k === "best_price_adjustment");
const EXAMPLE_ROWS = [
  { label: `${NAME(EXAMPLE_PLAN)} plan`, value: money(lineSum((k) => k === "plan")) },
  {
    label: `Own email sender, own WhatsApp number, ${EXTRA_BRANCHES === 1 ? "extra branch" : `${n(EXTRA_BRANCHES)} extra branches`} and ${count(EXTRA_STAFF, "staff login", "staff logins")}`,
    value: money(lineSum((k) => EXAMPLE_ADDONS.includes(k))),
  },
  {
    label: `Payroll and WPS for ${n(EXAMPLE_PAYROLL)} employees`,
    value: money(lineSum((k) => k === "add_on:payroll")),
  },
  {
    label: "Use above the allowances",
    value: money(lineSum((k) => k.startsWith("meter:") || k === "athletes")),
  },
  { label: "Subtotal", value: money(EXAMPLE.uncappedMinor), strong: true },
  ...(ADJUSTMENT < 0
    ? [
        {
          label: `Best-price adjustment: ${NAME(EXAMPLE_UP)} would bill ${money(EXAMPLE_NEXT.totalMinor)}`,
          value: `-${money(-ADJUSTMENT)}`,
        },
      ]
    : []),
  { label: "You pay", value: money(EXAMPLE.totalMinor), strong: true },
];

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

export const PRICING_PAGES: PageDoc[] = [
  {
    _type: "page",
    _id: "page.pricing",
    slug: "pricing",
    path: "/pricing",
    title: "Pricing",
    seo: {
      title: "Pricing",
      description: `Four plans for sports academies, Starter to Enterprise, in Gulf currencies or USD, and a ${TRIAL_DAYS}-day free trial. Coach, family and athlete apps in every plan.`,
    },
    sections: [
      {
        _type: "pricingPlans",
        _key: "plans",
        anchor: "plans",
        isPageHeading: true,
        eyebrow: "Pricing",
        title: "Pay for the academy you run",
        titleMark: "you run",
        lede: `Start with a ${TRIAL_DAYS}-day free trial of every ${TRIAL_PLAN_NAME} feature, then pick the plan that fits your athletes, branches and staff. Plans differ by size only. Every plan includes the coach, family and athlete apps, guardian safety and an academy website.`,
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
          title: `${TRIAL_DAYS} days free, on ${TRIAL_PLAN_NAME}`,
          body: "Set up with your own teams and times. After the trial the academy is read-only until you choose a plan.",
          cta: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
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
          headNote: "No VAT charged. Prices are set for each currency, never converted on the day.",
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
      },
      {
        _type: "pricingCurrencies",
        _key: "currencies",
        anchor: "currencies",
        tone: "muted",
        eyebrow: "Your currency",
        title: "Every plan in every Gulf currency",
        lede: "The same plans in the UAE, Saudi Arabia, Qatar, Kuwait, Bahrain and Oman, each priced in its own currency. Everywhere else pays in US dollars.",
        columnLabel: "Currency",
        yearlyLine: "{price} yearly",
        fromLine: "from {price}",
        agreed: "yearly price agreed",
        current: "Shown above",
        points: [
          `Monthly prices; yearly billing charges ${word(ANNUAL_MONTHS_CHARGED)} months for twelve`,
          "No VAT charged on Academorix plans",
          "Dinar and rial prices show three decimals, as they are charged",
        ],
      },
      {
        _type: "pricingIncluded",
        _key: "every-plan",
        anchor: "every-plan",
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
        tone: "muted",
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
          frame: "stage",
          src: "/shots/pricing/billing-usage.webp",
          width: 1578,
          height: 843,
          alt: "Billing and usage in the console: this month's athletes, AI credits, storage, video, SMS and WhatsApp against the plan's allowances, with alerts at 80% and 100%.",
          caption: "Every meter, its forecast and its price above the allowance, in one table.",
          status: "coming",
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
        note: "The messages these send, by push, email, SMS or WhatsApp, are never counted against an allowance.",
      },
      {
        _type: "pricingEnterprise",
        _key: "enterprise",
        anchor: "enterprise",
        eyebrow: "Enterprise",
        title: "Running schools, federations or several brands?",
        body: `${NAME("enterprise")} starts at ${n(ENTERPRISE.limits.athletes ?? 0)} athletes and ${word(ACADEMIES("enterprise") ?? 0)} academies under one organization, with a named manager and terms agreed with you.`,
        points: [
          `${Word(ACADEMIES("enterprise") ?? 0)} academies and unlimited branches, more by contract`,
          "A named manager and a 4-hour response",
          "Guided onboarding with your data imported",
          `A card fee of ${fee(ENTERPRISE.payFeeBps)} on family payments`,
          `A ${ENTERPRISE_TERM}-month minimum term`,
        ],
        cta: { label: "Talk to sales", href: "/contact" },
        pictogram: "class",
        card: {
          id: "enterprise",
          from: "from",
          perMonth: "a month",
          note: "No VAT charged. The yearly price is agreed with you.",
          link: { label: "Compare every plan", href: "#compare" },
        },
      },
      {
        // Prices from the pricing catalogue (D1–D29, 2026-11-15), in AED; "Coming" where the
        // LandPricingAddOns board marks it (its purchase flow is not built yet).
        _type: "pricingAddOns",
        _key: "addons",
        anchor: "add-ons",
        tone: "muted",
        eyebrow: "Add-ons",
        title: "Add only what you need",
        lede: "Extras are add-ons, each priced once in Apps. Higher plans include more of them, so moving up is the better deal once you need several.",
        items: [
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
            body: "Match and training footage turned into numbers your coaches approve.",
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
        ],
        note: "Add-ons are bought in Apps, in the console. Prices in UAE dirhams, no VAT charged.",
        land: {
          more: "See every add-on",
          link: { label: "See every add-on and compare plans", href: "#compare" },
          items: [
            {
              id: "own_domain",
              icon: "globe",
              featured: true,
              price: `${money(priceOn("own_domain", "starter"))} a month`,
              summary: PRO_DOMAIN
                ? `A priced add-on on ${NAME("starter")}, included from ${NAME("pro")}.`
                : "A priced add-on on every plan.",
              facts: [
                {
                  label: "Price",
                  value: PRO_DOMAIN
                    ? `${money(priceOn("own_domain", "starter"))} a month on ${NAME("starter")}`
                    : `${money(priceOn("own_domain", "starter"))} a month`,
                },
                { label: "Included on", value: includedOn("own_domain") },
                { label: "Needs", value: needs("own_domain") },
              ],
            },
            {
              id: "white_label",
              icon: "tag",
              status: "coming",
              featured: true,
              price: `${money(priceOn("white_label", "pro"))} a month`,
              summary: `From ${NAME("pro")}: no Powered by Academorix. Included on ${includedOn("white_label").replace(", ", " and ")}.`,
              facts: [
                { label: "Price", value: `${money(priceOn("white_label", "pro"))} a month` },
                { label: "Included on", value: includedOn("white_label") },
                { label: "Needs", value: needs("white_label") },
              ],
            },
            {
              id: "email_sender",
              icon: "mail",
              status: "coming",
              facts: [
                { label: "Price", value: `${money(priceOn("email_sender", "starter"))} a month` },
                { label: "Included on", value: includedOn("email_sender") },
                { label: "Needs", value: needs("email_sender") },
              ],
            },
            {
              id: "whatsapp_number",
              icon: "comments",
              status: "coming",
              facts: [
                { label: "Price", value: pricesOn("whatsapp_number") },
                { label: "Set-up", value: `${money(setupOf("whatsapp_number"))} once` },
                { label: "Included on", value: includedOn("whatsapp_number") },
              ],
            },
            {
              id: "sms-sender",
              icon: "megaphone",
              facts: [
                { label: "Price", value: "Free to connect" },
                { label: "Billed by", value: "Your Unifonic or Twilio account" },
                { label: "Needs", value: "Any plan" },
              ],
            },
            {
              id: "branded_app",
              icon: "phone",
              status: "coming",
              featured: true,
              price: `${money(priceOn("branded_app", "business"))} a month`,
              summary: `From ${NAME("business")}, billed yearly, plus ${money(setupOf("branded_app"))} to set up.`,
              facts: [
                {
                  label: "Price",
                  value: `${money(priceOn("branded_app", "business"))} a month on ${NAME("business")}, ${amount(priceOn("branded_app", "enterprise"))} on ${NAME("enterprise")}, billed yearly`,
                },
                { label: "Set-up", value: `${money(setupOf("branded_app"))} once` },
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
                    .map((p) => n(footageHours(p)))
                    .join(
                      ", ",
                    )} or ${n(footageHours("enterprise"))} footage hours a month, by plan`,
                },
                {
                  label: "Then",
                  value: `${money(METERS["video.footage_minutes"].overage?.AED ?? 0)} an hour, or ${n(VIDEO_PACKS.video_10h.footageHours)} hours for ${money(VIDEO_PACKS.video_10h.prices.AED ?? 0)}`,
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
                  value: `${money(priceOn("payroll", "starter"))} on ${NAME("starter")}, ${amount(priceOn("payroll", "pro"))} on ${NAME("pro")}, with ${n(unitsWith("payroll", "starter"))} employees`,
                },
                {
                  label: "Then",
                  value: `${money(perUnitOn("payroll", "starter"))} an employee a month`,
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
                  value: `${n(apiFor("business"))} requests on ${NAME("business")}, ${n(apiFor("enterprise"))} on ${NAME("enterprise")}`,
                },
                {
                  label: "Then",
                  value: `${money(METERS["api.requests"].overage?.AED ?? 0)} per ${n(METERS["api.requests"].per)}`,
                },
                { label: "Needs", value: needs("developer_api") },
              ],
            },
            {
              id: "live_streaming",
              icon: "video",
              status: "coming",
              facts: [
                { label: "Price", value: pricesOn("live_streaming") },
                { label: "Included on", value: includedOn("live_streaming") },
                { label: "Needs", value: needs("live_streaming") },
              ],
            },
            {
              id: "ads_connector",
              icon: "megaphone",
              status: "coming",
              facts: [
                { label: "Price", value: pricesOn("ads_connector") },
                { label: "Included on", value: includedOn("ads_connector") },
                { label: "Needs", value: needs("ads_connector") },
              ],
            },
          ],
        },
      },
      {
        _type: "pricingBestPrice",
        _key: "best-price",
        anchor: "best-price",
        eyebrow: "Best price",
        status: "coming",
        title: "Stacking never beats moving up",
        body: `On ${NAME("starter")} and ${NAME("pro")}, your bill never passes what the next plan would cost for the same month. The difference comes off as a best-price adjustment.`,
        example: {
          title: `An example month on ${NAME(EXAMPLE_PLAN)}`,
          note: "No VAT charged",
          rows: EXAMPLE_ROWS,
          footer: `At 85% of the step up, the console shows what ${NAME(EXAMPLE_UP)} would include for the difference.`,
        },
      },
      {
        _type: "pricingEstimator",
        _key: "estimator",
        anchor: "estimate",
        eyebrow: "Estimator",
        title: "Estimate your monthly price",
        lede: "Move the sliders to your size and pick your add-ons. We choose the lowest-cost plan that fits, counting extra athletes where that costs less than moving up a plan.",
        athletes: { label: "Athletes", min: 5, max: 2000, step: 5, initial: 180 },
        branches: { label: "Branches", min: 1, max: 12, step: 1, initial: 2 },
        note: "Estimate only, before card processing fees. Your quote is confirmed on the demo call.",
        overLimit: {
          title: "You're Enterprise-sized",
          body: `More than ${LARGEST.branches} branches is an ${NAME("enterprise")} plan. We price it with you, based on your branches, programmes and rollout.`,
          cta: { label: "Talk to sales", href: "/contact" },
        },
        cta: { label: "Get an exact quote", href: "/demo" },
        land: {
          staff: { label: "Staff logins", min: 1, max: 60, step: 1, initial: 12 },
          fewer: "Fewer",
          more: "More",
          billingLabel: "Billing",
          bestFit: "Best fit",
          perMonth: "a month, no VAT charged",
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
          extraAthletes: "Extra athletes",
          vat: "VAT",
          vatValue: "None charged",
          total: "A month, no VAT charged",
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
          title: "Price, no VAT charged",
          monthly: "A month",
          yearly: "A month, billed yearly",
          term: "Minimum term",
          agreed: "Agreed with you",
          termMonthly: "Monthly",
          termMonths: "{count} months",
          caption: "Prices in {currency}",
          phoneHint: "No VAT charged. Open a group to see its rows.",
          statuses: [
            "White label",
            "Own email sender",
            "Own WhatsApp number",
            "Live streaming",
            "Branded store app, billed yearly",
            "Ads connector",
          ].map((feature) => ({ feature, status: "coming" as const })),
          groupNotes: [
            { module: "Price, no VAT charged", note: "Monthly and yearly" },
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
                return a === null ? "Unlimited" : n(a);
              }),
              perPlan(`Each athlete above the cap plus ${TOLERANCE}%`, (p) =>
                money(PLAN_CATALOGUE[p].athleteOverage.AED),
              ),
              perPlan("Academies", (p) => {
                const a = ACADEMIES(p);
                return a === null ? "Unlimited" : n(a);
              }),
              perPlan("Branches", (p) => {
                const b = ACADEMY_PLANS[p].limits.branches;
                return b === null ? "Unlimited" : n(b);
              }),
              perPlan("Staff logins", (p) => {
                const s = ACADEMY_PLANS[p].limits.staffLogins;
                return s === null ? "Unlimited" : n(s);
              }),
            ],
          },
          {
            module: "Allowances each month",
            pictogram: "report",
            rows: [
              perPlan("AI credits", (p) => n(AI_TOKEN_CREDITS_PER_MONTH[p] ?? 0)),
              perPlan("Storage", (p) => `${n(storageGb(p) ?? 0)} GB`),
              perPlan("Video analysis, footage hours", (p) => n(footageHours(p))),
              perPlan("SMS segments", (p) => n(PLAN_CATALOGUE[p].allowances.sms)),
              perPlan("WhatsApp messages", (p) => n(PLAN_CATALOGUE[p].allowances.whatsapp)),
              perPlan("Bulk and marketing email", (p) =>
                n(PLAN_CATALOGUE[p].allowances["email.bulk"]),
              ),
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
              perPlan("Your own domain", (p) => addOnCell("own_domain", p)),
              perPlan("White label", (p) => addOnCell("white_label", p)),
              perPlan("Own email sender", (p) => addOnCell("email_sender", p)),
              perPlan("Own WhatsApp number", (p) => addOnCell("whatsapp_number", p)),
              perPlan("Payroll and WPS", (p) => addOnCell("payroll", p)),
              perPlan("Developer API", (p) => addOnCell("developer_api", p)),
              perPlan("Live streaming", (p) => addOnCell("live_streaming", p)),
              perPlan("Branded store app, billed yearly", (p) => addOnCell("branded_app", p)),
              perPlan("Ads connector", (p) => addOnCell("ads_connector", p)),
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
              perPlan("Card fee on family payments", (p) => fee(ACADEMY_PLANS[p].payFeeBps)),
              perPlan("Support", (p) => SUPPORT[p].table),
            ],
          },
        ],
        note: "No VAT is charged on Academorix prices. Usage above an allowance is billed monthly at the price shown in the console. The card fee is on top of the card provider's own fee. Add-on and usage prices are in UAE dirhams.",
      },
      {
        _type: "pricingFaq",
        _key: "faq",
        anchor: "faq",
        eyebrow: "Questions",
        title: "Before you choose",
        lede: "No VAT is charged on Academorix plans. What families pay you shows VAT where it applies, in the app and on every invoice.",
        structuredData: true,
        items: [
          {
            q: "What happens after the free trial?",
            a: `The trial runs for ${TRIAL_DAYS} days on ${TRIAL_PLAN_NAME}, with no card. We remind you on day 10 and day 14. If you don't choose a plan, the academy turns read-only: nothing is deleted, and safety features keep working.`,
          },
          {
            q: "What if we pass our plan's athletes?",
            a: `The academy keeps working. Athletes are counted on the busiest day of the month, and up to ${TOLERANCE}% above your plan's athletes is free. Past that, each athlete costs ${OVERAGE_LINE} a month, by plan. The free trial stops at ${TRIAL_ATHLETES}, so you choose a plan to add more.`,
          },
          {
            q: "Is VAT included?",
            a: `${VAT_NOTE} What families pay your academy follows your academy's own VAT status, shown in the app and on every invoice.`,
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
      {
        _type: "cta",
        _key: "cta",
        title: "Get a price for your academy",
        body: "Tell us your sports, branches and size. We set up a practice academy with them and show you what you would pay.",
        primary: { label: "Book a demo", href: "/demo" },
        secondary: { label: "Talk to sales", href: "/contact" },
      },
    ],
  },
];

export const DOCS: AnyDoc[] = PRICING_PAGES;
