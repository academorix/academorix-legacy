/**
 * Documents of the "platform" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/features` (slug "features", earlier in `docs/product.ts`): the platform overview of the
 * LandPlatform boards. The six earlier feature groups (schedule, attendance, development,
 * safeguarding, payments, operate) are folded into the nine parts below; nothing they said that is
 * still true was dropped (reminders, review and absence alerts, awards and levels and staff checks
 * now sit inside the matching part, branches and Arabic in "The same rules, everywhere").
 */
import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type { AnyDoc, ModuleTourSection, PageDoc, ProductShot } from "../../schema";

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

export const DOCS: AnyDoc[] = [FEATURES];
