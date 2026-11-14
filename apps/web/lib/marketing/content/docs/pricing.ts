/**
 * Pricing page document. Owned by the pricing work stream.
 *
 * Owner decision, 2026-10-03 (replacing the 2026-09-29 pricing): four plans (Starter, Pro,
 * Business, Enterprise) and no Free plan. Every new academy starts a 15-day free trial with Pro
 * features and no card; after it the academy is read-only until a plan is chosen. Yearly billing
 * is "2 months free" shown per month, with per-athlete overage above each plan's allowance and
 * an online payment fee per plan.
 *
 * Every amount is integer minor units, per currency (not FX-converted at runtime). AED, SAR and
 * the Gulf currencies (QAR / KWD / BHD / OMR, owner decision 2026-10-18) come from the price book
 * version in force in `@academorix/domain` (`PRICE_BOOK_VERSIONS`), the same list academies are
 * billed on; USD is authored from the AED peg (÷ 3.6725, whole dollars; yearly = monthly × 10 ÷
 * 12, rounded down). Plan names and limits (athletes, branches, staff logins), the trial length
 * and the trial plan come from the same module, so the landing cannot drift from what the backend
 * enforces; so do the payment fee and storage (row 20.40, `scripts/pricing-catalogue.test.mjs`
 * checks it). The
 * overage rate is a landing-only commercial term, authored here.
 *
 * Figentra Technologies FZ-LLC is not VAT-registered: wherever prices are shown, the copy says
 * VAT is not currently charged (`VAT_NOTE`).
 */
import {
  ACADEMY_PLANS,
  AI_TOKEN_CREDITS_PER_MONTH,
  ANNUAL_MONTHS_CHARGED,
  MOST_POPULAR_PLAN,
  TRIAL_DAYS,
  TRIAL_PLAN,
  priceBookVersionAt,
  quotedMonthlyMinor,
  quotedPeriodMinor,
  type AcademyPlanId,
  VIDEO_ANALYSES_PER_MONTH,
  type PriceQuote,
} from "@academorix/domain";

import { START_TRIAL_HREF } from "../../site";
import type { PageDoc, PriceTable, PricingCell } from "../schema";

/** The currencies the price book carries for the Gulf (`high`) book, in the page's order. */
const BOOK_CURRENCIES = ["AED", "SAR", "QAR", "KWD", "BHD", "OMR"] as const;

/** The price book version in force when the page is built. */
const BOOK_VERSION = priceBookVersionAt(new Date()).version;

/** A price table from the price book (`amount` per quote) plus the authored `usd` in cents. */
const fromBook = (usd: number, amount: (q: PriceQuote) => number | null): PriceTable => {
  const table: PriceTable = { AED: 0, SAR: 0, USD: usd };
  for (const currency of BOOK_CURRENCIES) {
    const minor = amount({ book: "high", version: BOOK_VERSION, currency });
    if (minor === null) throw new Error(`price book v${BOOK_VERSION} has no ${currency} price`);
    table[currency] = minor;
  }
  return table;
};

/** A plan's monthly price from the price book, `usd` in cents. */
const monthly = (plan: AcademyPlanId, usd: number): PriceTable =>
  fromBook(usd, (q) => quotedMonthlyMinor(q, plan));

/** A plan's per-month price on yearly billing (a year of the book's price / 12), `usd` in cents. */
const yearly = (plan: AcademyPlanId, usd: number): PriceTable =>
  fromBook(usd, (q) => {
    const year = quotedPeriodMinor(q, plan, "year");
    return year === null ? null : year / 12;
  });

/** Gulf overage points beside AED / SAR, in minor units (three decimals for KWD / BHD / OMR). */
type Gulf = Pick<Required<PriceTable>, "QAR" | "KWD" | "BHD" | "OMR">;

/** Per-athlete overage, a landing-only commercial term: AED (= SAR), the Gulf points (row 5.16) and USD. */
const p = (aed: number, gulf: Gulf, USD: number): PriceTable => ({
  AED: aed,
  SAR: aed,
  ...gulf,
  USD,
});

/** A plan's file storage in GB from the platform price list (null = unlimited). */
const storageGb = (plan: AcademyPlanId): number | null => {
  const bytes = ACADEMY_PLANS[plan].storageBytes;
  return bytes === null ? null : bytes / 1024 ** 3;
};

/**
 * A plan's Sidekick credits a month from the platform price list (owner decision 2026-11-12:
 * "500" … "10,000+"; Enterprise is a contracted figure, so it reads "from").
 */
const aiCredits = (plan: AcademyPlanId): string => {
  const n = AI_TOKEN_CREDITS_PER_MONTH[plan];
  if (n === null) return "Unlimited";
  return `${n.toLocaleString("en-US")}${plan === "enterprise" ? "+" : ""}`;
};

/** A plan's Video Analytics videos a month ("1" … "20+"; one video = up to 2 hours of footage). */
const videoAnalyses = (plan: AcademyPlanId): string =>
  `${VIDEO_ANALYSES_PER_MONTH[plan].toLocaleString("en-US")}${plan === "enterprise" ? "+" : ""}`;

/** "1 branch" / "2 branches". */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A plan's limits from the platform price list: the card's numeric fields and its summary line. */
const limits = (plan: AcademyPlanId) => {
  const { athletes, branches, staffLogins } = ACADEMY_PLANS[plan].limits;
  const unlimited = athletes === null && branches === null && staffLogins === null;
  const parts = [
    athletes === null ? null : count(athletes, "athlete", "athletes"),
    branches === null ? null : count(branches, "branch", "branches"),
    staffLogins === null
      ? "unlimited staff logins"
      : count(staffLogins, "staff login", "staff logins"),
  ];
  return {
    limits: unlimited
      ? "Unlimited athletes, branches and staff logins"
      : parts.filter(Boolean).join(" · "),
    includedAthletes: athletes,
    maxBranches: branches,
    staffLogins,
  };
};

/** The plan the free trial runs on, and its limits ("200 athletes", "2 branches", …). */
const TRIAL_PLAN_NAME = ACADEMY_PLANS[TRIAL_PLAN].name;
const TRIAL_LIMITS = ACADEMY_PLANS[TRIAL_PLAN].limits;
const TRIAL_ATHLETES = count(TRIAL_LIMITS.athletes ?? 0, "athlete", "athletes");
const TRIAL_BRANCHES = count(TRIAL_LIMITS.branches ?? 0, "branch", "branches");
const TRIAL_STAFF = count(TRIAL_LIMITS.staffLogins ?? 0, "staff login", "staff logins");

/** The VAT line every price display carries: Figentra is not VAT-registered. */
export const VAT_NOTE =
  "VAT is not currently charged: Figentra Technologies FZ-LLC is not registered for VAT. If it registers, VAT will be added to fees where applicable.";

/** A comparison row: ✓ = "yes", — = "no", anything else is text. */
const row = (feature: string, ...cells: (boolean | string)[]) => ({
  feature,
  values: cells.map((c): PricingCell => (c === true ? "yes" : c === false ? "no" : { text: c })),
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
        tone: "night",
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
          {
            currency: "QAR",
            label: "QAR",
            region: "Qatar",
            taxNote: "Prices in Qatari riyals.",
          },
          {
            currency: "KWD",
            label: "KWD",
            region: "Kuwait",
            taxNote: "Prices in Kuwaiti dinars.",
          },
          {
            currency: "BHD",
            label: "BHD",
            region: "Bahrain",
            taxNote: "Prices in Bahraini dinars.",
          },
          {
            currency: "OMR",
            label: "OMR",
            region: "Oman",
            taxNote: "Prices in Omani rials.",
          },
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
            name: ACADEMY_PLANS.starter.name,
            forWho: "Small academies getting off spreadsheets.",
            monthly: monthly("starter", 68_00),
            yearly: yearly("starter", 56_00),
            ...limits("starter"),
            overage: p(3_00, { QAR: 3_00, KWD: 250, BHD: 310, OMR: 310 }, 1_00),
            paymentFeeBps: ACADEMY_PLANS.starter.payFeeBps,
            storageGb: storageGb("starter"),
            features: [
              "Schedule & attendance",
              "Family, coach & athlete apps",
              "Guardian safety & safe pickup",
              "Online payments & invoices",
              "Player cards and notifications",
              "Memberships & payment plans",
              "Coach Studio (tactics)",
              "Your crest & colours in the apps",
              "AI assistants (beta)",
              "Email support",
            ],
            cta: { label: "Start free trial", href: `${START_TRIAL_HREF}?plan=starter` },
          },
          {
            id: "pro",
            name: ACADEMY_PLANS.pro.name,
            forWho: "Growing academies with more squads and programmes.",
            monthly: monthly("pro", 122_00),
            yearly: yearly("pro", 101_00),
            ...limits("pro"),
            overage: p(2_00, { QAR: 2_00, KWD: 170, BHD: 200, OMR: 210 }, 50),
            paymentFeeBps: ACADEMY_PLANS.pro.payFeeBps,
            storageGb: storageGb("pro"),
            features: [
              "Everything in Starter",
              "Trials, leads & waitlist",
              "Private sessions",
              "Full reports",
              "Footbar & wearables add-on",
              "Email & chat support",
            ],
            cta: { label: "Start free trial", href: `${START_TRIAL_HREF}?plan=pro` },
            // MOST_POPULAR_PLAN in @academorix/domain; the free trial runs on this plan too.
            featured: MOST_POPULAR_PLAN === "pro",
            badge: "Most popular",
          },
          {
            id: "business",
            name: ACADEMY_PLANS.business.name,
            forWho: "Multi-branch academies.",
            monthly: monthly("business", 218_00),
            yearly: yearly("business", 181_00),
            ...limits("business"),
            overage: p(1_50, { QAR: 1_50, KWD: 130, BHD: 150, OMR: 160 }, 40),
            paymentFeeBps: ACADEMY_PLANS.business.payFeeBps,
            storageGb: storageGb("business"),
            features: [
              "Everything in Pro",
              "Multi-branch & regions",
              "Finance, expenses & payroll",
              "Safeguarding case management & full access log",
              "API & integrations",
              "Custom domain for sign-up",
              "Reports with export",
              "Priority support",
            ],
            cta: { label: "Start free trial", href: `${START_TRIAL_HREF}?plan=business` },
          },
          {
            id: "enterprise",
            name: ACADEMY_PLANS.enterprise.name,
            forWho: "Groups, federations and schools.",
            monthly: null,
            yearly: null,
            fromPrice: monthly("enterprise", 681_00),
            ...limits("enterprise"),
            overage: null,
            paymentFeeBps: null,
            storageGb: storageGb("enterprise"),
            features: [
              "Everything in Business",
              "SSO & choice of data location",
              "SLA & dedicated manager",
              "Footbar & wearables included",
              "Custom reports",
              "Dedicated support",
            ],
            cta: { label: "Contact sales", href: "/demo?plan=enterprise" },
          },
        ],
        assurances: [
          `${TRIAL_DAYS}-day free trial, no card needed`,
          "No setup fee",
          "Monthly plans cancel any time",
          "Free for families to use",
        ],
        note: `${VAT_NOTE} Card processing fees charged by the payment provider apply on top of the Academorix payment fee.`,
        trialBand: {
          title: "Not sure yet?",
          body: `Try every ${TRIAL_PLAN_NAME} feature free for ${TRIAL_DAYS} days. No card needed.`,
          cta: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
        },
      },
      {
        _type: "pricingEstimator",
        _key: "estimator",
        anchor: "estimate",
        eyebrow: "Estimator",
        title: "Estimate your monthly price",
        titleMark: "monthly price",
        lede: "Move the sliders to your size. We pick the lowest-cost plan that fits, counting extra athletes where that costs less than moving up a plan.",
        athletes: { label: "Athletes", min: 5, max: 1000, step: 5, initial: 180 },
        branches: { label: "Branches", min: 1, max: 12, step: 1, initial: 1 },
        note: "Estimate only, before the online payment fee and card processing fees. VAT is not currently charged. Your quote is confirmed on the demo call.",
        overLimit: {
          title: "You're Enterprise-sized",
          body: "More than five branches is an Enterprise plan. We price it with you, based on your branches, programmes and rollout.",
          cta: { label: "Talk to sales", href: "/contact" },
        },
        cta: { label: "Get an exact quote", href: "/demo" },
      },
      {
        _type: "pricingComparison",
        _key: "compare",
        anchor: "compare",
        tone: "muted",
        eyebrow: "Compare plans",
        title: "Everything in each plan",
        titleMark: "each plan",
        lede: "Limits are per academy account. Extra athletes are billed monthly at each plan's rate.",
        planIds: ["starter", "pro", "business", "enterprise"],
        limitsTitle: "Plan limits",
        limitsPictogram: "venue",
        groups: [
          {
            module: "Every plan",
            pictogram: "guardian",
            rows: [
              row("Schedule & attendance", true, true, true, true),
              row("Family, coach & athlete apps", true, true, true, true),
              row("Guardian safety & safe pickup", true, true, true, true),
              row("Guardian view of who opened their child's record", true, true, true, true),
              row("Online payments & invoices", true, true, true, true),
              row("Player cards", true, true, true, true),
              row("Notifications", true, true, true, true),
              row("Memberships & payment plans", true, true, true, true),
              row("Coach Studio (tactics)", true, true, true, true),
              row("Academy crest & colours in the apps", true, true, true, true),
            ],
          },
          {
            module: "Grow",
            pictogram: "athlete",
            rows: [
              row("Trials, leads & waitlist", false, true, true, true),
              row("Private sessions", false, true, true, true),
              row(
                "Sidekick AI credits a month (beta)",
                ...(["starter", "pro", "business", "enterprise"] as const).map(aiCredits),
              ),
              row(
                "Video Analytics: match videos a month (beta)",
                ...(["starter", "pro", "business", "enterprise"] as const).map(videoAnalyses),
              ),
              row("Reports", "Basic", "Full", "Full + export", "Custom"),
              row("Footbar & wearables", false, "Add-on", "Add-on", true),
            ],
          },
          {
            module: "Run",
            pictogram: "report",
            rows: [
              row("Multi-branch & regions", false, false, true, true),
              row("Finance, expenses & payroll", false, false, true, true),
              row("Safeguarding case management & full access log", false, false, true, true),
              row("API & integrations", false, false, true, true),
              row("Custom domain for sign-up", false, false, true, true),
            ],
          },
          {
            module: "Enterprise",
            pictogram: "class",
            rows: [
              row("SSO & choice of data location", false, false, false, true),
              row("SLA & dedicated manager", false, false, false, true),
              row("Onboarding", "Help center", "Guided", "Guided", "Dedicated"),
              row("Support", "Email", "Email & chat", "Priority", "Dedicated"),
            ],
          },
        ],
      },
      {
        _type: "pricingEnterprise",
        _key: "enterprise",
        anchor: "enterprise",
        eyebrow: "Schools & enterprise",
        title: "Running schools, federations or several brands?",
        titleMark: "several brands",
        body: "Enterprise has no limits on athletes, branches or staff, and we price it with you: single sign-on, your choice of data location, an SLA and a dedicated manager.",
        points: [
          "School partnerships and after-school programmes",
          "Federations and multi-brand groups",
          "Data migration and staff training",
          "Invoiced billing on an annual contract",
        ],
        cta: { label: "Talk to sales", href: "/contact" },
        pictogram: "class",
      },
      {
        _type: "faq",
        _key: "faq",
        anchor: "faq",
        eyebrow: "Questions",
        title: "Pricing questions",
        structuredData: true,
        items: [
          {
            q: "Is there a free trial?",
            a: `Yes. Every new academy gets ${TRIAL_DAYS} days free with every ${TRIAL_PLAN_NAME} feature: up to ${TRIAL_ATHLETES}, ${TRIAL_BRANCHES} and ${TRIAL_STAFF}, and no card needed to start. We remind you by email and in the app on day 10 and day 14, and you can choose a plan at any time during the trial.`,
          },
          {
            q: "What happens when the trial ends?",
            a: `If you haven't chosen a plan after ${TRIAL_DAYS} days, your academy becomes read-only. All your data is kept and everything stays readable, from schedules and athletes to invoices and reports. Changes are paused with a “Choose a plan to keep working” message until you choose a plan, and then you carry on where you left off. Nothing is deleted.`,
          },
          {
            q: "What happens when I pass my athlete limit?",
            a: `On Starter, Pro and Business nothing stops: each athlete above your plan's allowance is billed monthly at your plan's extra-athlete rate, and you can move up a plan whenever that costs less. The free trial stops at ${TRIAL_ATHLETES}, so you choose a plan to add more. Enterprise has no athlete limit.`,
          },
          {
            q: "What is the payment fee?",
            a: "A percentage of each online payment families make to your academy through Academorix: 1.5% on Starter, 1% on Pro, 0.75% on Business, and agreed with you on Enterprise. Card processing fees charged by the payment provider apply on top of the Academorix payment fee, and are shown before you switch payments on.",
          },
          {
            q: "Can I switch plans?",
            a: "Yes. Upgrades apply straight away and are prorated; downgrades apply at the end of your billing period. Your data, history and settings come with you.",
          },
          {
            q: "Is safeguarding included on every plan?",
            a: "Yes. Guardian safety and safe pickup are part of every plan and the free trial, and on every plan guardians can see who opened their child's record. Business and Enterprise add safeguarding case management for your staff and the full access log.",
          },
          {
            q: "How does yearly billing work?",
            a: "Pay yearly and get about two months free: each plan shows its lower per-month price, billed once a year. Monthly plans can be cancelled at the end of any billing month.",
          },
          {
            q: "Do families pay to use the app?",
            a: "No. The coach, family and athlete app is included in every plan. Families only pay the fees your academy sets.",
          },
          {
            q: "What counts as an athlete?",
            a: "An athlete with an active membership in the month. Archived athletes and their history don't count towards your limit.",
          },
          {
            q: "Which currency will we be billed in, and is VAT included?",
            a: `Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in USD. ${VAT_NOTE}`,
          },
          {
            q: "Is there a setup fee?",
            a: "No. Every plan includes self-serve onboarding and the help center. Pro and above add guided onboarding, and Enterprise gets dedicated onboarding.",
          },
        ],
      },
      {
        _type: "cta",
        _key: "cta",
        title: "Get a price for your academy",
        body: `Start your ${TRIAL_DAYS}-day free trial, or book a demo: we'll size the plan to your athletes and branches, and show you the app with your own sports.`,
        primary: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
        secondary: { label: "Book a demo", href: "/demo" },
      },
    ],
  },
];
