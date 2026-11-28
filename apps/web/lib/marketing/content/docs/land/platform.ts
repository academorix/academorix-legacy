/**
 * Documents of the "platform" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/product` (slug "product"): the platform overview, redesigned on 25 Nov (ACA-2306, design
 * `platform.html` of the ui-landing-pages designs): twelve bands, each its own shape, told as one
 * academy's day and week. The constellation hero (the six areas as the page's jump nav), the console
 * at 17:00 with two lifts, a strip of counted numbers, then one band per area: 01 a day at the
 * academy (the page's one showcase), 02 money as a bento, 03 people and safety as the one inverse
 * band, 04 a card and a board in the visitor's sport, 05 the family app beside the academy site, 06
 * scale and platform as a stack of layers; then what is built in everywhere (the proof strip), the
 * index of every capability and the closing band.
 *
 * Every capability links to its home page as CONTENT-MAP.md gives it, and every capability is in the
 * index. Counts are read from code (the sport registry, the plans, the trial). Nothing that has not
 * shipped is shown as launched: the accounting apps and WhatsApp stay off the page until they ship
 * (ACA-2284), and the regions to come are not named.
 *
 * `/features` redirects to `/product` (next.config.mjs, CONTENT-MAP.md); its document is no longer
 * written here.
 */
import { ACADEMY_PLANS, TRIAL_DAYS } from "../../../plan-facts";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type {
  AnyDoc,
  PageDoc,
  PlatformAmount,
  PlatformCard,
  PlatformChip,
  PlatformIcon,
  PlatformIndexSection,
  ProductShot,
} from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";

/* ------------------------------------------------------------------------------- /product */

/** Plans on sale (`ACADEMY_PLANS`). */
const PLAN_COUNT = Object.keys(ACADEMY_PLANS).length;
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;
/** The languages of the app (the app card's own words). */
const APP_LANGUAGES = ["Arabic", "English", "Russian"] as const;
/** The places the Assistant works (the Academorix AI card's "in nine places"). */
const ASSISTANT_PLACES = 9;

/** A sample amount in dirhams, from integer fils. */
const aed = (minor: number): PlatformAmount => ({ minor, currency: "AED" });

const BUSINESS_PLUS: PlatformChip = { kind: "plan", label: "Business+" };

/** The console's host, as the boards draw it. */
const CONSOLE = "console.academorix.com";

/** A captured shot (`public/shots/<area>/<name>.webp`): frame and size as the capture tool printed them. */
const shot = (
  src: string,
  frame: ProductShot["frame"],
  width: number,
  height: number,
  alt: string,
  extra: Partial<ProductShot> = {},
): ProductShot => ({ frame, src: `/shots/${src}.webp`, width, height, alt, ...extra });

/** One capability of an area: its page, its glyph, its line. */
type Capability = Omit<PlatformCard, "_key">;

/**
 * Every capability, by area, in the order of the index. Each band shows three to five of its area's
 * capabilities; the index lists them all.
 */
const AREAS: {
  key: string;
  anchor: string;
  number: string;
  label: string;
  icon: PlatformIcon;
  caps: Capability[];
}[] = [
  {
    key: "run",
    anchor: "run-the-academy",
    number: "01",
    label: "Run the academy",
    icon: "calendar",
    caps: [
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
    key: "money",
    anchor: "money",
    number: "02",
    label: "Money",
    icon: "card",
    caps: [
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
        chip: BUSINESS_PLUS,
      },
      {
        title: "Shop",
        body: "Sell team kit and equipment from your academy site and the app. Orders are paid with the rest of the family's account, and the front desk gets a pick-up list.",
        href: "/product/shop",
        icon: "bag",
      },
      {
        title: "Pricing by capacity",
        body: "plans by capacity, no VAT charged, and a card fee that falls as you grow.",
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
  },
  {
    key: "safe",
    anchor: "people-and-safety",
    number: "03",
    label: "People and safety",
    icon: "shieldCheck",
    caps: [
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
      },
      {
        title: "Messages",
        body: "A guardian copied on every thread with a child.",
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
    key: "coach",
    anchor: "coaching",
    number: "04",
    label: "Coaching",
    icon: "target",
    caps: [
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
        body: "Awards, certificates, belts and stripes, medals and a trophy shelf.",
        href: "/product/coaching",
        icon: "sealCheck",
      },
      {
        title: "Video analysis",
        body: "Match video review and highlight reels.",
        href: "/product/coaching",
        icon: "video",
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
    key: "fam",
    anchor: "families-and-growth",
    number: "05",
    label: "Families and growth",
    icon: "phone",
    caps: [
      {
        title: "The Academorix app",
        body: "Families, athletes, coaches and staff, in Arabic, English and Russian.",
        href: "/product/app",
        icon: "phone",
      },
      {
        title: "Academy websites and widgets",
        body: "A free academy site, with trial and registration forms that feed enrolment.",
        href: "/product/websites",
        icon: "globe",
      },
      {
        title: "Marketing",
        body: "Campaigns and automations, sent only on a recorded yes.",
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
      },
      {
        title: "Live streaming",
        body: "A coach goes live and the family watches, behind a signed privacy assessment.",
        href: "/product/messaging",
        icon: "video",
      },
    ],
  },
  {
    key: "scale",
    anchor: "scale-and-platform",
    number: "06",
    label: "Scale and platform",
    icon: "tree",
    caps: [
      {
        title: "Branches",
        body: "A scope tree, a branch switcher, branch-scoped roles and roll-ups.",
        href: "/product/branches",
        icon: "pin",
        chip: BUSINESS_PLUS,
      },
      {
        title: "Enterprise and organizations",
        body: "An organization above academies, with members, roll-ups and shared rules.",
        href: "/enterprise",
        icon: "tree",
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
      },
      {
        title: "Integrations",
        body: "Payments, email, SMS, calendars, UAE PASS and more, each with its own page.",
        href: "/integrations",
        icon: "plug",
      },
      {
        title: "Developer API and webhooks",
        body: "API keys, a requests meter and outbound webhooks.",
        href: "/product/apps",
        icon: "code",
        chip: BUSINESS_PLUS,
      },
      {
        title: "Security",
        body: "Isolation, sign-in, audit log and backups, explained for IT and procurement.",
        href: "/security",
        icon: "lock",
      },
      {
        title: "Data residency",
        body: "Personal data hosted in Doha, Qatar. See where each kind of data lives.",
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

/** An area by its key. */
const area = (key: string) => {
  const a = AREAS.find((x) => x.key === key);
  if (!a) throw new Error(`platform: no area "${key}"`);
  return a;
};
/** A capability by its title, as a card of a band (keyed by the area). */
const cap = (key: string, title: string, override: Partial<Capability> = {}): PlatformCard => {
  const a = area(key);
  const c = a.caps.find((x) => x.title === title);
  if (!c) throw new Error(`platform: no capability "${title}" in "${key}"`);
  return { _key: `${a.key}-${a.caps.indexOf(c) + 1}`, ...c, ...override };
};
/** A capability's page, by its title. */
const hrefOf = (key: string, title: string) => cap(key, title).href;
/** The band's numbered label ("01 · Run the academy"). */
const eyebrowOf = (key: string) => `${area(key).number} · ${area(key).label}`;

const HERO_TODAY = shot(
  "home/hero-today",
  "browser",
  1600,
  588,
  "The owner's home at 17:00 for Elite Sports Academy: 41 athletes in of 44 expected across four sessions, AED 3,375.00 overdue on 11 invoices, and 12 pickups due by 18:30 with one new person waiting for approval.",
  { theme: "light", url: CONSOLE },
);

const INDEX_GROUPS: PlatformIndexSection["groups"] = AREAS.map((a) => ({
  _key: a.key,
  key: a.key,
  title: a.label,
  items: a.caps.map((c, i) => ({
    _key: `${a.key}-${i + 1}`,
    title: c.title,
    href: c.href,
    ...(c.chip ? { chip: c.chip } : {}),
  })),
}));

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
    /* 1 · the constellation hero */
    {
      _type: "platformIntroHero",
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
      replacedLabel: "What it replaces",
      replaced: ["Booking tool", "Payments tool", "WhatsApp group", "Spreadsheet"],
      replacedBy: "Replaced by one record",
      replacedItem: "{tool}, replaced by one record",
      record: {
        label: "One record, sample data",
        badge: "U12",
        title: "One record",
        note: "U12 Girls · sample athlete",
        rows: [
          {
            _key: "register",
            label: "Register",
            end: { text: "Present", tone: "ok", check: true },
          },
          { _key: "fees", label: "Term 1 fees", end: { text: "Paid", tone: "ok", check: true } },
          { _key: "pickup", label: "Pickup", end: { text: "Code sent", tone: "plain" } },
        ],
      },
      areasLabel: "The six areas of the platform",
      areas: AREAS.map((a) => ({
        _key: a.key,
        number: a.number,
        label: a.label,
        href: `#${a.anchor}`,
        icon: a.icon,
      })),
    },
    /* 2 · the picture band */
    {
      _type: "platformPicture",
      _key: "today",
      anchor: "today",
      eyebrow: "Thursday, 17:00",
      title: "The whole academy on one screen",
      lede: "Who is in, who owes what and who is collecting whom, read from the same record.",
      note: "Sample data from an invented academy.",
      shot: HERO_TODAY,
      lifts: [
        {
          _key: "lift-paid",
          place: "top",
          shot: shot(
            "home/hero-lift-paid",
            "stage",
            1098,
            207,
            "The Rahman family paid term 1 fees at 16:52: AED 1,234.00",
          ),
        },
        {
          _key: "lift-register",
          place: "start",
          shot: shot(
            "home/hero-lift-register",
            "stage",
            1020,
            252,
            "Register taken at 17:02: Omar Haddad, U12 Girls volleyball, 11 of 12 present",
          ),
        },
      ],
    },
    /* 3 · the numbers */
    {
      _type: "platformNumbers",
      _key: "numbers",
      anchor: "numbers",
      label: "The platform in numbers",
      items: [
        {
          _key: "sports",
          value: String(REGISTRY_SPORT_COUNT),
          label: "sports built in, each with its own words",
        },
        {
          _key: "languages",
          value: String(APP_LANGUAGES.length),
          label: "languages in the app: Arabic right to left, English and Russian",
        },
        { _key: "plans", value: String(PLAN_COUNT), label: "plans by capacity, no VAT charged" },
        { _key: "trial", value: String(TRIAL_DAYS), label: "day free trial, no card needed" },
        {
          _key: "assistant",
          value: String(ASSISTANT_PLACES),
          label: "places where the Assistant works, with sources",
        },
      ],
    },
    /* 4 · 01 run the academy: a day at the academy */
    {
      _type: "platformDay",
      _key: "run-the-academy",
      anchor: "run-the-academy",
      eyebrow: eyebrowOf("run"),
      title: "The timetable is a spreadsheet and the register is paper.",
      lede: "Schedule, front desk, enrolment and reporting in one place, so the week runs from one calendar and every number comes from the same records.",
      tabsLabel: "A day at the academy",
      steps: [
        {
          _key: "schedule",
          time: "16:30",
          label: "Schedule and attendance",
          title: "One calendar, registers that work offline",
          body: "Clash checks, make-ups and match call-ups. The register is taken at the pitch side and the parents' app knows at once.",
          href: hrefOf("run", "Schedule and attendance"),
          link: "Schedule and attendance",
          moment: {
            kind: "rows",
            rows: [
              {
                _key: "u12",
                time: "16:30",
                label: "U12 Girls",
                end: { text: "Register taken", tone: "ok", check: true },
              },
              { _key: "swim", time: "17:30", label: "Squad swim", end: { text: "Lane 3" } },
              { _key: "gym", time: "18:00", label: "Level 4 gymnastics", end: { text: "8 of 8" } },
            ],
          },
        },
        {
          _key: "front-desk",
          time: "16:45",
          label: "Front desk",
          title: "The busiest ten minutes of the day",
          body: "Check-in, visitors, walk-ins and a cashier till at the door.",
          href: hrefOf("run", "Front desk"),
          link: "Front desk",
          moment: {
            kind: "figure",
            value: "41",
            unit: "of 48 arrived",
            percent: 85,
            chip: { text: "Checked in", tone: "new", check: true },
            note: "Walk-in, trial session",
          },
        },
        {
          _key: "enrolment",
          time: "19:00",
          label: "Enrolment and people",
          title: "From enquiry to registered",
          body: "Leads, trials, registration review, waitlists, offers and e-signatures.",
          href: hrefOf("run", "Enrolment and people"),
          link: "Enrolment and people",
          moment: {
            kind: "flow",
            steps: [
              { _key: "leads", value: "12", label: "Leads" },
              { _key: "trials", value: "7", label: "Trials" },
              { _key: "registered", value: "5", label: "Registered", on: true },
            ],
          },
        },
        {
          _key: "reports",
          time: "21:00",
          label: "Reports and dashboards",
          title: "The day's numbers are waiting",
          body: "A dashboard for each role, scheduled reports and a kiosk for the reception wall.",
          href: hrefOf("run", "Reports and dashboards"),
          link: "Reports and dashboards",
          moment: {
            kind: "kpis",
            kpis: [
              { _key: "attendance", label: "Attendance", value: "92%" },
              { _key: "overdue", label: "Overdue", amount: aed(337_500) },
            ],
          },
        },
      ],
      alsoLabel: "Also here",
      also: [
        { _key: "setup", label: "Set up and switch", href: hrefOf("run", "Set up and switch") },
        { _key: "modules", label: "Modules off and on", href: hrefOf("run", "Modules off and on") },
      ],
    },
    /* 5 · 02 money: a bento */
    {
      _type: "platformBento",
      _key: "money",
      anchor: "money",
      eyebrow: eyebrowOf("money"),
      title: "Chasing fees on WhatsApp at month end.",
      lede: "Families pay in the app or from a link, the ledger follows, and payroll leaves in the file your bank expects.",
      moreLabel: "Open",
      tiles: [
        {
          _key: "pay",
          layout: "hero",
          title: "Academorix Pay",
          body: cap("money", "Academorix Pay").body,
          href: hrefOf("money", "Academorix Pay"),
          icon: "card",
          visual: {
            kind: "board",
            board: {
              label:
                "Term 1 fees by family, sample data: Due, Reminded and Paid; the Rahman family moves to Paid at 16:52",
              columns: [
                {
                  title: "Due",
                  tone: "warn",
                  count: 5,
                  cards: [
                    {
                      title: "Saleh family",
                      meta: "Term 1 fees",
                      chip: { label: "Due today", tone: "warn" },
                    },
                    {
                      title: "Haddad family",
                      meta: "Term 1 fees",
                      chip: { label: "Due today", tone: "warn" },
                    },
                    {
                      title: "Khalil family",
                      meta: "Term 1 fees",
                      chip: { label: "Due today", tone: "warn" },
                    },
                  ],
                },
                {
                  title: "Reminded",
                  tone: "info",
                  count: 4,
                  cards: [
                    {
                      title: "Al Zaabi family",
                      meta: "Term 1 fees",
                      chip: { label: "Reminder sent", tone: "info" },
                    },
                    {
                      title: "Nasser family",
                      meta: "Term 1 fees",
                      chip: { label: "Reminder sent", tone: "info" },
                    },
                    {
                      title: "Qasimi family",
                      meta: "Term 1 fees",
                      chip: { label: "Reminder sent", tone: "info" },
                    },
                  ],
                },
                {
                  title: "Paid",
                  tone: "ok",
                  count: 4,
                  cards: [
                    {
                      title: "Rahman family",
                      meta: "Term 1 fees",
                      chip: { label: "Paid 16:52", tone: "ok" },
                      moveFrom: 0,
                    },
                    {
                      title: "Khoury family",
                      meta: "Term 1 fees",
                      chip: { label: "Paid 14:10", tone: "ok" },
                    },
                    {
                      title: "Mansour family",
                      meta: "Term 1 fees",
                      chip: { label: "Paid 11:25", tone: "ok" },
                    },
                  ],
                },
              ],
            },
          },
        },
        {
          _key: "finance",
          layout: "wide",
          title: "Finance",
          body: cap("money", "Finance").body,
          href: hrefOf("money", "Finance"),
          icon: "book",
          tag: { text: "Ledger in step", tone: "plain" },
          visual: {
            kind: "moment",
            moment: {
              kind: "spark",
              heights: [30, 42, 38, 60, 74, 92],
              note: "Collected this month",
            },
          },
        },
        {
          _key: "payroll",
          layout: "small",
          title: "Payroll and WPS",
          href: hrefOf("money", "Payroll and WPS"),
          chip: BUSINESS_PLUS,
          visual: {
            kind: "moment",
            moment: {
              kind: "rows",
              rows: [
                { _key: "wps", label: "WPS file", end: { text: "Ready", tone: "ok", check: true } },
                { _key: "iban", label: "AE07 •••• 3456", end: { text: "masked", tone: "muted" } },
              ],
            },
          },
        },
        {
          _key: "pricing",
          layout: "small",
          title: "Pricing by capacity",
          body: cap("money", "Pricing by capacity").body,
          href: hrefOf("money", "Pricing by capacity"),
          visual: { kind: "figure", value: String(PLAN_COUNT) },
        },
        {
          _key: "shop",
          layout: "long",
          title: "Shop: kit and equipment",
          body: cap("money", "Shop").body,
          href: hrefOf("money", "Shop"),
          icon: "bag",
          visual: {
            kind: "shop",
            shot: shot(
              "tours-grow/shop-catalogue-items",
              "browser",
              1152,
              900,
              "The shop's items list: a match shirt for U10 Boys football, a swim cap and a karate gi, each with its sizes",
              { theme: "light", url: CONSOLE },
            ),
            items: [
              { _key: "kit", name: "Team kit", price: aed(12_000), note: "24 in stock" },
              { _key: "ball", name: "Training ball", price: aed(8_500), note: "9 in stock" },
            ],
          },
        },
        {
          _key: "add-ons",
          layout: "small",
          title: "Add-ons and estimator",
          body: cap("money", "Add-ons and estimator").body,
          href: hrefOf("money", "Add-ons and estimator"),
          icon: "receipt",
        },
      ],
    },
    /* 6 · 03 people and safety: the one inverse band */
    {
      _type: "platformStory",
      _key: "people-and-safety",
      anchor: "people-and-safety",
      eyebrow: eyebrowOf("safe"),
      title: "Who is allowed to collect this child, and who saw her medical note?",
      lede: "Every adult near a child is known, checked and logged, and the family can read who opened their child's records.",
      chaptersLabel: "Three moments of safety",
      phoneLabel: "The app, sample screens",
      chapters: [
        {
          _key: "gate",
          title: "At the gate",
          body: "Only named people, with a one-time code.",
          screen: {
            kicker: "Pickup code",
            title: "Used once",
            code: "4827",
            codeLabel: "Pickup code 4 8 2 7",
            steps: ["Code", "Photo", "Released"],
            rows: [
              {
                _key: "gate-log",
                label: "Gate log",
                end: { text: "Released 18:04", tone: "ok", check: true },
              },
            ],
            button: "Share code",
          },
        },
        {
          _key: "medical",
          title: "In the medical room",
          body: "Medical notes only for the coach on duty.",
          screen: {
            kicker: "Medical card · on duty",
            title: "Cleared to train",
            rows: [
              {
                _key: "clearance",
                label: "Clearance",
                end: { text: "In date", tone: "ok", check: true },
              },
              {
                _key: "restriction",
                label: "Restriction",
                end: { text: "No contact", tone: "muted" },
              },
              {
                _key: "notes",
                label: "Clinical notes",
                end: { text: "Medical staff only" },
                lock: true,
              },
            ],
            note: "Open from 30 minutes before the session to 30 minutes after.",
          },
        },
        {
          _key: "log",
          title: "In the log",
          body: "Every look is logged, and the family can see it.",
          screen: {
            kicker: "Who viewed",
            title: "Access log",
            rows: [
              {
                _key: "coach",
                label: "Coach on duty · medical card",
                end: { text: "16:25", tone: "muted" },
              },
              {
                _key: "desk",
                label: "Front desk · pickup list",
                end: { text: "18:02", tone: "muted" },
              },
              {
                _key: "medical",
                label: "Medical staff · profile",
                end: { text: "Mon", tone: "muted" },
              },
            ],
            note: "The family sees this list in the app.",
          },
        },
      ],
      checksLabel: "Also in people and safety",
      checks: [
        cap("safe", "Safeguarding cases"),
        cap("safe", "Incidents and emergency roll-call"),
        cap("safe", "Staff and workforce", {
          title: "Staff and verification",
          body: "Credentials with expiry dates, one approved official photo, verified coach and academy marks.",
        }),
        cap("safe", "Messages"),
        cap("safe", "Child safety commitments"),
      ],
    },
    /* 7 · 04 coaching: a card and a board in the visitor's sport */
    {
      _type: "platformCoaching",
      _key: "coaching",
      anchor: "coaching",
      eyebrow: eyebrowOf("coach"),
      title: "Parents ask how their child is doing and the answer is a feeling.",
      lede: "Assessments, cards and match days give coaches a record they can show, and give families something to read.",
      sportsLabel: "Show it in a sport",
      sports: [
        {
          _key: "football",
          sport: "football",
          label: "Football",
          position: "Midfield",
          values: [72, 64, 78, 70, 55, 61],
        },
        {
          _key: "swimming",
          sport: "swimming",
          label: "Swimming",
          position: "Freestyle",
          values: [31.8, 36.2, 40.5, 34.9],
        },
        {
          _key: "tennis",
          sport: "tennis",
          label: "Tennis",
          position: "Right-handed",
          values: [68, 74, 62, 58, 71],
        },
      ],
      card: {
        label: "A sample player card, no name",
        level: "Level 3",
        percent: 70,
        skill: "Passing 4 of 5 skills",
        backTitle: "Coach notes, shared with the family",
        backBody: "Goals for this term, assessment history and awards sit on the back of the card.",
        backStats: [
          { _key: "goals", value: "3", label: "Goals" },
          { _key: "awards", value: "2", label: "Awards" },
          { _key: "attendance", value: "92%", label: "Attendance" },
        ],
      },
      turnLabel: "Turn the card",
      terms: [
        { _key: "training", key: "training", label: "Training" },
        { _key: "event", key: "event", label: "Event" },
        { _key: "venue", key: "venue", label: "Venue" },
        { _key: "squad", key: "squad", label: "Group" },
      ],
      boardLabel: "A Coach Studio board for the chosen sport, with player tokens",
      boardLink: { label: "Coach Studio", href: hrefOf("coach", "Coach Studio") },
      cards: [
        cap("coach", "Competitions and match day"),
        cap("coach", "Awards and gradings"),
        cap("coach", "Video analysis"),
        cap("coach", "Footbar wearables"),
      ],
    },
    /* 8 · 05 families and growth: the family app beside the academy site */
    {
      _type: "platformDuo",
      _key: "families-and-growth",
      anchor: "families-and-growth",
      eyebrow: eyebrowOf("fam"),
      title: "Families juggle five apps, and our website sends enquiries nowhere.",
      lede: "One app for the family, a website that feeds enrolment, and marketing that only reaches people who said yes.",
      phoneLabel: "The family's app, sample screen",
      phone: {
        kicker: "This week",
        title: "Thursday",
        rows: [
          {
            _key: "training",
            label: "Training · 16:30",
            end: { text: "Going", tone: "ok", check: true },
          },
          { _key: "fees", label: "Term 1 fees", amount: aed(123_400) },
          {
            _key: "message",
            label: "Training moves to Pitch 3",
            end: { text: "Guardian copied", tone: "ok", check: true },
          },
        ],
        tabs: ["Home", "Schedule", "Pay", "Messages"],
      },
      site: shot(
        "home/site-academy",
        "browser",
        1600,
        1281,
        "An academy's own site for the sample Elite Sports Academy: its programmes, this week's timetable and a free trial form",
        { theme: "light", url: "elitesports.sites.academorix.com" },
      ),
      lead: {
        chip: "New lead",
        text: "A trial form sent from the site arrives in Enrolment as a lead, ready to book a trial.",
        count: "Leads 12 → 13",
      },
      cards: [
        cap("fam", "The Academorix app"),
        cap("fam", "Marketing"),
        cap("fam", "Branding and white label"),
        cap("fam", "Referrals and reviews", {
          title: "Referrals, reviews and live streaming",
          body: "Refer a friend, a reviews inbox, and live sessions behind a signed privacy assessment.",
        }),
      ],
    },
    /* 9 · 06 scale and platform: a stack of layers */
    {
      _type: "platformStack",
      _key: "scale-and-platform",
      anchor: "scale-and-platform",
      eyebrow: eyebrowOf("scale"),
      title: "Five academies, five logins, five sets of numbers.",
      lede: "One structure above every site, one assistant across the product, and open connections for the tools you already run.",
      layers: [
        {
          _key: "branches",
          kind: "tree",
          label: "Organization and branches",
          treeLabel: "Sample data: Elite Sports Academy, with three branches in Dubai and Al Ain.",
          root: "Elite Sports Academy",
          rootNote: "UAE · 3 branches",
          leaves: ["Downtown Sports Park", "Marina Aquatics Centre", "Al Ain Football Centre"],
          // The Branches board's sample (LandModuleBranchesP1): the roll-up is summed from these.
          branches: [
            {
              _key: "downtown",
              name: "Downtown Sports Park",
              place: "Dubai",
              athletes: 186,
              attendance: 94,
              collected: { minor: 9_640_000, currency: "AED" },
            },
            {
              _key: "marina",
              name: "Marina Aquatics Centre",
              place: "Dubai",
              athletes: 131,
              attendance: 92,
              collected: { minor: 7_130_000, currency: "AED" },
            },
            {
              _key: "al-ain",
              name: "Al Ain Football Centre",
              place: "Al Ain",
              athletes: 95,
              attendance: 91,
              collected: { minor: 4_690_000, currency: "AED" },
            },
          ],
          figureLabels: { athletes: "Athletes", attendance: "Attendance", collected: "Collected" },
          allLabel: "All branches",
          chip: BUSINESS_PLUS,
          body: "A scope tree, a branch switcher, branch-scoped roles and roll-ups. An organization above academies for groups.",
          links: [
            { _key: "branches", label: "Branches", href: hrefOf("scale", "Branches") },
            {
              _key: "enterprise",
              label: "Enterprise",
              href: hrefOf("scale", "Enterprise and organizations"),
            },
          ],
        },
        {
          _key: "ai",
          kind: "ai",
          label: "Academorix AI",
          text: "Three invoices are 14 days late.",
          pill: { text: "Draft reminders", tone: "new" },
          aiLabel: "AI-generated",
          body: cap("scale", "Academorix AI").body,
          link: { label: "Academorix AI", href: hrefOf("scale", "Academorix AI") },
        },
        {
          _key: "apps",
          kind: "providers",
          label: "Apps and integrations",
          // Live connections only (ACA-2284 audit): WhatsApp and the accounting apps return when they ship.
          providers: [
            { _key: "stripe", name: "Stripe" },
            { _key: "uae-pass", name: "UAE PASS" },
            { _key: "twilio", name: "Twilio" },
            { _key: "unifonic", name: "Unifonic" },
            { _key: "google-calendar", name: "Google Calendar" },
            { _key: "zapier", name: "Zapier" },
            { _key: "api", name: "API and webhooks", chip: BUSINESS_PLUS },
          ],
          link: { label: "Integrations", href: hrefOf("scale", "Integrations") },
          note: "Works with, not endorsed by",
        },
        {
          _key: "base",
          kind: "links",
          label: "Underneath everything",
          cards: [
            cap("scale", "Security"),
            cap("scale", "Data residency"),
            cap("scale", "Academorix Oversight"),
          ],
        },
      ],
    },
    /* 10 · the proof strip */
    {
      _type: "platformChecklist",
      _key: "built-in",
      anchor: "built-in",
      eyebrow: "Built in everywhere",
      title: "Made for sport, the region and children",
      mark: "check",
      layout: "proof",
      groups: [
        {
          _key: "record",
          title: "One record",
          items: [
            "A child, a coach and a payment are written once and read everywhere",
            "Terms, card fields and boards follow your sport",
            "Not used to train models",
          ],
        },
        {
          _key: "region",
          title: "Made for the region",
          items: [
            "Arabic right to left, English and Russian",
            "UAE PASS sign-in and a WPS file for UAE payroll",
            "Data hosted in Doha, Qatar",
          ],
        },
        {
          _key: "safety",
          title: "Safety first",
          items: [
            "Pickup, medical and safeguarding are never switched off by billing",
            "Families see only their own children",
            "Every sensitive read is logged",
          ],
        },
      ],
    },
    /* 11 · every capability */
    {
      _type: "platformIndex",
      _key: "index",
      anchor: "index",
      eyebrow: "Every capability",
      title: "Open any one on its own page",
      lede: "Every part of Academorix, by area.",
      filterLabel: "Filter by area",
      allLabel: "All",
      groups: INDEX_GROUPS,
    },
    /* 12 · the closing band */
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
