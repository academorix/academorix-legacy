/**
 * Documents of the "platform" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/product` (slug "product"): the platform overview of the LandProductOverview boards (canvas v43,
 * final): its own hero with a tile per capability, each drawing one small moment of sample data
 * from the invented academy, then the groups of capability cards, what follows launch and what is
 * built in everywhere. Every card links to its home page as CONTENT-MAP.md gives it. Counts and
 * currencies are read from code: the sport registry, the plans and the price book.
 *
 * `/features` redirects to `/product` (next.config.mjs, CONTENT-MAP.md); its document is no longer
 * written here.
 */
import {
  ACADEMY_PLANS,
  DEFAULT_PRICE_BOOK,
  PRICE_BOOK_VERSIONS,
  TRIAL_DAYS,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type {
  AnyDoc,
  PageDoc,
  PlatformAmount,
  PlatformCard,
  PlatformGroupSection,
  PlatformTile,
} from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";

/* ------------------------------------------------------------------------------- /product */

const NUMBER_WORDS = [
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
] as const;
/** A count spelled out at the start of a sentence ("Ten", "Four"). */
const Spell = (n: number) => {
  const w = NUMBER_WORDS[n] ?? String(n);
  return w.charAt(0).toUpperCase() + w.slice(1);
};
/** "a, b and c". */
const andList = (items: readonly string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? "");

/** Plans on sale (`ACADEMY_PLANS`). */
const PLAN_COUNT = Object.keys(ACADEMY_PLANS).length;
/** Currencies the newest price book quotes plans in (the default book). */
const PLAN_CURRENCIES = Object.keys(PRICE_BOOK_VERSIONS.at(-1)?.books[DEFAULT_PRICE_BOOK] ?? {});
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/** A sample amount in dirhams, from integer fils. */
const aed = (minor: number): PlatformAmount => ({ minor, currency: "AED" });

/** The hero's tiles, one per capability, in the board's order (sample data, invented academy). */
const TILES: PlatformTile[] = [
  {
    title: "Schedule and attendance",
    href: "/product/schedule",
    icon: "calendar",
    moment: {
      kind: "rows",
      rows: [
        { time: "16:30", label: "U12 Girls", end: { text: "Register taken", tone: "ok" } },
        { time: "17:30", label: "Squad swim", end: { text: "Lane 3", tone: "plain" } },
      ],
    },
    summary: { text: "Register taken", tone: "ok" },
  },
  {
    title: "Front desk",
    href: "/product/front-desk",
    icon: "display",
    moment: { kind: "figure", value: "41", unit: "of 48 arrived", percent: 85 },
    summary: { text: "41 of 48 arrived", tone: "plain" },
  },
  {
    title: "Enrolment and people",
    href: "/product/enrolment",
    icon: "personPlus",
    moment: {
      kind: "flow",
      steps: [
        { value: "12", label: "Leads" },
        { value: "7", label: "Trials" },
        { value: "5", label: "Registered", on: true },
      ],
    },
    summary: { text: "Registered", tone: "new" },
  },
  {
    title: "Academorix Pay",
    href: "/product/payments",
    icon: "card",
    moment: {
      kind: "figure",
      amount: aed(123_400),
      chip: { text: "Paid", tone: "ok", check: true },
      note: "Rahman family",
    },
    summary: { text: "Paid", tone: "ok" },
  },
  {
    title: "Finance",
    href: "/product/finance",
    icon: "book",
    moment: { kind: "spark", heights: [30, 42, 38, 60, 74, 92], note: "Collected this month" },
    summary: { text: "Ledger in step", tone: "plain" },
  },
  {
    title: "Payroll and WPS",
    href: "/product/finance",
    icon: "payroll",
    chip: { kind: "plan", label: "Business+" },
    moment: {
      kind: "rows",
      rows: [
        { label: "WPS file", end: { text: "Ready", tone: "ok" } },
        { label: "AE07 •••• 3456", end: { text: "masked", tone: "muted" } },
      ],
    },
    summary: { text: "WPS file ready", tone: "ok" },
  },
  {
    title: "Shop",
    icon: "bag",
    chip: { kind: "coming", label: "Coming" },
    moment: {
      kind: "shop",
      items: [
        { name: "Team kit", price: aed(12_000) },
        { name: "Ball", price: aed(8_500) },
        { name: "Bottle", price: aed(3_500) },
      ],
    },
    summary: { text: "Catalogue and stock", tone: "plain" },
  },
  {
    title: "Guardian safety",
    href: "/safety",
    icon: "shieldCheck",
    moment: { kind: "code", digits: "4827", note: "Pickup code, used once" },
    summary: { text: "Pickup code", tone: "ok" },
  },
  {
    title: "Medical",
    href: "/safety",
    icon: "heart",
    moment: {
      kind: "rows",
      rows: [
        { label: "Cleared to train", end: { text: "In date", tone: "ok", check: true } },
        { label: "Restriction", end: { text: "No contact", tone: "muted" } },
      ],
    },
    summary: { text: "Cleared to train", tone: "ok" },
  },
  {
    title: "Staff and workforce",
    href: "/product/staff",
    icon: "personCheck",
    moment: {
      kind: "person",
      name: "Omar Haddad",
      note: "First aid valid",
      photo: "img-038",
      photoLabel: "Omar Haddad, official photo",
    },
    summary: { text: "Verified staff", tone: "ok" },
  },
  {
    title: "Coaching and player cards",
    href: "/product/coaching",
    icon: "target",
    moment: { kind: "level", title: "Level 3", percent: 70, note: "Passing 4 of 5 skills" },
    summary: { text: "Level 3", tone: "plain" },
  },
  {
    title: "Coach Studio",
    href: "/product/coach-studio",
    icon: "board",
    moment: { kind: "board" },
    summary: { text: "Session board", tone: "plain" },
  },
  {
    title: "Messages and community",
    href: "/product/messaging",
    icon: "comment",
    moment: {
      kind: "bubble",
      text: "Training moves to Pitch 3",
      chip: { text: "Guardian copied", tone: "ok", check: true },
    },
    summary: { text: "Guardian copied", tone: "ok" },
  },
  {
    title: "The Academorix app",
    href: "/product/app",
    icon: "phone",
    moment: {
      kind: "chips",
      chips: ["English", "العربية", "Русский"],
      note: "Families, athletes, coaches, staff",
    },
    summary: { text: "3 languages", tone: "plain" },
  },
  {
    title: "Academy websites",
    href: "/product/websites",
    icon: "globe",
    moment: { kind: "site", button: "Book a trial" },
    summary: { text: "Trial form live", tone: "plain" },
  },
  {
    title: "Marketing",
    href: "/product/marketing",
    icon: "megaphone",
    moment: {
      kind: "figure",
      value: "212",
      unit: "will receive it",
      chip: { text: "Consent recorded", tone: "ok", check: true },
    },
    summary: { text: "Consent recorded", tone: "ok" },
  },
  {
    title: "Reports and dashboards",
    href: "/product/reports",
    icon: "dashboard",
    moment: {
      kind: "kpis",
      kpis: [
        { label: "Attendance", value: "92%" },
        { label: "Overdue", amount: aed(337_500) },
      ],
    },
    summary: { text: "Dashboard per role", tone: "plain" },
  },
  {
    title: "Academorix AI",
    href: "/ai",
    icon: "ai",
    moment: {
      kind: "ai",
      text: "Three invoices are 14 days late.",
      chip: { text: "Draft reminders", tone: "new" },
    },
    summary: { text: "Draft ready", tone: "new" },
  },
  {
    title: "Branches",
    href: "/product/branches",
    icon: "tree",
    chip: { kind: "plan", label: "Business+" },
    moment: { kind: "tree", root: "Academy", leaves: ["Dubai", "Sharjah", "Abu Dhabi"] },
    summary: { text: "3 branches", tone: "plain" },
  },
  {
    title: "Apps and integrations",
    href: "/product/apps",
    icon: "apps",
    moment: {
      kind: "toggles",
      toggles: [
        { label: "Stripe", on: true },
        { label: "WhatsApp", on: true },
        { label: "Accounting", on: false },
      ],
    },
    summary: { text: "Switch on what you use", tone: "plain" },
  },
];

type Group = Omit<PlatformGroupSection, "_type" | "_key" | "moreLabel"> & { anchor: string };

/** The six groups of capabilities, in the board's order; each card links to its home page. */
const GROUPS: Group[] = [
  {
    anchor: "run-the-academy",
    eyebrow: "01 · Run the academy",
    title: "The timetable is a spreadsheet and the register is paper.",
    lede: "Schedule, front desk, enrolment and reporting in one place, so the week runs from one calendar and every number comes from the same records.",
    cards: [
      {
        title: "Schedule and attendance",
        body: "One calendar with clash checks, registers that work offline, make-ups and match call-ups.",
        href: "/product/schedule",
        icon: "calendar",
      },
      {
        title: "Front desk",
        body: "Check-in, visitors, walk-ins and a cashier till for the busiest ten minutes of the day.",
        href: "/product/front-desk",
        icon: "display",
      },
      {
        title: "Enrolment and people",
        body: "Leads, trials, registration review, waitlists, offers and e-signatures.",
        href: "/product/enrolment",
        icon: "personPlus",
      },
      {
        title: "Reports and dashboards",
        body: "A dashboard for each role, scheduled reports and a kiosk for the reception wall.",
        href: "/product/reports",
        icon: "dashboard",
      },
      {
        title: "Set up and switch",
        body: "Import from spreadsheets, practise in set-up mode and open with a readiness check.",
        href: "/product/setup",
        icon: "upload",
      },
      {
        title: "Modules off and on",
        body: "Switch off what you do not use, so every screen shows only your academy.",
        href: "/product/setup",
        icon: "power",
      },
    ],
  },
  {
    anchor: "money",
    eyebrow: "02 · Money",
    title: "Chasing fees on WhatsApp at month end.",
    lede: "Families pay in the app or from a link, the ledger follows, and payroll leaves in the file your bank expects.",
    cards: [
      {
        title: "Academorix Pay",
        body: "Memberships, packs and pay as you go, one invoice per family, paid out to your account.",
        href: "/product/payments",
        icon: "card",
      },
      {
        title: "Finance",
        body: "Ledger, reconciliation, expenses with receipts, and reports in two currencies.",
        href: "/product/finance",
        icon: "book",
      },
      {
        title: "Payroll and WPS",
        body: "Pay runs, payslips with a branch split and a WPS file, with bank details masked.",
        href: "/product/finance",
        icon: "payroll",
        chip: { kind: "plan", label: "Business+" },
      },
      {
        title: "Accounting apps",
        body: "Sync the ledger with the accounting tool you already use.",
        href: "/integrations",
        icon: "plug",
        chip: { kind: "coming", label: "Coming" },
      },
      {
        title: "Pricing by capacity",
        body: `${Spell(PLAN_COUNT)} plans by capacity, no VAT charged, and a card fee that falls as you grow.`,
        href: "/pricing",
        icon: "tag",
      },
      {
        title: "Add-ons and estimator",
        body: "Own domain, white label and more, priced once and added when you need them.",
        href: "/pricing/add-ons",
        icon: "receipt",
      },
    ],
    wide: {
      title: "Shop: kit and equipment",
      body: "Sell team kit and equipment from your academy site and the app. A catalogue with collections, prices and stock, orders that families pay for with the rest of their account, and a pick-up list for the front desk.",
      icon: "bag",
      chip: { kind: "coming", label: "Coming" },
      items: [
        { name: "Team kit", price: aed(12_000), note: "24 in stock" },
        { name: "Training ball", price: aed(8_500), note: "9 in stock" },
        { name: "Water bottle", price: aed(3_500), note: "40 in stock" },
      ],
    },
  },
  {
    anchor: "people-and-safety",
    eyebrow: "03 · People and safety",
    title: "Who is allowed to collect this child, and who saw her medical note?",
    lede: "Every adult near a child is known, checked and logged, and the family can read who opened their child's records.",
    cards: [
      {
        title: "Guardian safety",
        body: "Pickup people with photos, one-time codes, a gate log and a release record.",
        href: "/safety",
        icon: "shieldCheck",
      },
      {
        title: "Medical and clearances",
        body: "Medical card, injuries, clearances and return to play, with clinical notes for medical staff only.",
        href: "/safety",
        icon: "heart",
      },
      {
        title: "Safeguarding cases",
        body: "A confidential case file for the lead on the rota, closed to owners and admins.",
        href: "/safety",
        icon: "lock",
      },
      {
        title: "Consents and access log",
        body: "A consent centre, and a log of every staff read of a child's sensitive records.",
        href: "/safety",
        icon: "eye",
      },
      {
        title: "Incidents and emergency roll-call",
        body: "Reports with guardian sign-off, and an alert that asks every coach to confirm who is safe.",
        href: "/safety",
        icon: "warning",
      },
      {
        title: "Staff and workforce",
        body: "Records, roles, credentials with expiry dates and one approved official photo each.",
        href: "/product/staff",
        icon: "personCheck",
      },
      {
        title: "Staff verification",
        body: "Verified coach and verified academy marks, with identity and background checks.",
        href: "/product/staff",
        icon: "sealCheck",
        chip: { kind: "coming", label: "Coming" },
      },
      {
        title: "Messages",
        body: "Direct, group and team threads, with a guardian copied on every thread with a child.",
        href: "/product/messaging",
        icon: "comment",
      },
      {
        title: "Child safety commitments",
        body: "What we promise about children's data, written down and signed in the agreement.",
        href: "/trust",
        icon: "shield",
      },
    ],
  },
  {
    anchor: "coaching",
    eyebrow: "04 · Coaching",
    title: "Parents ask how their child is doing and the answer is a feeling.",
    lede: "Assessments, cards and match days give coaches a record they can show, and give families something to read.",
    cards: [
      {
        title: "Coaching and player cards",
        body: "Assessments, goals, coach notes and a player card laid out for each sport.",
        href: "/product/coaching",
        icon: "target",
      },
      {
        title: "Coach Studio",
        body: "Tactics boards, a drill library, session plans and live co-editing with comments.",
        href: "/product/coach-studio",
        icon: "board",
      },
      {
        title: "Competitions and match day",
        body: "Fixtures, results, standings, a live panel and a family live view.",
        href: "/product/coaching",
        icon: "cup",
      },
      {
        title: "Awards and gradings",
        body: "Awards, certificates, belts and stripes. Medals and a trophy shelf follow.",
        href: "/product/coaching",
        icon: "sealCheck",
        chip: { kind: "coming", label: "Medals coming" },
      },
      {
        title: "Video analysis",
        body: "Match video review and highlight reels.",
        href: "/product/coaching",
        icon: "video",
        chip: { kind: "coming", label: "Coming" },
      },
      {
        title: "Footbar wearables",
        body: "Measured sessions for football, shared only with guardian consent.",
        href: "/integrations",
        icon: "watch",
        chip: { kind: "addon", label: "Add-on" },
      },
    ],
  },
  {
    anchor: "families-and-growth",
    eyebrow: "05 · Families and growth",
    title: "Families juggle five apps, and our website sends enquiries nowhere.",
    lede: "One app for the family, a website that feeds enrolment, and marketing that only reaches people who said yes.",
    cards: [
      {
        title: "The Academorix app",
        body: "One app for families, athletes, coaches and staff, in Arabic, English and Russian.",
        href: "/product/app",
        icon: "phone",
      },
      {
        title: "Academy websites and widgets",
        body: "A free academy site, with trial and registration forms that feed enrolment.",
        href: "/product/websites",
        icon: "globe",
        chip: { kind: "coming", label: "Builder coming" },
      },
      {
        title: "Marketing",
        body: "Campaigns, audiences and automations, sent only on a recorded yes.",
        href: "/product/marketing",
        icon: "megaphone",
      },
      {
        title: "Branding and white label",
        body: "Your crest and colours free on every plan. White label and own domain as add-ons.",
        href: "/white-label",
        icon: "palette",
      },
      {
        title: "Referrals and reviews",
        body: "Refer a friend from the family app, and a reviews inbox with reply drafts.",
        href: "/product/marketing",
        icon: "persons",
        chip: { kind: "coming", label: "Coming" },
      },
      {
        title: "Live streaming",
        body: "A coach goes live and the family watches, behind a signed privacy assessment.",
        href: "/product/messaging",
        icon: "video",
        chip: { kind: "coming", label: "Coming" },
      },
    ],
  },
  {
    anchor: "scale-and-platform",
    eyebrow: "06 · Scale and platform",
    title: "Five academies, five logins, five sets of numbers.",
    lede: "One structure above every site, one assistant across the product, and open connections for the tools you already run.",
    cards: [
      {
        title: "Branches",
        body: "A scope tree, a branch switcher, branch-scoped roles and roll-ups.",
        href: "/product/branches",
        icon: "pin",
        chip: { kind: "plan", label: "Business+" },
      },
      {
        title: "Enterprise and organizations",
        body: "An organization above academies, with members, roll-ups and shared rules.",
        href: "/enterprise",
        icon: "tree",
        chip: { kind: "coming", label: "Coming" },
      },
      {
        title: "Academorix AI",
        body: "The Assistant in nine places, with sources, and drafts you confirm.",
        href: "/ai",
        icon: "ai",
      },
      {
        title: "Apps and add-ons",
        body: "A store front for add-ons, with meters and spending caps.",
        href: "/product/apps",
        icon: "apps",
        chip: { kind: "coming", label: "Coming" },
      },
      {
        title: "Integrations",
        body: "Stripe, email, SMS, WhatsApp, calendars, UAE PASS and more, each with its own page.",
        href: "/integrations",
        icon: "plug",
      },
      {
        title: "Developer API and webhooks",
        body: "API keys, a requests meter and outbound webhooks.",
        href: "/product/apps",
        icon: "code",
        chip: { kind: "plan", label: "Business+" },
      },
      {
        title: "Security",
        body: "Isolation, sign-in, audit log and backups, explained for IT and procurement.",
        href: "/security",
        icon: "lock",
      },
      {
        title: "Data residency",
        body: "Where each kind of data lives, today and in the regions to come.",
        href: "/trust/data-residency",
        icon: "database",
      },
      {
        title: "Academorix Oversight",
        body: "A national picture of licences, standards and counts, for authorities.",
        href: "/oversight",
        icon: "landmark",
        chip: { kind: "beta", label: "Beta" },
      },
    ],
  },
];

const PRODUCT: PageDoc = {
  _type: "page",
  _id: "page.product",
  slug: "product",
  path: "/product",
  title: "Platform overview",
  seo: {
    title: "Platform overview: one system for the whole academy",
    description:
      "Schedule, front desk, enrolment, payments, finance, safety, coaching, the app, websites, marketing, branches, AI and integrations: every capability of Academorix, with its own page.",
  },
  sections: [
    {
      _type: "platformHero",
      _key: "hero",
      anchor: "product",
      eyebrow: "Platform overview",
      eyebrowNote: "Everything one academy needs",
      title: "Five tools and a spreadsheet, replaced",
      titleMark: "replaced",
      body: "Most academies run on a booking tool, a payments tool, a WhatsApp group and a spreadsheet. Academorix replaces them with one record of every child, coach and payment, in the words of your sport.",
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        { label: TRIAL_LABEL, href: START_TRIAL_HREF, variant: "secondary" },
      ],
      tilesLabel: "Every capability, open any one",
      tiles: TILES.map((t, i) => ({ _key: `tile-${i + 1}`, ...t })),
    },
    {
      _type: "platformSays",
      _key: "what-changes",
      anchor: "what-changes",
      title: "What changes",
      note: "Sample data from an invented academy, Elite Sports Academy.",
      items: [
        {
          title: "One record",
          body: "A child, a coach and a payment are written once and read everywhere.",
        },
        {
          title: "Your sport's words",
          body: `${Spell(REGISTRY_SPORT_COUNT)} sports are built in, and every label, card and board follows them.`,
        },
        {
          title: "Safety first",
          body: "Pickup, medical and safeguarding are never switched off by billing.",
        },
      ],
    },
    ...GROUPS.map((g): PlatformGroupSection => ({
      _type: "platformGroup",
      _key: g.anchor,
      moreLabel: "Open",
      ...g,
      cards: g.cards.map((c, i): PlatformCard => ({ _key: `${g.anchor}-${i + 1}`, ...c })),
    })),
    {
      _type: "platformChecklist",
      _key: "coming-next",
      anchor: "coming-next",
      eyebrow: "Coming next",
      title: "What follows launch, and where it lands",
      lede: "Each of these is designed and carries a Coming chip on its own page until it ships. None of them is counted in what a plan includes.",
      mark: "coming",
      groups: [
        {
          title: "Run the day",
          items: [
            "Term builder, every date previewed",
            "Staff calendar sync with Google and Microsoft",
            "Gates, bands and the tap log",
            "Desktop app with printing",
            "Tap to Pay on iPhone",
            "Reception display and wall dashboard",
            "Duty rota, tasks and inventory",
          ],
        },
        {
          title: "Grow",
          items: [
            "Website builder and widgets for your own site",
            "Own WhatsApp number",
            "Community, stories and live streaming",
            "Reviews inbox and referrals",
            "Shop: catalogue, collections, stock and orders",
            "Ads app and social posting",
            "Search visibility",
            "Showcase studio",
          ],
        },
        {
          title: "Platform",
          items: [
            "Organization level above academies",
            "Saudi Arabia data region",
            "EU data region",
            "Apps marketplace with meters and caps",
            "Branded store app on your own accounts",
            "ZATCA e-invoices for Saudi Arabia",
            "Android production listing",
          ],
        },
      ],
    },
    {
      _type: "platformChecklist",
      _key: "built-in",
      anchor: "built-in",
      eyebrow: "Built in everywhere",
      title: "Made for sport, the region and children",
      mark: "check",
      groups: [
        {
          title: "Made for every sport",
          items: [
            "Football, swimming, tennis and basketball",
            "Karate, volleyball, handball and padel",
            "Athletics, gymnastics and any other sport",
            "Terms, card fields and capabilities follow the sport",
            "One player card layout per sport",
            "Boards for every playing surface",
          ],
        },
        {
          title: "Made for the region",
          items: [
            "Arabic right to left, English and Russian",
            `Prices in ${andList(PLAN_CURRENCIES)}`,
            "UAE PASS sign-in",
            "WPS file for UAE payroll",
            "Data stored in the UAE",
            "Saudi and EU regions to come",
          ],
        },
        {
          title: "Made for children",
          items: [
            "Guardians copied on threads with a child",
            "Children never ranked",
            "Families see only their own children",
            "Safety is never blocked by billing",
            "Every sensitive read is logged",
            "Not used to train models",
          ],
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "See your academy in it",
      body: "Book a demo and we will set up a practice academy with your teams, your times and your sport's words.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
    },
  ],
};

export const DOCS: AnyDoc[] = [PRODUCT];
