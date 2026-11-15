/**
 * Documents of the "pricing" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it:
 * this `page.pricing` replaces the one in `../pricing.ts`, keeping every section that is still true
 * and restructuring it to the LandPricing, LandPricingAddOns and LandPricingPhone boards.
 *
 * Numbers come from code: plan prices from the price book version checkouts quote
 * (`@academorix/domain` price books), limits, storage, payment fee and allowances from
 * `ACADEMY_PLANS` / `PLAN_CATALOGUE`, add-on inclusion from `ADD_ONS`, the trial from `TRIAL_*`.
 * Only what an academy can get today is offered (pricing review 2026-11-14): an add-on or limit that
 * is not on sale reads "Coming soon" and carries no price; extra athletes are not billed yet.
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
  MOST_POPULAR_PLAN,
  PLAN_CATALOGUE,
  TRIAL_DAYS,
  TRIAL_PLAN,
  VIDEO_ANALYSES_PER_MONTH,
  AI_TOKEN_CREDITS_PER_MONTH,
  priceBookVersionAt,
  quotableVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  type AcademyPlanId,
  type AddOnId,
  type PriceQuote,
} from "@academorix/domain";

import { START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, PageDoc, PriceTable, PricingCell } from "../../schema";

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

/** Extra athletes are not billed yet (pricing review 2026-11-14): no extra-athlete price. */
const NOT_BILLED_YET = null;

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

/** A basis-point fee as words: 150 → "1.5%". */
const fee = (bps: number) => `${n(bps / 100)}%`;
const FEES = PLAN_IDS.map((p) => `${fee(ACADEMY_PLANS[p].payFeeBps)} on ${NAME(p)}`);
const FEE_LIST = `${FEES.slice(0, -1).join(", ")} and ${FEES.at(-1)}`;

/** The plan the free trial runs on, and its limits. */
const TRIAL_PLAN_NAME = NAME(TRIAL_PLAN);
const TRIAL_LIMITS = ACADEMY_PLANS[TRIAL_PLAN].limits;
const TRIAL_ATHLETES = count(TRIAL_LIMITS.athletes ?? 0, "athlete", "athletes");
const TRIAL_BRANCHES = count(TRIAL_LIMITS.branches ?? 0, "branch", "branches");
const TRIAL_STAFF = count(TRIAL_LIMITS.staffLogins ?? 0, "staff login", "staff logins");

/** The largest self-serve plan: past it, the estimator says Enterprise. */
const LARGEST = ACADEMY_PLANS.business.limits;
const ENTERPRISE = ACADEMY_PLANS.enterprise;
const ENTERPRISE_TERM = PLAN_CATALOGUE.enterprise.minimumTermMonths;

/** The VAT line every price display carries: Figentra is not VAT-registered. */
export const VAT_NOTE =
  "No VAT charged: Figentra Technologies FZ-LLC is not registered for VAT, so no Academorix price, plan or add-on carries VAT.";

/** Academies one subscription includes, by plan (`ACADEMY_PLANS[…].organization`). */
const ACADEMIES = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].organization.academies;

/** A cell for an add-on or limit that isn't on sale yet. */
const SOON = "Coming soon";

/* ---------------------------------------------------------------- comparison and add-ons */

/** A comparison row: true = "yes", false = "no", anything else is text. */
const row = (feature: string, ...cells: (boolean | string)[]) => ({
  feature,
  values: cells.map((c): PricingCell => (c === true ? "yes" : c === false ? "no" : { text: c })),
});
const perPlan = (feature: string, cell: (plan: AcademyPlanId) => boolean | string) =>
  row(feature, ...PLAN_IDS.map(cell));

/**
 * Add-ons whose feature an academy can use today where its plan includes it (the rest of the
 * catalogue is decided but not built or not on sale: "Coming soon" everywhere).
 */
const LIVE: ReadonlySet<AddOnId> = new Set<AddOnId>([
  "basic_look",
  "e_signatures",
  "own_domain",
  "payroll",
  "developer_api",
  "guided_onboarding",
  "premium_support",
  "extra_branch",
  "extra_staff_login",
]);

/** "Pro or higher" / "Any plan" from an add-on's minimum plan. */
const needs = (id: AddOnId) => {
  const min = ADD_ONS[id].minimumPlan;
  return !min || min === "starter" ? "Any plan" : `${NAME(min)} or higher`;
};

/** The plans that include an add-on, by name ("Business, Enterprise"). */
const includedOn = (id: AddOnId) =>
  PLAN_IDS.filter((p) => ADD_ONS[id].perPlan[p].kind === "included")
    .map(NAME)
    .join(", ");

/** How an add-on stands on a plan, in words: never a price for something not on sale. */
const addOnCell = (id: AddOnId, plan: AcademyPlanId): boolean | string => {
  const on = ADD_ONS[id].perPlan[plan];
  const def = ADD_ONS[id];
  switch (on.kind) {
    case "not_sold":
      return def.minimumPlan ? `Needs ${NAME(def.minimumPlan)}` : "Not available";
    case "contract":
      return "By contract";
    case "included":
      if (!LIVE.has(id)) return SOON;
      if (def.kind === "capacity") return "Unlimited";
      return on.quantity && def.unitMeter ? `Included for ${n(on.quantity)}` : true;
    case "price":
      // Priced by the owner (D1–D29) but not purchasable until its flow ships (launchState "soon").
      return def.launchState === "live" ? "In Apps, in the console" : SOON;
  }
};

const payrollFor = (plan: AcademyPlanId) => {
  const on = ADD_ONS.payroll.perPlan[plan];
  return on.kind === "included" ? (on.quantity ?? 0) : 0;
};
const apiFor = (plan: AcademyPlanId) => {
  const on = ADD_ONS.developer_api.perPlan[plan];
  return on.kind === "included" ? (on.quantity ?? 0) : 0;
};

/** Sidekick credits a month ("6,000+" on Enterprise: more by contract). */
const aiCredits = (plan: AcademyPlanId): string => {
  const credits = AI_TOKEN_CREDITS_PER_MONTH[plan];
  if (credits === null) return "Unlimited";
  return `${n(credits)}${plan === "enterprise" ? "+" : ""}`;
};
/** Video Analytics footage hours a month (one video = 2 hours, D5). */
const videoHours = (plan: AcademyPlanId): string =>
  `${n(VIDEO_ANALYSES_PER_MONTH[plan] * 2)}${plan === "enterprise" ? "+" : ""}`;

const SUPPORT: Record<AcademyPlanId, { card: string; table: string }> = {
  starter: { card: "Email", table: "Email, 2 working days" },
  pro: { card: "Chat", table: "Chat, 1 working day" },
  business: { card: "Priority, phone", table: "Priority, same day" },
  enterprise: { card: "Named manager", table: "Named manager, 4-hour response" },
};

/* -------------------------------------------------------------------------------- document */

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
        lede: `Start with a ${TRIAL_DAYS}-day free trial of every ${TRIAL_PLAN_NAME} feature, then pick the plan that fits your athletes, branches and staff. Every plan includes the coach, family and athlete apps, and guardian safety.`,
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
          {
            id: "starter",
            name: NAME("starter"),
            forWho: "Small academies getting off spreadsheets.",
            monthly: monthly("starter", 68_00),
            yearly: yearly("starter", 56_00),
            ...limits("starter"),
            overage: NOT_BILLED_YET,
            paymentFeeBps: ACADEMY_PLANS.starter.payFeeBps,
            storageGb: storageGb("starter"),
            features: ["Your crest and colours, and e-signatures"],
            cta: { label: "Start free trial", href: `${START_TRIAL_HREF}?plan=starter` },
          },
          {
            id: "pro",
            name: NAME("pro"),
            forWho: "Growing academies with more squads and programmes.",
            monthly: monthly("pro", 122_00),
            yearly: yearly("pro", 101_00),
            ...limits("pro"),
            overage: NOT_BILLED_YET,
            paymentFeeBps: ACADEMY_PLANS.pro.payFeeBps,
            storageGb: storageGb("pro"),
            features: [`Everything in ${NAME("starter")}, plus your own domain`],
            cta: { label: "Start free trial", href: `${START_TRIAL_HREF}?plan=pro` },
            // MOST_POPULAR_PLAN in @academorix/domain; the free trial runs on this plan too.
            featured: MOST_POPULAR_PLAN === "pro",
            badge: "Most popular",
          },
          {
            id: "business",
            name: NAME("business"),
            forWho: "Multi-branch academies.",
            monthly: monthly("business", 218_00),
            yearly: yearly("business", 181_00),
            ...limits("business"),
            overage: NOT_BILLED_YET,
            paymentFeeBps: ACADEMY_PLANS.business.payFeeBps,
            storageGb: storageGb("business"),
            features: [
              `Everything in ${NAME("pro")}, plus payroll for ${payrollFor("business")} employees and the developer API`,
              "Coming: white label, your own email sender and WhatsApp number",
            ],
            cta: { label: "Start free trial", href: `${START_TRIAL_HREF}?plan=business` },
          },
          {
            id: "enterprise",
            name: NAME("enterprise"),
            forWho: "Groups, federations and schools.",
            monthly: null,
            yearly: null,
            fromPrice: monthly("enterprise", 681_00),
            ...limits("enterprise"),
            overage: NOT_BILLED_YET,
            paymentFeeBps: ACADEMY_PLANS.enterprise.payFeeBps,
            storageGb: storageGb("enterprise"),
            features: [
              `Everything in ${NAME("business")}, plus payroll for ${payrollFor("enterprise")} employees and guided onboarding`,
              "Coming: live streaming and wearables",
            ],
            cta: { label: "Talk to sales", href: "/demo?plan=enterprise" },
          },
        ],
        assurances: [
          "No card needed",
          "No setup fee on any plan",
          "Monthly plans cancel any time",
          "Free for families to use",
        ],
        note: `${VAT_NOTE} Card processing fees charged by the payment provider apply on top of the Academorix payment fee.`,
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
          supportLabel: "Support",
          support: PLAN_IDS.map((id) => ({ id, text: SUPPORT[id].card })),
          appsLabel: "Apps included",
          perMonth: "a month",
          from: "from",
          yearlyLine: "{price} a month if billed yearly",
          monthlyLine: "{price} a month if billed monthly",
          contractLine: `${ENTERPRISE_TERM} months minimum, yearly price agreed`,
          headNote:
            "No VAT charged. Each currency has its own prices, set in advance and never converted on the day.",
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
        yearlyLine: "{price} a month billed yearly",
        fromLine: "from {price}",
        agreed: "yearly price agreed",
        current: "Shown above",
        points: [
          `Prices a month; yearly billing charges ${ANNUAL_MONTHS_CHARGED} months for 12`,
          "No VAT charged on any Academorix price",
          "Each currency has its own prices, never converted on the day",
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
            body: "Card, Apple Pay and Google Pay, paid straight to your academy's own Stripe account.",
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
        eyebrow: "Never blocked",
        title: "Grow past a plan without hitting a wall",
        status: "coming",
        body: "Each plan comes with monthly allowances. With metered billing, going over one never stops the academy: you are told at 80% and at 100%, and the extra is billed at a price published in advance.",
        checks: [
          "Passing your plan's athletes stops nothing; extra athletes are not billed until their price is published, with notice",
          "The card fee is a share of each family card payment, on top of the card provider's own fee",
          "Set your own spending cap: only optional use such as AI or video pauses",
          "Packs of AI credits, video hours and messages for busy months",
        ],
        shot: {
          frame: "detail",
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
        body: "On every plan, safety is never metered: registers, pickup and safeguarding are never counted against an allowance, on any channel.",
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
        body: `${NAME("enterprise")} starts at ${n(ENTERPRISE.limits.athletes ?? 0)} athletes and ${n(ACADEMIES("enterprise") ?? 0)} academies under one organization, with a named manager and terms agreed with you.`,
        points: [
          `${n(ACADEMIES("enterprise") ?? 0)} academies and unlimited branches and staff logins, more by contract`,
          "A named manager and a 4-hour response",
          "Guided onboarding with your data imported and staff trained",
          `A card fee of ${fee(ENTERPRISE.payFeeBps)} on family payments`,
          `A ${ENTERPRISE_TERM}-month minimum term, invoiced on an annual contract`,
          "School partnerships and after-school programmes",
          "Federations and multi-brand groups",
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
        // Priced by the owner (D1–D29) but not purchasable yet: listed as coming, with no price
        // promise (pricing review 2026-11-14). Prices are published before each goes on sale.
        _type: "pricingAddOns",
        _key: "addons",
        anchor: "add-ons",
        tone: "muted",
        eyebrow: "Add-ons",
        title: "Add only what you need",
        lede: "Extras are add-ons, each with one price, bought in Apps in the console. Higher plans include more of them, so moving up is the better deal once you need several.",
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
            body: "Only your academy's brand: no Powered by Academorix on your pages and emails, and your own fonts.",
            price: null,
          },
          {
            id: "branded_app",
            name: "Your own app",
            body: "Your academy's own app in the App Store and Google Play, with your name and icon.",
            price: null,
          },
          {
            id: "email_sender",
            name: "Your own email sender",
            body: "Emails to families come from an address at your domain instead of via Academorix.",
            price: null,
          },
          {
            id: "whatsapp_number",
            name: "Your own WhatsApp number",
            body: "Messages to families come from your academy's own number.",
            price: null,
          },
          {
            id: "sms-sender",
            name: "SMS sender name",
            body: "Texts show your academy's name instead of a number, through your own provider account.",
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
            body: "Matches streamed to your families in the app, with replays.",
            price: null,
          },
          {
            id: "extra-athletes",
            name: "Extra athletes",
            body: "Grow past your plan's athletes without moving up. Until this is live, extra athletes on a paid plan are not billed.",
            price: null,
          },
          {
            id: "extra-branches",
            name: "Extra branches and academies",
            body: "Add a branch or another academy to the plan you are on.",
            price: null,
          },
        ],
        note: "Add-ons marked Coming aren't on sale yet. We publish each price before it is.",
        land: {
          more: "See every add-on",
          link: { label: "Compare every plan", href: "#compare" },
          items: [
            {
              id: "own_domain",
              icon: "globe",
              featured: true,
              facts: [
                { label: "Price", value: `${SOON} on ${NAME("starter")}` },
                { label: "Included on", value: includedOn("own_domain") },
                { label: "Needs", value: needs("own_domain") },
              ],
            },
            {
              id: "white_label",
              icon: "tag",
              status: "coming",
              featured: true,
              facts: [
                { label: "Included on", value: includedOn("white_label") },
                { label: "Needs", value: needs("white_label") },
              ],
            },
            {
              id: "branded_app",
              icon: "phone",
              status: "coming",
              featured: true,
              facts: [
                { label: "Billed", value: "Yearly, with a set-up fee" },
                { label: "Needs", value: needs("branded_app") },
              ],
            },
            {
              id: "email_sender",
              icon: "mail",
              status: "coming",
              facts: [
                { label: "Included on", value: includedOn("email_sender") },
                { label: "Needs", value: needs("email_sender") },
              ],
            },
            {
              id: "whatsapp_number",
              icon: "comments",
              status: "coming",
              facts: [
                { label: "Included on", value: includedOn("whatsapp_number") },
                { label: "Needs", value: needs("whatsapp_number") },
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
              id: "video-analysis",
              icon: "video",
              status: "beta",
              facts: [
                {
                  label: "Allowance",
                  value: `${PLAN_IDS.map((p) => n(VIDEO_ANALYSES_PER_MONTH[p] * 2)).join(", ")} footage hours a month, by plan`,
                },
                { label: "Needs", value: "Any plan" },
              ],
            },
            {
              id: "payroll",
              icon: "wallet",
              facts: [
                {
                  label: "Included on",
                  value: `${NAME("business")} for ${payrollFor("business")}, ${NAME("enterprise")} for ${payrollFor("enterprise")} employees`,
                },
                { label: "Price", value: `${SOON} on ${NAME("starter")} and ${NAME("pro")}` },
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
                { label: "Needs", value: needs("developer_api") },
              ],
            },
            {
              id: "live_streaming",
              icon: "video",
              status: "coming",
              facts: [
                { label: "Included on", value: includedOn("live_streaming") },
                { label: "Needs", value: needs("live_streaming") },
              ],
            },
            {
              id: "extra-athletes",
              icon: "persons",
              status: "coming",
              facts: [{ label: "Needs", value: "Any plan" }],
            },
            {
              id: "extra-branches",
              icon: "branches",
              status: "coming",
              facts: [{ label: "Needs", value: "Any plan" }],
            },
          ],
        },
      },
      {
        _type: "pricingEstimator",
        _key: "estimator",
        anchor: "estimate",
        eyebrow: "Estimator",
        title: "Estimate your monthly price",
        titleMark: "monthly price",
        lede: "Set your athletes, branches and staff logins. We pick the lowest-cost plan that fits.",
        athletes: { label: "Athletes", min: 5, max: 2000, step: 5, initial: 180 },
        branches: { label: "Branches", min: 1, max: 12, step: 1, initial: 2 },
        note: "Estimate only, before the online payment fee and card processing fees. No VAT charged. Your quote is confirmed on the demo call.",
        overLimit: {
          title: "You're Enterprise-sized",
          body: `More than ${LARGEST.branches} branches or about ${n(LARGEST.athletes ?? 0)} athletes is an ${NAME("enterprise")} plan. We price it with you, based on your branches, programmes and rollout.`,
          cta: { label: "Talk to sales", href: "/contact" },
        },
        cta: { label: "Get an exact quote", href: "/demo" },
        land: {
          staff: { label: "Staff logins", min: 1, max: 60, step: 1, initial: 12 },
          fewer: "Fewer",
          more: "More",
          billingLabel: "Billing",
          bestFit: "Best fit",
          perMonth: "a month",
          planLine: "{plan} plan, {athletes} of {included} athletes",
          planOnly: "{plan} plan",
          perAthlete: "About {price} an athlete.",
          cardFee: "Card fee on family payments: {fee}.",
          nextPlan: "{plan} would cost {price} for the same academy.",
          trial: { label: "Start free trial", href: START_TRIAL_HREF },
        },
      },
      {
        _type: "pricingComparison",
        _key: "compare",
        anchor: "compare",
        eyebrow: "Compare",
        title: "Everything in each plan",
        titleMark: "each plan",
        lede: "Limits are per academy account. Items marked Coming soon aren't on sale yet.",
        planIds: [...PLAN_IDS],
        priceGroup: {
          title: "Price",
          monthly: "A month",
          yearly: "A month, billed yearly",
          term: "Minimum term",
          agreed: "Agreed with you",
          termMonthly: "Monthly",
          termMonths: "{count} months",
          caption: "Prices in {currency}",
        },
        groups: [
          {
            module: "Capacity",
            pictogram: "venue",
            rows: [
              perPlan("Athletes", (p) => {
                const a = ACADEMY_PLANS[p].limits.athletes;
                return a === null ? "Unlimited" : n(a);
              }),
              perPlan("Extra athlete a month", () => SOON),
              perPlan("Branches", (p) => {
                const b = ACADEMY_PLANS[p].limits.branches;
                return b === null ? "Unlimited" : n(b);
              }),
              perPlan("Academies", (p) => {
                const a = ACADEMIES(p);
                return a === null ? "Unlimited" : n(a);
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
              perPlan("Sidekick AI credits", aiCredits),
              perPlan("Storage", (p) => `${n(storageGb(p) ?? 0)} GB`),
              perPlan("Video Analytics footage hours (beta)", videoHours),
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
              perPlan("Player cards, Coach Studio and notifications", () => true),
              perPlan("Academy crest and colours, and e-signatures", () => true),
            ],
          },
          {
            module: "Add-ons: included, or coming",
            pictogram: "class",
            rows: [
              perPlan("Your own domain", (p) => addOnCell("own_domain", p)),
              perPlan("White label (your brand only)", (p) => addOnCell("white_label", p)),
              perPlan("Your own email sender", (p) => addOnCell("email_sender", p)),
              perPlan("Your own WhatsApp number", (p) => addOnCell("whatsapp_number", p)),
              perPlan("Payroll and WPS", (p) => addOnCell("payroll", p)),
              perPlan("Developer API", (p) => addOnCell("developer_api", p)),
              perPlan("Live streaming", (p) => addOnCell("live_streaming", p)),
              perPlan("Your own app in the App Store and Google Play", (p) =>
                addOnCell("branded_app", p),
              ),
              perPlan("Extra branch", (p) => addOnCell("extra_branch", p)),
              perPlan("Extra staff login", (p) => addOnCell("extra_staff_login", p)),
              perPlan("Premium support, 4-hour response", (p) => addOnCell("premium_support", p)),
              perPlan("Guided onboarding", (p) => addOnCell("guided_onboarding", p)),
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
        note: `${VAT_NOTE} The card fee is on top of the card provider's own fee.`,
      },
      {
        _type: "faq",
        _key: "faq",
        anchor: "faq",
        eyebrow: "Questions",
        title: "Before you choose",
        structuredData: true,
        items: [
          {
            q: "Is there a free trial?",
            a: `Yes. Every new academy gets ${TRIAL_DAYS} days free with every ${TRIAL_PLAN_NAME} feature: up to ${TRIAL_ATHLETES}, ${TRIAL_BRANCHES} and ${TRIAL_STAFF}, and no card needed to start. Your own domain can be connected once you choose a plan. We remind you by email and in the app on day 10 and day 14, and you can choose a plan at any time during the trial.`,
          },
          {
            q: "What happens after the free trial?",
            a: `If you haven't chosen a plan after ${TRIAL_DAYS} days, your academy becomes read-only. All your data is kept and everything stays readable, from schedules and athletes to invoices and reports. Changes are paused with a “Choose a plan to keep working” message until you choose a plan, and then you carry on where you left off. Nothing is deleted.`,
          },
          {
            q: "What if we pass our plan's athletes?",
            a: `On a paid plan nothing stops when you pass your plan's athletes. Billing for extra athletes is coming: we'll publish its price and give you notice before it starts. The free trial stops at ${TRIAL_ATHLETES}, so you choose a plan to add more.`,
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
            a: "Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in USD.",
          },
          {
            q: "Is safeguarding included on every plan?",
            a: "Yes. Guardian safety and safe pickup are part of every plan and the free trial, and on every plan guardians can see who opened their child's record. Safety is never counted against an allowance.",
          },
          {
            q: "How does yearly billing work?",
            a: `Pay yearly and get ${12 - ANNUAL_MONTHS_CHARGED} months free: each plan shows its lower per-month price, billed once a year. Monthly plans can be cancelled at the end of any billing month.`,
          },
          {
            q: "What counts as an athlete?",
            a: "An athlete with an active membership in the month. Archived athletes and their history don't count towards your limit.",
          },
          {
            q: "Is there a setup fee?",
            a: `No setup fee on any plan. Every plan includes self-serve onboarding and the help centre. Guided onboarding (data import and two trainings) is included on ${NAME("enterprise")} and is coming soon for the other plans.`,
          },
        ],
      },
      {
        _type: "cta",
        _key: "cta",
        title: "Get a price for your academy",
        body: "Tell us your sports, branches and size. On a demo we size the plan with you and show you the app with your own sports.",
        primary: { label: "Book a demo", href: "/demo" },
        secondary: { label: "Talk to sales", href: "/contact" },
      },
    ],
  },
];

export const DOCS: AnyDoc[] = PRICING_PAGES;
