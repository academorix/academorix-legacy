/**
 * Documents of the "platform" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/product` (slug "product"): the platform overview of the LandProductOverview boards (canvas v28,
 * body final, its hero redrawn in batch 2, so the generic hero stands on top). It replaces
 * `/features`, which the foundation turns into a redirect; the "features" document below stays
 * as it is until then. Every capability card links to its home page as CONTENT-MAP.md gives it.
 * Counts and currencies are read from code: the sport registry, the plans and the price book.
 *
 * `/features` (slug "features", earlier in `docs/product.ts`): the platform overview of the
 * LandPlatform boards. The six earlier feature groups (schedule, attendance, development,
 * safeguarding, payments, operate) are folded into the nine parts below; nothing they said that is
 * still true was dropped (reminders, review and absence alerts, awards and levels and staff checks
 * now sit inside the matching part, branches and Arabic in "The same rules, everywhere").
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
  ModuleTourSection,
  PageDoc,
  PlatformCard,
  PlatformGroupSection,
  ProductShot,
} from "../../schema";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";

const HOST = "elitesports.academorix.com";

/** Product shots captured from the LandPlatform board (`scripts/land-shot.mjs`). */
const SHOT = {
  calendar: {
    frame: "browser",
    src: "/shots/platform/schedule-calendar.webp",
    width: 1322,
    height: 990,
    url: HOST,
    alt: "The week calendar for all branches: sessions by day and venue, a pitch clash marked on Friday, and the selected session with its replies and a fix for the clash",
    caption: "One calendar for every branch, with clashes shown before the day.",
  },
  desk: {
    frame: "browser",
    src: "/shots/platform/front-desk-home.webp",
    width: 1322,
    height: 808,
    url: HOST,
    alt: "The front desk home for Noor at Downtown Sports Park: live figures, the Assistant, check-in by name, phone or pass, three things that need the desk and who is arriving now",
    caption: "Everything the desk needs at the busiest hour, on one page.",
  },
  cards: {
    frame: "detail",
    src: "/shots/platform/player-cards.webp",
    width: 1322,
    height: 336,
    alt: "Four approved player cards: football with six ratings and a Gold tier, swimming with four best times, tennis with five ratings and a ladder place, karate with an orange belt and two of three stripes. Names hidden",
    caption: "Children's names are hidden here. Families see only their own child's card.",
  },
  match: {
    frame: "detail",
    src: "/shots/platform/match-panel.webp",
    width: 962,
    height: 1048,
    alt: "A coach's live match panel for football: the score 2 to 1 in the second half, buttons for goals, shots, substitutions and cards, and the match log. Children's names are hidden here.",
    caption: "The match log on a phone, kept offline until full time.",
  },
  rollCall: {
    frame: "detail",
    src: "/shots/platform/emergency-roll-call.webp",
    width: 1322,
    height: 644,
    alt: "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting. Children's names are hidden here.",
    caption: "Every family answers; the roll-call fills in as they do.",
  },
  payRun: {
    frame: "browser",
    src: "/shots/platform/pay-run.webp",
    width: 1322,
    height: 856,
    url: HOST,
    alt: "The November pay run: steps from draft to paid, gross and net pay, and payslips with bank accounts and labour numbers masked to the last four digits",
    caption: "Bank details masked on every screen; full values only inside the bank file.",
  },
  community: {
    frame: "detail",
    src: "/shots/platform/community-feed.webp",
    width: 1322,
    height: 938,
    alt: "Community feed: a coach's post about the U12 Girls skills block with three photos shown as plain tiles here, and a post by an athlete under 18 held for approval",
    caption: "Posts by athletes under 18 wait until a moderator approves them.",
  },
  consent: {
    frame: "detail",
    src: "/shots/platform/consent-ledger.webp",
    width: 1322,
    height: 640,
    alt: "The consent ledger: opted-in counts per channel and the newest lines, each with when, who, channel, value, source, text version and who recorded it",
    caption: "Every yes and no is a line in the ledger. Nothing is edited or removed.",
  },
  ai: {
    frame: "detail",
    src: "/shots/platform/ai-answer.webp",
    width: 1122,
    height: 1254,
    alt: "One answer: three athletes owe AED 1,125.00, a table with their names hidden here, a reminder draft that has not been sent, and the five sources it used",
    caption: "The words, the figures, the draft and the five records it used.",
  },
  apps: {
    frame: "detail",
    src: "/shots/platform/apps-table.webp",
    width: 1322,
    height: 606,
    alt: "Your apps: Payments with Stripe, Text messages, WhatsApp, Accounting with Xero, Wearables with Footbar and Payroll, each with health, use this month, last activity, who installed it and price",
    caption: "Health, use and price for every app, in one table.",
    status: "coming",
  },
} satisfies Record<string, ProductShot>;

/** The nine parts of the platform, one band each, in the boards' order. */
const PARTS: Omit<ModuleTourSection, "_type" | "_key" | "tone" | "flip">[] = [
  {
    anchor: "schedule",
    number: "01",
    eyebrow: "Schedule and attendance",
    title: "Plan the week once, take the register anywhere",
    lede: "Training, fixtures, private sessions and trials in one calendar, in each sport's own words. Attendance is captured where the session happens, and kept exactly as it was.",
    who: ["owner", "coach", "frontDesk", "family"],
    tourLink: { label: "Schedule and attendance tour", href: "/product/schedule" },
    shots: [SHOT.calendar],
    features: [
      {
        title: "Events, invitations and replies",
        body: "Invite a whole team or single athletes. Families say going or not going with a note, and a cancellation frees the place. Reminders go out before each session, and a manual chase at most once a day.",
      },
      {
        title: "A register that works offline",
        body: "Pre-filled from replies, taken with no signal and sent when the phone is back online. An assistant coach can take it, the head coach confirms it, and guardians hear about repeated absences.",
      },
      {
        title: "Check-in at the desk or by pass",
        body: "Arrivals by name, phone or pass at reception. Repeat taps are ignored, and a lost pass is replaced without losing its history.",
      },
      {
        title: "Venues without double-booking",
        body: "Pitches, courts, pools and lanes per branch, with clashes shown before the day.",
      },
    ],
  },
  {
    anchor: "desk",
    number: "02",
    eyebrow: "Registrations and front desk",
    title: "From the first enquiry to the gate",
    lede: "Trials, registrations and waitlists in one queue, and a desk home that shows who is expected, who is here and who has gone home.",
    who: ["admin", "frontDesk", "family"],
    tourLink: { label: "Front desk tour", href: "/product/front-desk" },
    shots: [SHOT.desk],
    features: [
      {
        title: "Registrations reviewed once",
        body: "The academy's own form, with consents recorded alongside, and one review queue for staff.",
      },
      {
        title: "Waitlists that become offers",
        body: "When a place opens the next family gets an offer. Siblings and returning athletes go first.",
      },
      {
        title: "Visitors with an escort",
        body: "Anyone on site near children is signed in, and the desk hears about anyone without an escort.",
      },
      {
        title: "Pickup checked at the desk",
        body: "A one-time code or a named person on the family's list, checked before a child is released.",
      },
    ],
  },
  {
    anchor: "development",
    number: "03",
    eyebrow: "Coaching and player cards",
    title: "Progress people can see",
    lede: "Every sport measures progress differently. Academorix lets each one do it its own way, from the first assessment to match day.",
    who: ["coach", "athlete", "family"],
    tourLink: { label: "Coaching tour", href: "/product/coaching" },
    shots: [SHOT.cards, SHOT.match],
    features: [
      {
        title: "A player card for each sport",
        body: "Rating cards, best times and belt gradings, built from the sport's own attributes and shared with the athlete and family.",
      },
      {
        title: "Timed and tested",
        body: "Swim times and test results in the right units, with lower is better where it should be. Gradings, levels and certificates come from the record.",
      },
      {
        title: "Coach Studio",
        body: "Draw a drill once, play it step by step, and build session plans and swim sets.",
      },
      {
        title: "Match day",
        body: "Scores, goals and substitutions logged on the coach's phone, even offline until full time.",
      },
    ],
  },
  {
    anchor: "safety",
    number: "04",
    eyebrow: "Safety and medical",
    title: "Built for children's data",
    lede: "Youth sport needs more care than a spreadsheet can give. Access follows the role, not the login, staff checks are tracked before a coach takes a squad, and every safety feature is in every plan.",
    who: ["medical", "coach", "frontDesk", "family"],
    tourLink: { label: "Guardian safety", href: "/safety" },
    shots: [SHOT.rollCall],
    features: [
      {
        title: "Pickup by code",
        body: "Nobody leaves with a child unless a guardian named them, and an unknown pickup is stopped.",
      },
      {
        title: "Medical card on duty only",
        body: "The coach running the session can open it for that session. Medical staff keep the full profile.",
      },
      {
        title: "Safeguarding cases",
        body: "Concerns go to the safeguarding lead and the people they add, never to the person raising it.",
      },
      {
        title: "Emergency alerts",
        body: "One message to every family on the affected sessions, and a roll-call that fills in as they answer.",
      },
    ],
  },
  {
    anchor: "money",
    number: "05",
    eyebrow: "Money and payroll",
    title: "Fees without the chasing",
    lede: "Memberships, invoices and payments in one ledger, exact to the fils, with refunds that always carry a reason.",
    who: ["owner", "finance", "family"],
    tourLink: { label: "Money tour", href: "/product/money" },
    shots: [SHOT.payRun],
    features: [
      {
        title: "Recurring memberships",
        body: "Monthly, termly or yearly plans. Families can pause, resume or cancel at the end of a period, and arrears show at a glance.",
      },
      {
        title: "Card payments",
        body: "Card, Apple Pay or Google Pay, straight to the academy's own account. VAT shows on every invoice.",
      },
      {
        title: "One payer, many guardians",
        body: "Each membership names the guardian who pays. The others follow along and see every receipt, so nobody pays twice.",
      },
      {
        title: "Payroll and the bank file",
        body: "Pay runs and payslips, with bank details masked on every screen. Included on Business and Enterprise.",
      },
    ],
  },
  {
    anchor: "messages",
    number: "06",
    eyebrow: "Messages and community",
    title: "Messages that reach the right families",
    lede: "Announcements to a team, a branch or the whole academy, threads with a guardian copied whenever a child is in them, and a community the academy moderates.",
    who: ["coach", "family", "athlete"],
    tourLink: { label: "Families tour", href: "/product/families" },
    shots: [SHOT.community],
    features: [
      {
        title: "A guardian on every thread",
        body: "Staff can't open a private chat with a child. Messages are kept, and staff can't delete them.",
      },
      {
        title: "Announcements",
        body: "Pin one to a team, a branch or the whole academy. Families see it in the app.",
      },
      {
        title: "Community",
        body: "Posts, photos with consent and live scores. Posts by athletes under 18 wait for a moderator.",
      },
      {
        title: "Notifications that say little",
        body: "A notification never carries a child's medical or safeguarding detail.",
      },
    ],
  },
  {
    anchor: "marketing",
    number: "07",
    eyebrow: "Marketing and websites",
    title: "Grow with families who said yes",
    lede: "Campaigns go only to adults who agreed, never to a child, and every yes and no is a line in a ledger nobody can edit.",
    who: ["owner", "admin"],
    tourLink: { label: "Marketing tour", href: "/product/marketing" },
    shots: [SHOT.consent],
    features: [
      {
        title: "Campaigns with approval",
        body: "Email, push, text and in-app. A large send waits for a second person.",
      },
      {
        title: "A consent ledger",
        body: "When, who, which channel and which wording, for every yes and every no.",
      },
      {
        title: "Website numbers without cookies",
        body: "From the first visit to the first payment, counted without tracking anyone.",
        status: "coming",
      },
      {
        title: "Academy websites",
        body: "A site built from your own teams, times and branches.",
        status: "coming",
      },
    ],
  },
  {
    anchor: "ai",
    number: "08",
    eyebrow: "Academorix AI",
    status: "beta",
    title: "Answers with sources, drafts you confirm",
    lede: "The Assistant reads what your academy already records, as the person asking. Anything it would send or change waits for a person to confirm. Personal data is stored in the UAE; AI processing in the EU or US is the one exception.",
    who: ["owner", "coach", "family"],
    tourLink: { label: "AI tour", href: "/ai" },
    shots: [SHOT.ai],
    features: [
      {
        title: "Every answer shows its sources",
        body: "The records it used are named beside the answer: the roster, an invoice, a register.",
      },
      {
        title: "Drafts, never decisions",
        body: "It never rates, ranks or selects a child. A coach or owner decides.",
      },
      {
        title: "A yes for each child",
        body: "A child is included only when their guardian agreed, and never an athlete under 18.",
      },
      {
        title: "Off until you switch it on",
        body: "An owner or admin turns it on, and can set a monthly cap on credits.",
      },
    ],
  },
  {
    anchor: "apps",
    number: "09",
    eyebrow: "Apps",
    title: "Connect the services you already use",
    lede: "Card payments, text messages and wearables connect from one place today. A single catalogue, each app priced once, is on its way.",
    who: ["owner", "finance"],
    tourLink: { label: "Apps tour", href: "/product/apps" },
    shots: [SHOT.apps],
    features: [
      {
        title: "Card payments with Stripe",
        body: "Families pay into the academy's own account. Academorix never holds the money.",
      },
      {
        title: "Your own text provider",
        body: "Bring your own text message account, or use ours. Credentials are never shown again.",
      },
      {
        title: "Footbar wearables",
        body: "For football athletes, with a guardian's recorded consent. Raw streams are never stored.",
        status: "coming",
      },
      {
        title: "The Apps catalogue",
        body: "Accounting, payroll and more, each with its provider inside.",
        status: "coming",
      },
    ],
  },
];

const FEATURES: PageDoc = {
  _type: "page",
  _id: "page.features",
  slug: "features",
  path: "/features",
  title: "Platform overview",
  seo: {
    title: "Platform overview: every part of Academorix",
    description:
      "Schedule and attendance, registrations and front desk, player cards, safety and medical, fees and payroll, messages, marketing, Academorix AI and apps, for every sport.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      anchor: "features",
      eyebrow: "Platform",
      title: "From the first reminder to the last receipt",
      titleMark: "receipt",
      body: "Academorix runs the academy week end to end: sessions, attendance, registrations, progress, safety, fees, messages and marketing, for every sport, every branch and everyone involved.",
      visual: "none",
      ctas: [
        { label: "Start 15-day free trial", href: START_TRIAL_HREF, variant: "secondary" },
        { label: "See pricing", href: "/pricing", variant: "tertiary" },
      ],
    },
    {
      _type: "anchorNav",
      _key: "areas",
      label: "Parts of the platform",
      items: [
        ...PARTS.map((p) => ({ label: p.eyebrow ?? p.title, href: `#${p.anchor}` })),
        { label: "Every sport", href: "#every-sport" },
      ],
    },
    ...PARTS.map((p, i): ModuleTourSection => ({
      _type: "moduleTour",
      _key: p.anchor ?? `part-${i + 1}`,
      ...p,
      flip: i % 2 === 1,
      tone: i % 2 === 1 ? "muted" : "default",
    })),
    {
      _type: "sportGrid",
      _key: "every-sport",
      anchor: "every-sport",
      eyebrow: "Every sport",
      title: "One platform, every sport",
      titleMark: "every",
      lede: "Words, scoring and progress come from each sport's profile in the registry. Add a sport we haven't built in yet and it runs on the universal profile from day one.",
      link: { label: "Explore every sport", href: "/sports" },
    },
    {
      _type: "featureGrid",
      _key: "underneath",
      anchor: "underneath",
      eyebrow: "Underneath every part",
      title: "The same rules, everywhere",
      tone: "muted",
      columns: 4,
      items: [
        {
          title: "Branches, divisions and teams",
          body: "Model the academy as it really is. A coach who works at two branches sees both.",
          icon: "branches",
        },
        {
          title: "Four-layer access",
          body: "Academy, branch, team and person. Every request is checked on the server, not only the screen.",
          icon: "lock",
        },
        {
          title: "An audit log",
          body: "Who changed what and when, with special-category values hidden until someone gives a reason.",
          icon: "checklist",
        },
        {
          title: "Personal data stored in the UAE",
          body: "Records, files and backups stay in the UAE. AI processing in the EU or US is the one stated exception.",
          icon: "pin",
        },
        {
          title: "English and Arabic",
          body: "The whole interface mirrors for right to left, and each person picks their language.",
          icon: "globe",
        },
        {
          title: "Works offline where it matters",
          body: "Registers and match logs keep working with no signal and send later.",
          icon: "phone",
        },
        {
          title: "Bring your spreadsheet",
          body: "Import squads, athletes and guardians during set-up, and invite families by email or phone.",
          icon: "file",
        },
        {
          title: "Safety in every plan",
          body: "Registers, pickup, medical, incidents and emergency alerts are never counted or capped.",
          icon: "shield",
        },
      ],
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Bring your whole academy with you",
      body: "See Academorix with your own sports, branches and squads in a 30-minute demo, or start a 15-day free trial with every Pro feature and no card.",
      primary: { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      secondary: { label: "Start 15-day free trial", href: START_TRIAL_HREF },
    },
  ],
};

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
        body: `${Spell(PLAN_COUNT)} plans by capacity, no VAT on our prices, and a card fee that falls as you grow.`,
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
        chip: { kind: "plan", label: "Business+" },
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
      _type: "hero",
      _key: "hero",
      anchor: "product",
      eyebrow: "Platform overview · Everything one academy needs",
      title: "One system for the whole academy",
      titleMark: "the whole academy",
      body: "Most academies run on a booking tool, a payments tool, a WhatsApp group and a spreadsheet. Academorix replaces them with one record of every child, coach and payment, in the words of your sport.",
      visual: "none",
      ctas: [
        { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
        { label: TRIAL_LABEL, href: START_TRIAL_HREF },
      ],
    },
    {
      _type: "platformSays",
      _key: "what-changes",
      anchor: "what-changes",
      title: "What changes",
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

export const DOCS: AnyDoc[] = [FEATURES, PRODUCT];
