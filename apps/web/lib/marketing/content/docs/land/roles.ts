/**
 * Documents of the "roles" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * - `/solutions` (page "solutions"): the index, replacing `SOLUTIONS_INDEX` in `docs/pages.ts`.
 * - The six role pages (`/solutions/academy-owners`, `/coaches`, `/front-desk`, `/medical-staff`,
 *   `/families`, `/athletes`): the role template of canvas v43 (boards LandSolutions, LandRoleCoach,
 *   LandRoleFrontDesk, LandRoleMedical, LandRoleFamilies, LandRoleAthletes).
 * - The six organisation pages: `/solutions/schools` from its board (LandOrgSchools, canvas v43);
 *   sports academies, clubs, swim schools, multi-sport centres and gyms and activity centres have no
 *   board of their own, so they take the same template with their own words from the earlier
 *   documents in `docs/solutions.ts`, a photo of their own sport as the hero's scene and their own
 *   earlier pictures in the job rows.
 *
 * Screens are captured from the boards (`scripts/land-shot.mjs`) into `public/shots/roles/` and
 * drawn live once their markup is built. Composed pictures (`RoleArt`) carry the board's own
 * geometry in board pixels. Numbers come from code: the trial's length, prices, capacities and
 * terms from the price book in `@academorix/domain`.
 */
import {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLANS,
  ANNUAL_MONTHS_CHARGED,
  PLAN_CATALOGUE,
  TRIAL_DAYS,
} from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import { formatPrice } from "../../../../../components/land/sections/pricing/format";
import type {
  AnyDoc,
  CtaSection,
  PageDoc,
  ProductShot,
  RoleArt,
  RoleArtLayer,
  SolutionDoc,
} from "../../schema";

/* ─── Shared words and actions ──────────────────────────────────────────────────────────── */

const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;
const FINE = "The trial needs no card.";
const COUNTER = "Job {n} of {total}";

/** The closing band of a role or organisation page: Book a demo (lime) and the trial (outline). */
const closing = (eyebrow: string, title: string, body: string): CtaSection => ({
  _type: "cta",
  _key: "cta",
  eyebrow,
  title,
  body,
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
  fine: FINE,
});

/* ─── Price book reads (the schools page's plans card and procurement notes) ─────────────── */

const n = (v: number) => v.toLocaleString("en-US");
const money = (minor: number) =>
  formatPrice({ amountMinor: minor, currency: ACADEMY_PLAN_CURRENCY });
const BUSINESS = ACADEMY_PLANS.business;
const ENTERPRISE = ACADEMY_PLANS.enterprise;
const ENTERPRISE_TERM = PLAN_CATALOGUE.enterprise.minimumTermMonths;
/** Plans with no limit on staff logins, by name: "Business and Enterprise". */
const UNLIMITED_STAFF = (() => {
  const names = Object.values(ACADEMY_PLANS)
    .filter((p) => p.limits.staffLogins === null)
    .map((p) => p.name);
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
    : (names[0] ?? "");
})();
type Plan = (typeof ACADEMY_PLANS)[keyof typeof ACADEMY_PLANS];
const athletesOf = (p: Plan) =>
  p.limits.athletes === null ? "Unlimited athletes" : `${n(p.limits.athletes)} athletes`;
/** "750 athletes · unlimited staff" (the staff logins the plan allows). */
const staffCapacity = (p: Plan) =>
  `${athletesOf(p)} · ${p.limits.staffLogins === null ? "unlimited staff" : `${n(p.limits.staffLogins)} staff logins`}`;
/** "2,000 athletes · 5 academies" (the academies the plan holds). */
const academyCapacity = (p: Plan) =>
  `${athletesOf(p)} · ${p.organization.academies === null ? "unlimited academies" : `${n(p.organization.academies)} academies`}`;
const price = (p: Plan) => `${p.priceFrom ? "From " : ""}${money(p.monthlyPriceMinor)}`;

/* ─── Captured shots ────────────────────────────────────────────────────────────────────── */

type ShotMeta = Pick<
  ProductShot,
  "frame" | "width" | "height" | "theme" | "url" | "tray" | "flush" | "status"
>;
const APP = "app.academorix.com";

/** Frame, size and theme of each capture, as the capture tool printed them (canvas v43). */
const SHOTS = {
  // academy owners (LandSolutions)
  "owners-overview": { frame: "browser", width: 1600, height: 974, theme: "light", url: APP },
  "owners-lift": { frame: "detail", width: 900, height: 459, theme: "light" },
  "owners-finance": {
    frame: "browser",
    width: 1600,
    height: 648,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
    status: "coming",
  },
  "owners-waitlist": {
    frame: "browser",
    width: 1600,
    height: 597,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["l"],
  },
  "owners-roles": {
    frame: "browser",
    width: 1600,
    height: 1016,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
  },
  // coaches (LandRoleCoach)
  "coach-home": {
    frame: "browser",
    width: 1600,
    height: 723,
    theme: "light",
    url: APP,
    flush: ["r"],
  },
  "coach-register-offline": { frame: "phone", width: 1089, height: 2358, theme: "light" },
  "coach-lift-submit": { frame: "detail", width: 810, height: 309, theme: "light" },
  "coach-lift-mark": { frame: "detail", width: 903, height: 276, theme: "light" },
  "coach-assess": {
    frame: "browser",
    width: 1600,
    height: 603,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["l"],
    status: "coming",
  },
  "coach-session-plan": {
    frame: "browser",
    width: 1600,
    height: 1206,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
  },
  "coach-board": {
    frame: "browser",
    width: 1359,
    height: 1359,
    theme: "light",
    url: APP,
    tray: true,
  },
  "coach-thread": { frame: "phone", width: 1092, height: 2358, theme: "dark" },
  "coach-lift-guardian": { frame: "detail", width: 900, height: 195, theme: "dark" },
  "coach-medical-locked": { frame: "phone", width: 1092, height: 2358, theme: "dark" },
  "coach-lift-locked": { frame: "detail", width: 900, height: 189, theme: "dark" },
  // families (LandRoleFamilies)
  "family-lock": { frame: "phone", width: 1113, height: 2406, theme: "light" },
  "family-lift-code": { frame: "detail", width: 750, height: 348, theme: "light" },
  "family-week": { frame: "phone", width: 1089, height: 2355, theme: "light" },
  "family-lift-going": { frame: "detail", width: 873, height: 186, theme: "light" },
  "family-pickup": { frame: "phone", width: 1092, height: 2358, theme: "light" },
  "family-lift-handed": { frame: "detail", width: 873, height: 189, theme: "light" },
  "family-payments": { frame: "phone", width: 1089, height: 2358, theme: "light" },
  "family-lift-pay": { frame: "detail", width: 873, height: 195, theme: "light" },
  "family-card": { frame: "phone", width: 1173, height: 2535, theme: "light" },
  "family-lift-card": { frame: "detail", width: 843, height: 189, theme: "light" },
  "who-viewed": { frame: "phone", width: 1092, height: 2358, theme: "light" },
  "family-lift-viewed": { frame: "detail", width: 903, height: 195, theme: "light" },
  "family-consent": { frame: "phone", width: 1089, height: 2358, theme: "light" },
  "family-lift-photos": { frame: "detail", width: 843, height: 189, theme: "light" },
  "family-arabic": { frame: "phone", width: 1092, height: 2358, theme: "dark" },
  "family-lift-wallet": { frame: "detail", width: 843, height: 189, theme: "dark" },
  // front desk (LandRoleFrontDesk)
  "desk-home": { frame: "browser", width: 1600, height: 946, theme: "light", url: APP },
  "desk-kiosk": { frame: "tablet", width: 1236, height: 939, theme: "light" },
  "desk-lift-checked": { frame: "detail", width: 780, height: 189, theme: "light" },
  "desk-checkin": { frame: "browser", width: 1600, height: 1035, theme: "light", url: APP },
  "desk-walk-in": {
    frame: "browser",
    width: 1600,
    height: 1249,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["l"],
  },
  "desk-visitors": { frame: "browser", width: 1600, height: 775, theme: "light", url: APP },
  "desk-reception": {
    frame: "window",
    width: 1600,
    height: 997,
    theme: "light",
    url: "Reception screen · Elite Sports Academy",
    tray: true,
    status: "coming",
  },
  "desk-station": {
    frame: "window",
    width: 1563,
    height: 1083,
    theme: "light",
    url: "Check-in station · Elite Sports Academy",
    tray: true,
    status: "coming",
  },
  "desk-pickup": { frame: "detail", width: 1467, height: 2124, theme: "dark" },
  // medical staff (LandRoleMedical)
  "medical-list": { frame: "browser", width: 1600, height: 909, theme: "light", url: APP },
  "medical-lift-hero": { frame: "detail", width: 1200, height: 726, theme: "light" },
  "medical-profile": {
    frame: "browser",
    width: 1600,
    height: 1230,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
  },
  "medical-injuries": {
    frame: "browser",
    width: 1600,
    height: 1569,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["l"],
  },
  "medical-return": {
    frame: "browser",
    width: 1600,
    height: 1375,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
  },
  "medical-views": {
    frame: "browser",
    width: 1600,
    height: 768,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["l"],
  },
  "medical-who-viewed": { frame: "phone", width: 1092, height: 2358, theme: "light" },
  "medical-lift-viewed": { frame: "detail", width: 903, height: 195, theme: "light" },
  // athletes (LandRoleAthletes)
  "athlete-hero-goals": { frame: "phone", width: 1089, height: 2358, theme: "light" },
  "athlete-lift-card": { frame: "detail", width: 1035, height: 1452, theme: "light" },
  "athlete-card": { frame: "phone", width: 1173, height: 2535, theme: "light" },
  "athlete-lift-plus": { frame: "detail", width: 873, height: 189, theme: "light" },
  "athlete-goals": { frame: "phone", width: 1092, height: 2358, theme: "light" },
  "athlete-lift-goal": { frame: "detail", width: 843, height: 180, theme: "light" },
  "athlete-week": { frame: "phone", width: 1089, height: 2358, theme: "light" },
  "athlete-lift-going": { frame: "detail", width: 843, height: 189, theme: "light" },
  "athlete-record": { frame: "phone", width: 1092, height: 2358, theme: "light" },
  "athlete-lift-award": { frame: "detail", width: 843, height: 189, theme: "light" },
  // schools (LandOrgSchools)
  "schools-week": { frame: "browser", width: 1600, height: 909, theme: "light", url: APP },
  "schools-lift-invoice": { frame: "detail", width: 1020, height: 480, theme: "light" },
  "schools-term": {
    frame: "browser",
    width: 1600,
    height: 983,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
    status: "coming",
  },
  "schools-invoice": { frame: "detail", width: 1600, height: 1560, theme: "light" },
  "schools-credentials": {
    frame: "browser",
    width: 1600,
    height: 664,
    theme: "light",
    url: APP,
    tray: true,
    flush: ["r"],
  },
  // the other organisation pages: their own earlier pictures (no board of their own yet)
  "mockup-multi-branch": { frame: "detail", width: 1088, height: 476, theme: "light" },
  "mockup-pathway": { frame: "detail", width: 1088, height: 374, theme: "light" },
  "mockup-trials-funnel": { frame: "detail", width: 1088, height: 516, theme: "light" },
  "mockup-squads-fixtures": { frame: "detail", width: 1088, height: 598, theme: "light" },
  "mockup-club-membership": { frame: "detail", width: 1088, height: 466, theme: "light" },
  "mockup-team-managers": { frame: "phone", width: 480, height: 1182, theme: "light" },
  "mockup-lane-sets": { frame: "detail", width: 1088, height: 642, theme: "light" },
  "mockup-pb-times": { frame: "phone", width: 480, height: 1182, theme: "light" },
  "mockup-level-badges": { frame: "phone", width: 480, height: 1182, theme: "light" },
  "mockup-sport-programmes": { frame: "detail", width: 1088, height: 466, theme: "light" },
  "mockup-venue-clash": { frame: "detail", width: 1088, height: 486, theme: "light" },
  "mockup-family-bundle": { frame: "phone", width: 480, height: 1182, theme: "light" },
  "mockup-class-timetable": { frame: "phone", width: 480, height: 1182, theme: "light" },
  "mockup-capacity-waitlist": { frame: "detail", width: 1088, height: 526, theme: "light" },
  "mockup-passes": { frame: "phone", width: 480, height: 1182, theme: "light" },
} satisfies Record<string, ShotMeta>;

type ShotName = keyof typeof SHOTS;

/** A captured shot of this area: its frame and size from `SHOTS`, the words from the document. */
const shot = (name: ShotName, alt: string, caption?: string): ProductShot => ({
  ...(SHOTS[name] as ShotMeta),
  src: `/shots/roles/${name}.webp`,
  alt,
  ...(caption ? { caption } : {}),
});

/** A layer of a composed picture, placed in board pixels. */
const layer = (name: ShotName, alt: string, place: Omit<RoleArtLayer, "shot">): RoleArtLayer => ({
  shot: shot(name, alt),
  ...place,
});

/**
 * A job card as the boards draw it (420 by 500, the tertiary ground): the zoomed phone cut by the
 * card's bottom edge, and one element lifted in front at full size near the bottom.
 */
const phoneCard = (
  phone: ShotName,
  phoneAlt: string,
  caption: string,
  lift?: { name: ShotName; alt: string; width: number },
): RoleArt => ({
  width: 420,
  height: 500,
  panel: "tertiary",
  caption,
  layers: [
    layer(phone, phoneAlt, { top: 0, start: 0, width: 420 }),
    ...(lift
      ? [layer(lift.name, lift.alt, { bottom: 40, start: 16, width: lift.width, lift: true })]
      : []),
  ],
});

/** The scene of an organisation page with no board of its own: a library photo in the panel. */
const scene = (photo: string): RoleArt => ({
  width: 620,
  height: 560,
  panel: "secondary",
  photo,
  layers: [],
});

const WHO_VIEWED_ALT =
  "The family app's Who viewed page: staff who opened the child's medical card, photos or an incident report, with the reason for each view";

/* ─── /solutions ─────────────────────────────────────────────────────────────────────────── */

const SOLUTIONS_INDEX: PageDoc = {
  _type: "page",
  _id: "page.solutions",
  slug: "solutions",
  path: "/solutions",
  title: "Solutions",
  seo: {
    title: "Solutions by role and organisation",
    description:
      "Academorix for academy owners, coaches, front desk, medical staff, families and athletes, and for sports academies, clubs, schools, swim schools, multi-sport centres and gyms.",
  },
  sections: [
    {
      _type: "hero",
      _key: "hero",
      eyebrow: "Solutions",
      title: "Built for everyone on the team",
      titleMark: "everyone",
      body: "Start with who you are, or with the kind of organisation you run. Each page shows the jobs Academorix takes off your plate, with the screens you'll use.",
      ctas: [{ label: "Browse by organisation", href: "#organisations", variant: "secondary" }],
    },
    {
      _type: "solutionCards",
      _key: "roles",
      anchor: "roles",
      eyebrow: "By role",
      title: "Find your role",
      lede: "Owners, front desk and medical staff run the console; coaches, families and athletes use the app.",
      kind: "role",
      exploreLabel: "Explore",
      cards: [
        {
          slug: "academy-owners",
          line: "Every branch, every invoice, one console.",
          chip: "Console",
        },
        { slug: "coaches", line: "Run the session, not the admin.", chip: "App" },
        { slug: "front-desk", line: "A calm desk at the busiest hour.", chip: "Console" },
        { slug: "medical-staff", line: "One health record per athlete.", chip: "Console" },
        { slug: "families", line: "Every child, one calm app.", chip: "App" },
        { slug: "athletes", line: "Your card, your progress, your goals.", chip: "App" },
      ],
    },
    {
      _type: "solutionCards",
      _key: "organisations",
      anchor: "organisations",
      tone: "muted",
      eyebrow: "By organisation",
      title: "Find your organisation",
      lede: "Schools, swim schools and clubs work differently. These pages cover terms, billing, procurement and integrations for each.",
      kind: "organisation",
      exploreLabel: "Explore",
      cards: [
        { slug: "sports-academies", line: "Multi-branch pathways from U6 to elite." },
        { slug: "clubs", line: "Squads, fixtures and memberships." },
        { slug: "schools", line: "Term timetables, invoices to the school." },
        { slug: "swim-schools", line: "Lanes, sets, personal bests and levels." },
        { slug: "multi-sport-centres", line: "Every programme, one family account." },
        { slug: "gyms-and-activity-centres", line: "Classes, capacity and passes." },
      ],
    },
    {
      ...closing(
        "Solutions",
        "Find the page for your team",
        "Not sure where to start? A 30-minute walkthrough shows the screens for every role, with your own branches.",
      ),
      titleMark: "your team",
    },
  ],
};

/* ─── Academy owners ─────────────────────────────────────────────────────────────────────── */

const ACADEMY_OWNERS: SolutionDoc = {
  _type: "solution",
  _id: "solution.academy-owners",
  slug: "academy-owners",
  kind: "role",
  title: "Academy owners",
  pictogram: "report",
  summary: "Every branch, every invoice, one console.",
  seo: {
    title: "Academorix for academy owners",
    description:
      "Run a sports academy from one console: billed, collected and overdue from one ledger, capacity and waiting lists by branch, and staff who only see what they should.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For academy owners",
      title: "Know your academy by Monday morning",
      titleMark: "Monday morning",
      body: "Month-end spent matching bank statements, and a full branch you only hear about from a complaint. Money owed, places filled and who is coaching what, across every branch: the console gives you the numbers and the next action, not another spreadsheet.",
      ctas: [
        { label: "See pricing", href: "/pricing", variant: "secondary" },
        { label: "How academies sign up", href: "#buy", variant: "tertiary" },
      ],
      art: {
        width: 600,
        height: 540,
        panel: "secondary",
        layers: [
          layer(
            "owners-overview",
            "The owner's overview in the console: athletes, attendance, money collected against billed and what is overdue.",
            { top: 36, start: 20, width: 560 },
          ),
          layer(
            "owners-lift",
            "Closing time on Thursday: AED 3,375.00 overdue across 11 invoices, with a button to send polite reminders",
            { bottom: 28, end: 28, width: 300, lift: true },
          ),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "From chasing to deciding",
      titleMark: "deciding",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Month-end means exporting bank statements and matching names by hand.",
          outcome:
            "Every invoice is linked to a family and a payment, so what is owed is always current.",
        },
        {
          pain: "You find out a branch is full when a family complains.",
          outcome:
            "Capacity by branch and team shows where to open a new session before you lose the family.",
        },
        {
          pain: "Every coach has the same shared login and sees everything.",
          outcome:
            "Each person has their own account, scoped to their branch and teams, with changes logged.",
        },
        {
          pain: "Numbers for the board take a weekend.",
          outcome:
            "Revenue, attendance and enrolment reports are ready whenever you open the console.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Your top three jobs",
      title: "What owners do in the console",
      counter: COUNTER,
      items: [
        {
          title: "Collect what you're owed",
          body: "See every unpaid invoice and the family it belongs to. Send polite reminders to the families who need one, and nobody else.",
          bullets: [
            "Billed, collected and overdue update as families pay",
            "Card, Apple Pay and Google Pay, paid to your academy's own account",
            "Reminders capped so no family is nagged daily",
          ],
          shot: shot(
            "owners-finance",
            "The finance overview for all branches this month: billed, collected, overdue, revenue and profit, collected against billed by month. Overdue by age is coming",
            "Billed, collected and overdue for every branch, from one ledger.",
          ),
        },
        {
          title: "Fill every branch",
          body: "Places filled per branch and per team, against the capacity you set. Spot the full Saturday session and the empty Tuesday one.",
          bullets: [
            "Capacity set per team, venue and coach ratio",
            "Waiting lists that turn into offers when a place opens",
            "Siblings and returning athletes first in the queue",
          ],
          shot: shot(
            "owners-waitlist",
            "The waitlist in the console: 11 children waiting across 4 teams, 3 open offers, one free place on U12 Girls, and three teams that are full",
            "Full teams, free places and who is next in line, for every branch.",
          ),
        },
        {
          title: "Give staff the right access",
          body: "Head coaches, coaches, front desk and finance each get a role. Access follows the branch and teams they work with, and nothing more.",
          bullets: [
            "Roles for admin, coach, front desk, finance and medical staff",
            "Medical cards only for medical staff and the coach on duty",
            "An audit trail of who changed what",
          ],
          shot: shot(
            "owners-roles",
            "Roles and permissions in the console: what owners, admins, coaches, front desk, finance and medical staff can do; coaches see their own teams; the medical card only on duty; safeguarding cases for the leads on the rota",
            "Each role sees its own branch and teams. Health and safeguarding stay restricted.",
          ),
        },
      ],
    },
    {
      _type: "roleList",
      _key: "phone",
      anchor: "on-your-phone",
      eyebrow: "On your phone",
      title: "Staff mode in your pocket",
      body: "The console is your desk. On your phone, the Academorix app has a staff mode for the people who run the day, so you can check on the academy away from it.",
      points: [
        "The same account as the console",
        "Roles keep each person to their branch and teams",
        "Medical and safeguarding detail stays restricted",
      ],
    },
    {
      _type: "solutionSteps",
      _key: "start",
      eyebrow: "Getting started",
      title: "From sign-up to your first register",
      items: [
        {
          title: "Start",
          body: `Book a demo, or start the ${TRIAL_DAYS}-day free trial with no card.`,
        },
        {
          title: "Bring your data",
          body: "We import families, athletes and groups from your spreadsheets, and open balances come across as invoices.",
        },
        {
          title: "Invite your staff",
          body: "Each person gets their own login, with a role and the branches and teams they work with.",
        },
        {
          title: "Invite families",
          body: "Families get an invite, download the app and see their week. The app is free for them.",
        },
      ],
    },
    {
      _type: "procurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How academies sign up",
      items: [
        {
          title: "One subscription, all branches",
          body: "The academy holds the subscription. Branches are added inside it, so there's one contract and one invoice from us.",
          icon: "briefcase",
        },
        {
          title: "Your own payout account",
          body: "Family payments go to your academy's own Stripe account. You can route payouts per branch if they bank separately.",
          icon: "card",
        },
        {
          title: "Guided onboarding",
          body: "We import families, athletes and groups from your spreadsheets and set up your first branch with you.",
          icon: "persons",
        },
        {
          title: "Safeguarding built in",
          body: "Safe pickup, consent, medical cards and safeguarding cases are in every plan. Child safety is never metered or cut off.",
          icon: "shield",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "A list of branches and venues",
          "Your groups, age bands and prices",
          "A family and athlete export",
          "Who should have which access",
        ],
        note: "Plans differ by size only: athletes, branches and staff logins. Every plan has the apps, guardian safety and an academy website.",
        link: { label: "See pricing", href: "/pricing" },
      },
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      eyebrow: "Owner questions",
      title: "Before you switch",
      structuredData: true,
      items: [
        {
          q: "Can I bring our existing families and invoices across?",
          a: "Yes. We import families, athletes and groups from a spreadsheet during onboarding, and open balances come across as invoices so nothing is lost.",
        },
        {
          q: "Where does the money go?",
          a: "Straight to your academy's Stripe account. Academorix never holds your families' money.",
        },
        {
          q: "We have three branches with different prices. Is that a problem?",
          a: "No. Prices, terms and policies can be set for the whole academy or per branch, and reports can be read either way.",
        },
        {
          q: "Can I see what a coach changed?",
          a: "Yes. Changes to attendance, assessments, invoices and access are recorded with who made them and when.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Academy owners",
      "See your academy in the console",
      "A 30-minute walkthrough with your own branches and prices.",
    ),
  ],
};

/* ─── Coaches ────────────────────────────────────────────────────────────────────────────── */

const REGISTER_ALT =
  "A coach's register with no connection: two marks saved on the phone, waiting to send, and the register submits once the phone is online";

const COACHES: SolutionDoc = {
  _type: "solution",
  _id: "solution.coaches",
  slug: "coaches",
  kind: "role",
  title: "Coaches",
  pictogram: "coach",
  summary: "Run the session, not the admin.",
  seo: {
    title: "Academorix for coaches",
    description:
      "Take the register offline, score skills on each sport's own card, plan sessions and draw drills in Coach Studio, with a guardian copied on every message to a child.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For coaches",
      title: "Less clipboard, more coaching",
      titleMark: "more coaching",
      body: "The coach app knows your squads, your sessions and who said they're coming. Take the register wherever you coach, even with no signal, and score skills while they're fresh.",
      ctas: [
        { label: "How attendance works", href: "/product/schedule", variant: "secondary" },
        { label: "See Coach Studio", href: "/product/coach-studio", variant: "tertiary" },
      ],
      art: {
        width: 660,
        height: 560,
        panel: "secondary",
        layers: [
          layer(
            "coach-home",
            "The coach's day in the console: today's three sessions with the register to open.",
            { top: 40, end: 0, width: 600 },
          ),
          layer("coach-register-offline", REGISTER_ALT, { top: 190, start: 28, width: 389 }),
          layer(
            "coach-lift-submit",
            "12 of 14 marked for U12 Girls in the sports hall, with the button to submit the register",
            { bottom: 32, end: 24, width: 270, lift: true },
          ),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "Your evenings back",
      titleMark: "evenings",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "You count heads, then type the register into a group chat later.",
          outcome:
            "Tap each athlete in the app. It saves offline and syncs when you're back in range.",
        },
        {
          pain: "You don't know who is coming until they turn up.",
          outcome:
            "Families reply going or not going, so you plan the session around the real numbers.",
        },
        {
          pain: "Assessment scores live in a notebook nobody else can read.",
          outcome:
            "Scores go onto the athlete's card when you approve them, and families see the progress.",
        },
        {
          pain: "Every session plan starts from a blank page.",
          outcome:
            "Start from your drills and the curriculum block for that age group, then adjust the timings.",
        },
        {
          pain: "Parents message your personal number late at night.",
          outcome: "Messages stay in the app, and every thread with a child copies a guardian.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What coaches do in the app and the console",
      counter: COUNTER,
      items: [
        {
          title: "Take the register, signal or not",
          body: "The list starts with everyone who said they're coming. Mark present, late, absent or excused; it saves on the phone and sends when you're back online.",
          bullets: [
            "Works in basements, pools and away grounds",
            "QR passes and NFC wristbands for quick check-in at the gate",
            "Closed registers keep their history when the schedule changes",
          ],
          shot: shot("coach-register-offline", REGISTER_ALT),
          art: phoneCard(
            "coach-register-offline",
            REGISTER_ALT,
            "No signal at the pool: marks wait on the phone and send later.",
            {
              name: "coach-lift-mark",
              alt: "Lina marked Present, saved on this phone, with Late and Absent beside it",
              width: 300,
            },
          ),
        },
        {
          title: "Score skills on the sport's own card",
          body: "Rate the attributes your sport uses, from first touch to work rate, or lane times for swimmers. Ratings stay drafts until you approve and share them.",
          bullets: [
            "Attributes shaped by each sport: serve and set, lane times, belts",
            "A short note for the family, if you want one",
            "Earlier terms stay as they were",
          ],
          shot: shot(
            "coach-assess",
            "Assessing a group: a keyboard grid of ratings for each athlete with the change since last term, drafts until the coach approves and shares.",
            "Families keep last term's card until the coach approves.",
          ),
        },
        {
          title: "Plan the session in minutes",
          body: "Pick drills for the squad, set the time for each part and check it fits the session. Everyone coaching that group sees the same plan.",
          bullets: [
            "Warm-up, drill, game and cool-down on one timeline",
            "The objective of the session in one line",
            "Shared with the assistant coaches on the session",
          ],
          shot: shot(
            "coach-session-plan",
            "A session plan in Coach Studio for U12 Girls: the objective, a 75-minute timeline of warm-up, drill, game and cool-down that fits the session, and each block with its drill and timing",
            "Start from your drills, set the timings, share it with the coaches on the session.",
          ),
        },
        {
          title: "Show it on the board",
          body: "Draw the drill on a pitch, court, pool or mat with players, passes and runs, then open it on the touchline from the app.",
          bullets: [
            "Boards for each sport's own surface",
            "Two coaches can work on one board at once",
            "Attach the board to a block of the session plan",
          ],
          shot: shot(
            "coach-board",
            "A Coach Studio board on a basketball half court: a 3 v 3 pick and roll in a marked zone, with passes, runs and a dribble drawn as arrows",
            "Draw a drill once, play it step by step, share it with the team.",
          ),
          shotWidth: 500,
        },
      ],
    },
    {
      _type: "roleList",
      _key: "phone",
      anchor: "on-your-phone",
      eyebrow: "On your phone",
      title: "The register comes with you",
      body: "The coach app runs on iPhone and Android, with the same account as the console. Marks saved without a signal are sent when the phone is back online.",
      points: [
        "Register, assessments and plans wherever you coach",
        "Medical cards open only while you are on duty",
        "A guardian copied on every message to a child",
      ],
    },
    {
      _type: "roleRules",
      _key: "safe",
      tone: "night",
      eyebrow: "Safe by design",
      title: "Rules that protect children, and coaches",
      lede: "Two rules are built into the coach app on every plan. Nobody has to remember them.",
      items: [
        {
          title: "A guardian on every thread",
          body: "When a coach writes to an athlete under 18, a guardian is copied, and the thread says so. Coaches can't open a one-to-one chat with a child, and staff can't delete messages.",
          shot: shot(
            "coach-thread",
            "A staff thread with an athlete under 18: the guardian is copied and a notice says so",
          ),
          art: phoneCard(
            "coach-thread",
            "A staff thread with an athlete under 18: the guardian is copied and a notice says so",
            "A guardian is copied on every staff thread with a child.",
            {
              name: "coach-lift-guardian",
              alt: "Guardian copied: Ahmed Al-Mansoori sees this thread",
              width: 300,
            },
          ),
        },
        {
          title: "The medical card, only on duty",
          body: "A coach sees the medical card and emergency plan of athletes in their session from 30 minutes before to 30 minutes after. Every open is logged, and the family can see who opened it.",
          shot: shot(
            "coach-medical-locked",
            "A coach's phone outside the session window: the medical card is locked and opens 30 minutes before the session",
          ),
          art: phoneCard(
            "coach-medical-locked",
            "A coach's phone outside the session window: the medical card is locked and opens 30 minutes before the session",
            "Locked until 30 minutes before the coach's session.",
            {
              name: "coach-lift-locked",
              alt: "Locked until you are on duty: opens 30 minutes before the session",
              width: 300,
            },
          ),
        },
      ],
    },
    {
      _type: "featureGrid",
      _key: "also",
      eyebrow: "Also for coaches",
      title: "The rest of the coaching week",
      lede: "The coach app speaks your sport: lanes and sets for swimmers, belts and gradings for karate, courts and ladders for tennis.",
      columns: 4,
      items: [
        {
          title: "Match day",
          body: "Score the match live from the touchline. Families who follow the team get the result.",
          icon: "flag",
        },
        {
          title: "No double booking",
          body: "A coach can't be booked in two places at once, across branches. A clash goes to approvals.",
          icon: "calendar",
        },
        {
          title: "Two academies, one sign-in",
          body: "Coach at two academies with one account. Each academy sees only its own teams.",
          icon: "persons",
        },
        {
          title: "Arabic, English and Russian",
          body: "The app and the console in Arabic, right to left, English or Russian. Each coach picks.",
          icon: "globe",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      eyebrow: "Coach questions",
      title: "Asked on the touchline",
      structuredData: true,
      items: [
        {
          q: "What happens if I have no signal?",
          a: "The register and assessments save on your phone and send automatically once you're back online. Nothing is lost if the app closes.",
        },
        {
          q: "Can I see an athlete's medical notes?",
          a: "You see the medical card and emergency plan of the athletes in your session, from 30 minutes before it starts to 30 minutes after it ends. Every open is recorded, and the family can see who opened it. Clinical notes stay with the academy's medical staff.",
        },
        {
          q: "Can I message an athlete directly?",
          a: "You can write to athletes in your teams in the app. When the athlete is under 18, a guardian is copied on the thread and the thread says so. Staff can't delete messages.",
        },
        {
          q: "Do I have to use my own phone?",
          a: "The app runs on iPhone and Android. Academies can also use a shared tablet at the venue with each coach signing in.",
        },
        {
          q: "I coach at two academies. Do I need two accounts?",
          a: "No. One sign-in shows both, and each academy only sees its own squads and records.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Coaches",
      "Give your coaches the app",
      "We'll set up a demo squad so your coaches can try the register, assessments and Coach Studio.",
    ),
  ],
};

/* ─── Front desk ─────────────────────────────────────────────────────────────────────────── */

const FRONT_DESK: SolutionDoc = {
  _type: "solution",
  _id: "solution.front-desk",
  slug: "front-desk",
  kind: "role",
  title: "Front desk",
  pictogram: "attendance",
  summary: "A calm desk at the busiest hour.",
  seo: {
    title: "Academorix for front desk staff",
    description:
      "Check families in by name, phone or pass, book and take payment for walk-ins, log visitors with badges and escorts, and check every pickup against the family's list.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For front desk staff",
      title: "A calm desk at the busiest hour",
      titleMark: "busiest hour",
      body: "Families arriving, a walk-in at the counter and a visitor for the pool. The front desk home shows who is coming, checks people in by name, phone or pass, and puts what needs the desk at the top.",
      ctas: [
        { label: "See the front desk tour", href: "/product/front-desk", variant: "secondary" },
        { label: "Download the desktop app", href: "/download", variant: "tertiary" },
      ],
      art: {
        width: 660,
        height: 560,
        panel: "secondary",
        layers: [
          layer(
            "desk-home",
            "Check-in and reception for one branch: expected, on site and picked up today, and the arrivals for the session about to start.",
            { top: 36, start: 24, width: 560 },
          ),
          layer(
            "desk-kiosk",
            "The check-in kiosk at Downtown Sports Park: Zayd checked in for U10 Boys on Court 1, and Maya still to check in for U12 Girls in the sports hall",
            { top: 290, start: 230, width: 440 },
          ),
          layer("desk-lift-checked", "Zayd checked in at 16:58 at the kiosk, pass scanned", {
            top: 400,
            start: 24,
            width: 260,
            lift: true,
          }),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "From paper lists to one screen",
      titleMark: "one screen",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "A printed list for each session, with names crossed out in pen.",
          outcome:
            "Arrivals for every session in one list, checked in by name, phone number or a scanned pass.",
        },
        {
          pain: "A parent asks to try a session and the desk takes a phone number on a sticky note.",
          outcome: "Book the guest, record the visitor terms and take the payment in four steps.",
        },
        {
          pain: "Cash goes in a drawer and the total is worked out at closing time.",
          outcome:
            "Every payment has a receipt, and the till is counted and closed in the console.",
        },
        {
          pain: "Nobody knows which visitors are still on site.",
          outcome: "A visitor log with badges, escorts near children and a sign-out for everyone.",
        },
        {
          pain: "Anyone can say they are collecting a child.",
          outcome:
            "The desk checks the one-time code and the family's pickup list before a child leaves.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What the front desk does in the console",
      counter: COUNTER,
      items: [
        {
          title: "Check people in at 16:30",
          body: "Arrivals for the session about to start, who is already in training, and who has been collected. Type a name or a phone number, or scan a QR pass or an NFC wristband.",
          bullets: [
            "The same check-in on the desk, a kiosk or the coach's phone",
            "A lost wristband is replaced without losing history",
            "An unpaid balance shows at check-in, so the desk can collect it",
          ],
          shot: shot(
            "desk-checkin",
            "Check-in and reception for one branch: expected, on site and picked up today, arrivals for the session about to start and athletes in session with their pickup",
            "Arrivals for the next session and who is still in training, with pickup checked at the gate.",
          ),
          shotWidth: 662,
        },
        {
          title: "Book walk-ins and take the payment",
          body: "A visiting child books one session without joining a team. The guardian agrees the visitor terms, the desk shows the price with VAT, and takes cash or sends a card link.",
          bullets: [
            "The place is held while the guardian pays by card",
            "A receipt by email for every payment",
            "The till is counted and closed at the end of the day",
          ],
          shot: shot(
            "desk-walk-in",
            "Booking a walk-in guest at the desk, step 4 of 4: the guardian, the visitor terms she agreed to, Saturday's tennis session with 2 places left, the price with VAT, and cash taken at the desk with the change to give.",
            "A walk-in books one session, agrees the visitor terms and pays at the desk.",
          ),
        },
        {
          title: "Know who is on site, and why",
          body: "Log a visitor with a name and a reason, give them the next free badge and sign them out when they leave. Anyone going where children are needs a staff escort.",
          bullets: [
            "Names only: no phone or ID numbers",
            "Names are redacted 30 days after sign-out",
            "Day passes sold at the desk, with places left for each",
          ],
          shot: shot(
            "desk-visitors",
            "The visitor log: one contractor near minors without an escort, a guided tour with an escort, a spectator and a contractor on site for over 8 hours",
            "Visitors near children always have an escort, or the desk hears about it.",
          ),
          shotWidth: 662,
        },
        {
          title: "A screen for the waiting area",
          body: "Sessions on now and next, today's attendance and any notice, on a screen in reception. It names coaches by first name and never names a child.",
          bullets: [
            "A notice for a closed venue or a moved session",
            "Shows the academy's own crest and name",
            "Changes between today, this week and notices",
          ],
          shot: shot(
            "desk-reception",
            "A reception wall screen: sessions on now and next, with today's attendance at 73 percent and a notice that Pitch 2 is closed. Coming",
            "Sessions, attendance and notices for families waiting in reception.",
          ),
          shotWidth: 662,
        },
        {
          title: "A station only your staff can unlock",
          body: "Turn a desk computer into a check-in station. It locks itself when nobody uses it, and a staff PIN or a passkey unlocks it again.",
          bullets: [
            "The PIN works only on a station an admin registered",
            "A PIN is never a way to sign in from another device",
            "Five wrong PINs lock that person out of the station",
          ],
          shot: shot(
            "desk-station",
            "A locked check-in station: choose who is working, then enter a six-digit PIN on the number pad, or use a passkey. Coming",
            "Staff unlock the station with their own PIN or a passkey.",
          ),
          shotWidth: 520,
        },
      ],
    },
    {
      _type: "roleList",
      _key: "phone",
      anchor: "on-your-phone",
      eyebrow: "On your phone",
      title: "Check in from the touchline",
      body: "The coach app on a phone can check athletes in at the gate by name, QR pass or NFC wristband. The desk and the coach see the same list, so nobody is counted twice.",
      points: [
        "Check-in by name, QR pass or NFC wristband",
        "The same arrivals list as the desk",
        "Medical cards stay locked outside the session window",
      ],
    },
    {
      _type: "roleRow",
      _key: "gate",
      tone: "night",
      eyebrow: "How the desk protects children",
      title: "The desk keeps the gate safe",
      body: "The desk checks the one-time code and the family's pickup list. If the person is not on it, the child stays with the coach until a guardian answers.",
      bullets: [
        "A visitor going to the pool deck or the courts needs a member of staff with them",
        "The station locks after a few minutes without use",
        "Pickup and check-in are on every plan, never metered",
      ],
      shot: shot(
        "desk-pickup",
        "The pickup check at the desk: a six-digit one-time code, the named collector on the family's list, and a button to release the child.",
        "A code works once, for one named person, until a set time.",
      ),
    },
    {
      _type: "featureGrid",
      _key: "hardware",
      tone: "muted",
      eyebrow: "Works with",
      title: "The desktop app and your hardware",
      lede: "The Academorix desktop app for Mac and Windows runs the console, the check-in station and the schedule in their own windows.",
      columns: 4,
      items: [
        {
          title: "Printing without a dialog",
          body: "Receipts on an 80 mm roll, visitor badges, A5 slips and A4 invoices, each to the printer you pick.",
          icon: "file",
        },
        {
          title: "Scanners",
          body: "A USB or Bluetooth scanner reads QR passes straight into check-in.",
          icon: "qr",
        },
        {
          title: "Passes and wristbands",
          body: "QR passes and NFC wristbands at the gate, for athletes and day passes.",
          icon: "card",
        },
        {
          title: "Or a browser",
          body: "The same desk works in a browser, with printing through the print dialog.",
          icon: "console",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      eyebrow: "Front desk questions",
      title: "Asked at the counter",
      structuredData: true,
      items: [
        {
          q: "Can the front desk see medical notes?",
          a: "No. The desk sees that an athlete has a medical flag, so it can call the coach or the medical team. The card itself is for the coach on duty, medical staff and the family.",
        },
        {
          q: "Does the desk see the academy's money?",
          a: "The desk sees the balance of the family in front of it, takes the payment and closes its own till. Revenue, payouts and payroll stay with owners and finance staff.",
        },
        {
          q: "What if the person collecting isn't on the list?",
          a: "The child stays with the coach. The desk asks a guardian from the screen, and the guardian can add a one-off collector for today in the family app.",
        },
        {
          q: "Do we need special hardware?",
          a: "No. The desk works in a browser on any computer. The desktop app for Mac and Windows adds printing without a dialog, and a USB or Bluetooth scanner reads QR passes.",
        },
        {
          q: "Can two people work the desk at once?",
          a: "Yes. Each person works under their own account, so every check-in, payment and visitor sign-in records who did it.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Front desk",
      "See the desk with your own academy",
      "We set up a practice academy with your branches and sessions, then walk your front desk team through a busy hour.",
    ),
  ],
};

/* ─── Medical staff ──────────────────────────────────────────────────────────────────────── */

const MEDICAL_STAFF: SolutionDoc = {
  _type: "solution",
  _id: "solution.medical-staff",
  slug: "medical-staff",
  kind: "role",
  title: "Medical staff",
  pictogram: "exam",
  summary: "One health record per athlete, opened only by the people who should.",
  seo: {
    title: "Academorix for medical staff",
    description:
      "One medical profile per athlete, clearances with reminders, injuries and a staged return to play. Coaches see status words, never a diagnosis, and every open is logged.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For medical staff",
      title: "Health records, kept close",
      titleMark: "close",
      body: "Medical profiles, clearances, injuries and return to play in one place, for the academy's medical team. Coaches get the status they need to pick a team, and every read is logged.",
      ctas: [
        { label: "How we protect health data", href: "/safety#medical", variant: "secondary" },
        { label: "Read the trust centre", href: "/trust", variant: "tertiary" },
      ],
      art: {
        width: 660,
        height: 540,
        panel: "secondary",
        layers: [
          layer(
            "medical-list",
            "Medical and clearances in the console: athletes with status words, the note coaches see and whether pre-participation is in date.",
            { top: 36, start: 24, width: 600 },
          ),
          layer(
            "medical-lift-hero",
            "Musa, U14 Basketball, available with his clearance in date: pre-participation cleared by Dr Leila Farouk, and a notice that the open is logged with a reason the guardians can see",
            { bottom: 28, start: 56, width: 400, lift: true },
          ),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "From a folder in the office to one record",
      titleMark: "one record",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Health forms in a folder in the office, and a photocopy in the coach's bag.",
          outcome:
            "One medical profile per athlete, opened only by medical staff, the family and the coach on duty.",
        },
        {
          pain: "A coach picks an injured child for Saturday because nobody told them.",
          outcome:
            "The roster says Injured or Cleared to return, and the coach never sees the diagnosis.",
        },
        {
          pain: "The return after a head knock is decided on the touchline.",
          outcome:
            "A seven-stage return-to-play plan, with a medical clearance and the guardian's sign-off before contact.",
        },
        {
          pain: "Clearances expire and nobody notices until an inspection.",
          outcome:
            "Reminders 30, 14 and 7 days before. On the day it expires, the athlete can't be selected.",
        },
        {
          pain: "Nobody can say who read a child's medical notes.",
          outcome:
            "Every open is recorded with a name and a reason, and the family sees it in the app.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What medical staff do in the console",
      counter: COUNTER,
      items: [
        {
          title: "Keep one health record per athlete",
          body: "The emergency plan, medical card, contacts, immunisations, clinical notes and clearances, together. Guardians keep the medical card up to date from the family app.",
          bullets: [
            "Clinical notes for medical staff only, even owners can't open them",
            "The emergency plan is read first",
            "Not kept on a device after it is closed",
          ],
          shot: shot(
            "medical-profile",
            "A medical profile open for medical staff: a notice that the open is logged with the reason the guardians will see, then the emergency plan, medical card, contacts, immunisations, clinical notes for medical staff only, and the clearance.",
            "Medical staff see the whole profile, and every open is logged with a reason.",
          ),
        },
        {
          title: "Record injuries and clearances",
          body: "Each entry is a diagnosis, a treatment, a restriction, a scan or a letter. The restriction is the only part coaches see.",
          bullets: [
            "Pre-participation clearances with a reference and dates",
            "Reminders to medical staff at 30, 14, 7 and 0 days",
            "Linked to the incident report the family signed",
          ],
          shot: shot(
            "medical-injuries",
            "An athlete's clearances and injuries: an open injury from 6 Nov whose diagnosis, treatment and letter are for medical staff only, a restriction coaches see, the pre-participation clearance and a return to play not yet recorded.",
            "Each entry says who sees it. Coaches get the restriction, never the diagnosis.",
          ),
        },
        {
          title: "Bring them back step by step",
          body: "A suspected concussion starts a return-to-play plan. Each stage needs 24 hours without symptoms, and full contact needs a written medical clearance.",
          bullets: [
            "Seven stages, from rest to match play",
            "The guardian signs off in the family app",
            "Coaches see the current stage, not the medical detail",
          ],
          shot: shot(
            "medical-return",
            "A return-to-play plan after a suspected concussion at stage 5 of 7, non-contact training, with four stages completed, a medical clearance needed before full contact and the guardian's sign-off in the family app.",
            "Seven stages, a clearance before contact, and the family signs off.",
          ),
        },
        {
          title: "Tell coaches only what they need",
          body: "Coaches see Available, Injured, Cleared to return or Clearance expired, with the restriction you wrote. Owners and admins see status and clearances.",
          bullets: [
            "Status words, never a diagnosis",
            "The medical card opens for the on-duty coach, 30 minutes either side of the session",
            "Selection warns when a clearance has lapsed",
          ],
          shot: shot(
            "medical-views",
            "Two other people's views: a coach's selection list with status words and a coach-safe restriction, and an owner who sees the status and the clearance with a notice that the full profile is for medical staff, guardians and the on-duty coach.",
            "Coaches see status words. Owners and admins see status and clearances, never clinical notes.",
          ),
        },
      ],
    },
    {
      _type: "roleRow",
      _key: "logged",
      flip: true,
      eyebrow: "Every read is logged",
      title: "Who opened it, when, and why",
      body: "Every open of a medical profile is recorded in the audit log with the person and the reason. Reads by staff appear in the family's Who viewed list in the app.",
      bullets: [
        "On every plan, never switched off",
        "The reason is asked for before a profile opens",
        "Audit reveals of health data need their own permission and are logged too",
      ],
      art: phoneCard(
        "medical-who-viewed",
        WHO_VIEWED_ALT,
        "The family sees each open: who, when and the reason given.",
        {
          name: "medical-lift-viewed",
          alt: "Dr Leila Farouk opened it today at 10:42 for a pre-session check",
          width: 300,
        },
      ),
    },
    {
      _type: "roleList",
      _key: "phone",
      anchor: "on-your-phone",
      eyebrow: "On your phone",
      title: "The family sees every open",
      body: "Medical staff work in the console. On their phones, families open the Who viewed page of the Academorix app and read every staff open of their child's medical card, with a name and a reason.",
      points: [
        "The console is the working place for medical staff",
        "Families see every open in the app",
        "Nothing medical appears in a notification",
      ],
    },
    {
      _type: "featureGrid",
      _key: "rules",
      tone: "night",
      eyebrow: "How health data is kept",
      title: "Rules the system keeps, so you don't have to",
      columns: 3,
      items: [
        {
          title: "Its own database",
          body: "Health records sit apart from the rest of the academy's data. Other parts of the system get status words only.",
          icon: "database",
        },
        {
          title: "A restricted role",
          body: "Medical staff is a role an owner gives on purpose. It is never part of owner or admin.",
          icon: "personsLock",
        },
        {
          title: "Never in a notification",
          body: "Reminders and alerts name the kind of thing, never a condition or a medicine.",
          icon: "bell",
        },
        {
          title: "Out of analytics",
          body: "Health data never reaches product analytics or crash reports.",
          icon: "eyeOff",
        },
        {
          title: "Not kept on devices",
          body: "A profile isn't cached on a phone or a laptop after it is closed.",
          icon: "phone",
        },
        {
          title: "Stored in the UAE",
          body: "Personal data, health records included, is stored in the UAE.",
          icon: "shield",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Medical questions",
      title: "Asked by the medical team",
      structuredData: true,
      items: [
        {
          q: "Can the owner read clinical notes?",
          a: "No. Clinical notes are for medical staff only. Owners and admins see status words and clearances, and can't reach the notes through an export or a report.",
        },
        {
          q: "What does a coach see during a session?",
          a: "The medical card and emergency plan of the athletes in their session, from 30 minutes before it starts to 30 minutes after. Outside that window they see status words and the restriction you wrote.",
        },
        {
          q: "Who keeps the medical card up to date?",
          a: "Guardians, from the family app, and adult athletes for themselves. Medical staff keep the rest of the profile: clinical notes, clearances and injuries.",
        },
        {
          q: "Does a parent see the injury record?",
          a: "Guardians see the injury, the return-to-play stage and the restriction, and sign off each return in the family app. Clinical notes stay with medical staff.",
        },
        {
          q: "Where is the data stored?",
          a: "Personal data, health records included, is stored in the UAE. Health records are never sent to Academorix AI, so its one exception, processing in the EU or the US, never applies to them.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Medical staff",
      "Show your medical team",
      "We walk your medical staff through a profile, a clearance and a return to play on a practice academy.",
    ),
  ],
};

/* ─── Families ───────────────────────────────────────────────────────────────────────────── */

const FAMILIES: SolutionDoc = {
  _type: "solution",
  _id: "solution.families",
  slug: "families",
  kind: "role",
  title: "Families",
  pictogram: "guardian",
  summary: "Every child, one calm app.",
  seo: {
    title: "Academorix for families",
    description:
      "One free account for all your children: their week, one-tap replies, one-time pickup codes, player cards, payments and a log of every staff member who opened your child's data.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For families",
      title: "Their whole week, in your pocket",
      titleMark: "whole week",
      body: "Three children, three group chats and a timetable on the fridge. One app shows training times, match days, gradings and fees for every child. Tell the coach who's coming in one tap, and see how they're getting on.",
      ctas: [
        { label: "How safe pickup works", href: "/safety#pickup", variant: "secondary" },
        { label: "Share this page with your academy", href: "#start", variant: "tertiary" },
      ],
      art: {
        width: 620,
        height: 560,
        panel: "secondary",
        layers: [
          layer(
            "family-lock",
            "A parent's lock screen: Zayd collected by an approved person, tomorrow's session and a new player card from the coach",
            { top: 36, start: 36, width: 397 },
          ),
          layer(
            "family-lift-code",
            "Pickup code for Huda: 482 107. It works once and expires at 18:30",
            { top: 70, end: 20, width: 250, lift: true },
          ),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "Less chasing, more cheering",
      titleMark: "cheering",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Three children, three group chats, and a timetable on the fridge.",
          outcome:
            "One week view for every child, whatever sport they play and wherever they train.",
        },
        {
          pain: "You message the coach to say your child can't make it, and hope they see it.",
          outcome:
            "Reply going or can't make it for each session. The coach sees it on the register.",
        },
        {
          pain: "Anyone who says they're family can collect at the gate.",
          outcome: "Only people you approve can collect, with a one-time code for each pickup.",
        },
        {
          pain: "Bank transfers with the child's name in the reference.",
          outcome: "Pay by card, Apple Pay or Google Pay, and see every receipt in one place.",
        },
        {
          pain: "You never know who looked at your child's medical notes.",
          outcome: "The app shows every staff member who opened them, when, and why.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What families do in the app",
      counter: COUNTER,
      items: [
        {
          title: "Plan the week for every child",
          body: "Add each of your children once. See their teams, sessions and coaches together, and reply for each child in one tap.",
          bullets: [
            "A reminder before each session, and news when plans change",
            "Pinned announcements stay at the top",
            "One account across academies",
          ],
          shot: shot(
            "family-week",
            "The family app's week for two children: football and karate sessions from Monday to Sunday, each with the child, the place and the reply, and one still waiting for an answer.",
          ),
          art: phoneCard(
            "family-week",
            "The family app's week for two children: football and karate sessions from Monday to Sunday, each with the child, the place and the reply, and one still waiting for an answer.",
            "Every child's week in one list, whatever they play.",
            {
              name: "family-lift-going",
              alt: "Karate juniors on Thursday at 17:00 in Hall B for Aisha, marked Going",
              width: 290,
            },
          ),
        },
        {
          title: "Pick up safely",
          body: "Choose who may collect each child. Send a one-time code to whoever is collecting today, and get a notification the moment your child is handed over.",
          bullets: [
            "Add a one-off collector for today only",
            "Each code works once and expires the same day",
            "Coaches see who is approved, nothing else",
          ],
          shot: shot(
            "family-pickup",
            "The family app shows a one-time pickup code for the person collecting, with the time it expires.",
          ),
          art: phoneCard(
            "family-pickup",
            "The family app shows a one-time pickup code for the person collecting, with the time it expires.",
            "Families send a one-time code to whoever collects. It works once.",
            {
              name: "family-lift-handed",
              alt: "Zayd was handed over to Rashid Al Hammadi at 17:58",
              width: 290,
            },
          ),
        },
        {
          title: "Pay without the chasing",
          body: "Pay invoices by card, Apple Pay or Google Pay, and keep every receipt. Credit from a cancelled session sits in your family wallet and is used first.",
          bullets: [
            "Prices you see include VAT",
            "One paying guardian per membership; the other sees everything read-only",
            "Pause or cancel a membership in the app, if your academy allows it",
          ],
          shot: shot(
            "family-payments",
            "The family app's payments: one invoice due with Apple Pay, wallet credit used first, and paid invoices with their receipts. Prices include VAT.",
          ),
          art: phoneCard(
            "family-payments",
            "The family app's payments: one invoice due with Apple Pay, wallet credit used first, and paid invoices with their receipts. Prices include VAT.",
            "Pay by card, Apple Pay or Google Pay, and keep every receipt.",
            {
              name: "family-lift-pay",
              alt: "AED 450.00 due for Karate juniors, term 2, with a Pay button",
              width: 290,
            },
          ),
        },
        {
          title: "See how they're getting on",
          body: "When the coach shares a new player card, it arrives in the app with the reasons it changed. The card follows your child's sport.",
          bullets: [
            "Ratings, lane times or belts, depending on the sport",
            "Earlier cards are kept, so you can see the progress",
            "Only you and your child's coaches see it",
          ],
          shot: shot(
            "family-card",
            "The family app opens a child's new player card from their coach, with the week, payments and family in the tab bar.",
          ),
          art: {
            ...phoneCard(
              "family-card",
              "The family app opens a child's new player card from their coach, with the week, payments and family in the tab bar.",
              "A new card from the coach, with the reasons it changed.",
              {
                name: "family-lift-card",
                alt: "A new player card from Coach Omar: 77, Gold tier",
                width: 280,
              },
            ),
          },
        },
      ],
    },
    {
      _type: "roleList",
      _key: "phone",
      anchor: "on-your-phone",
      eyebrow: "On your phone",
      title: "Free on iPhone and Android",
      body: "Your academy sends the invite and you set up each child once. Replies, pickup codes and receipts all live in the app, and notifications never carry medical details.",
      points: [
        "One account for every child and every academy",
        "Reminders before each session, and news when plans change",
        "Free for families",
      ],
    },
    {
      _type: "roleRow",
      _key: "who-viewed",
      flip: true,
      eyebrow: "Who viewed my child's data",
      title: "Every look is logged, and you can read the log",
      body: "Each time a coach, the medical team or the office opens your child's medical card, photos or an incident report, the app shows who it was, when, and the reason they gave.",
      bullets: [
        "On every plan, for every family",
        "Safeguarding reads stay with the safeguarding lead, as the law asks",
        "Ask the academy about any line from the same screen",
      ],
      art: phoneCard(
        "who-viewed",
        WHO_VIEWED_ALT,
        "Families read the same log the academy keeps.",
        {
          name: "family-lift-viewed",
          alt: "Omar Haddad, coach, opened it today at 16:02",
          width: 300,
        },
      ),
    },
    {
      _type: "roleRow",
      _key: "consent",
      tone: "muted",
      eyebrow: "Consent centre",
      title: "Your yes and no, in one place",
      body: "Photos, marketing, medical sharing and Academorix AI each have their own switch. Change one and the academy's system follows at once, with a record of who answered and when.",
      bullets: [
        "No photo consent: your child is blurred in team photos",
        "No marketing to children, ever; offers go only to adults who said yes",
        "Each guardian's answer is kept, and one guardian's no is enough for photos",
      ],
      art: phoneCard(
        "family-consent",
        "The family app's consent centre for one child: photos off, marketing off, medical sharing on, Academorix AI not given, and registration consents with who answered and when.",
        "Every yes and no in one place, with who answered and when.",
        {
          name: "family-lift-photos",
          alt: "Photos of Zayd: off until you say yes",
          width: 280,
        },
      ),
    },
    {
      _type: "featureGrid",
      _key: "also",
      eyebrow: "Also in the family app",
      title: "Everything else the week needs",
      columns: 4,
      items: [
        {
          title: "Team community",
          body: "Posts, results and photos from your child's team, and polls the coach sets. Families can't post unless the academy allows it.",
          icon: "persons",
        },
        {
          title: "Messages with the coach",
          body: "Write to your child's coaches in the app. When a coach writes to your child, you are copied.",
          icon: "comments",
        },
        {
          title: "Match alerts",
          body: "Kick-off, the score and the result, from the coach's phone on the touchline.",
          icon: "bell",
        },
        {
          title: "Free for families",
          body: "The app costs families nothing. You only pay the fees your academy sets.",
          icon: "flag",
        },
      ],
    },
    {
      _type: "roleRow",
      _key: "arabic",
      tone: "night",
      flip: true,
      eyebrow: "English and العربية",
      title: "Right to left, done properly",
      body: "Each guardian picks Arabic, English or Russian. Layout, navigation and numbers mirror correctly, and both guardians can read the app in their own language.",
      bullets: [
        "Arabic, English and Russian on every screen of the family app",
        "Dates and prices in Western digits, as families expect",
        "Messages from the academy arrive in the language it wrote them in",
      ],
      art: phoneCard(
        "family-arabic",
        "The family app in Arabic, right to left: the wallet with plan sessions left this cycle, credits by expiry date and a booked skills clinic.",
        "The same app in Arabic, right to left, numbers included.",
        {
          name: "family-lift-wallet",
          alt: "The wallet in Arabic: a balance of AED 120.00",
          width: 280,
        },
      ),
    },
    {
      _type: "solutionSteps",
      _key: "start",
      anchor: "start",
      eyebrow: "Getting started",
      title: "Three steps to Saturday",
      items: [
        {
          title: "Get the invite",
          body: "Your academy adds you as a guardian and sends an invite to your email or phone.",
        },
        {
          title: "Download the app",
          body: "Get Academorix from the App Store or Google Play and sign in with the same email or phone.",
        },
        {
          title: "Reply and relax",
          body: "Your children, their teams and the week ahead are waiting. Reply to the next session.",
        },
      ],
      note: "Academorix is chosen by academies. If yours doesn't use it yet, share this page with them.",
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Family questions",
      title: "What families ask",
      structuredData: true,
      items: [
        {
          q: "Does the app cost anything?",
          a: "No. The app is free for families. You only pay the fees your academy sets, and the prices you see include VAT.",
        },
        {
          q: "How do I get access?",
          a: "Your academy invites you by email or phone. Download the app, sign in with the same email or phone, and your children appear.",
        },
        {
          q: "My children go to different academies. Can I use one account?",
          a: "Yes. One account works across academies, and each academy only sees what belongs to it.",
        },
        {
          q: "Two of us are guardians. Who pays?",
          a: "Each membership names one paying guardian. The other guardian sees the schedule, invoices and payments, read-only, so nothing is paid twice.",
        },
        {
          q: "Who can see my child's medical notes?",
          a: "You, the academy's medical staff, and your child's coach while on duty for a session with your child, from 30 minutes before to 30 minutes after. Every open is recorded and shown to you in the app. Families never see other children's details.",
        },
        {
          q: "Where is our data kept?",
          a: "Personal data is stored in the UAE. The one exception is Academorix AI: if your academy turns it on and you give consent for your child, AI requests are processed in the EU or the US.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Families",
      "Want it at your academy?",
      "Academorix is chosen by academies. Share this page with yours, or ask them to book a demo.",
    ),
  ],
};

/* ─── Athletes ───────────────────────────────────────────────────────────────────────────── */

const SEND_PAGE_HREF =
  "mailto:?subject=Athlete%20accounts%20on%20Academorix&body=https%3A%2F%2Facademorix.com%2Fsolutions%2Fathletes";
const GOALS_ALT =
  "The athlete app goals screen: three goals with progress bars, one filled in from attendance, one set with the coach and one of the athlete's own.";

const ATHLETES: SolutionDoc = {
  _type: "solution",
  _id: "solution.athletes",
  slug: "athletes",
  kind: "role",
  title: "Athletes",
  pictogram: "athlete",
  summary: "Your card, your progress, your goals.",
  seo: {
    title: "Academorix for athletes",
    description:
      "Athletes follow their own card, rated from real assessments, set goals with their coach and see their week, with accounts their academy turns on and a guardian in the loop for younger athletes.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For athletes",
      title: "Watch yourself get better",
      titleMark: "better",
      body: "Feedback you can finally see: your own card, rated from real assessments. Goals you set with your coach. Your week in one calendar. Your academy turns athlete accounts on, and a guardian stays in the loop for younger athletes.",
      ctas: [
        { label: "Ask your academy for a card", href: SEND_PAGE_HREF, variant: "secondary" },
        { label: "See the sport cards", href: "/sports", variant: "tertiary" },
      ],
      art: {
        width: 620,
        height: 560,
        panel: "secondary",
        layers: [
          layer("athlete-hero-goals", GOALS_ALT, { top: 60, start: 30, width: 389 }),
          layer(
            "athlete-lift-card",
            "A basketball player card: Gold tier, overall 77 against the U14 age group, with six ratings",
            { top: 80, end: 36, width: 345, lift: true, bare: true },
          ),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "your-day",
      eyebrow: "What changes",
      title: "Feedback you can actually see",
      titleMark: "see",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "You get a 'well done' after the session and forget what it was for.",
          outcome:
            "Your coach's scores and notes live on your card, so you know what to work on next.",
        },
        {
          pain: "Goals are something the coach says once at the start of term.",
          outcome:
            "Goals you can see, with progress that fills in from your attendance and assessments.",
        },
        {
          pain: "Nobody notices you have come to every session for a month.",
          outcome: "Your attendance shows week by week, and your coach sees it too.",
        },
        {
          pain: "You find out about a match in a group chat, if you find out at all.",
          outcome:
            "Matches, call-ups and meeting points sit in your calendar, and you reply in one tap.",
        },
        {
          pain: "A certificate ends up in a drawer and a belt is forgotten by the next term.",
          outcome: "Awards, certificates and gradings stay on your record.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Your top jobs",
      title: "What athletes do in the app",
      counter: COUNTER,
      items: [
        {
          title: "Check your card",
          body: "Your overall rating and each attribute, with what changed since the last assessment and a note from your coach.",
          bullets: [
            "Attributes from your own sport",
            "Rated by your coach and from real tests, never by other players",
            "Test and wearable suggestions wait for your coach to approve them",
            "Last term's card stays as it was",
          ],
          shot: shot(
            "athlete-card",
            "The athlete app card: Gold tier, overall 77 against the U14 age group, six ratings and a note from the coach.",
          ),
          art: phoneCard(
            "athlete-card",
            "The athlete app card: Gold tier, overall 77 against the U14 age group, six ratings and a note from the coach.",
            "Your card, the change since last time and your coach's note.",
            {
              name: "athlete-lift-plus",
              alt: "Dribbling up 3, from Coach Omar on Thursday",
              width: 290,
            },
          ),
        },
        {
          title: "Set goals and hit them",
          body: "Add your own goals or agree them with your coach. Attendance and assessment goals fill in by themselves.",
          bullets: [
            "Personal goals and coach goals side by side",
            "Progress bars that move as you train",
            "Nudges that only praise",
            "Guardians can see goals for younger athletes",
          ],
          shot: shot("athlete-goals", GOALS_ALT),
          art: phoneCard(
            "athlete-goals",
            GOALS_ALT,
            "Three goals: one from attendance, one from your coach, one of your own.",
            {
              name: "athlete-lift-goal",
              alt: "Backhand, 20 minutes a week: 3 of 5 done",
              width: 280,
            },
          ),
        },
        {
          title: "Know your week, and answer for yourself",
          body: "Training, matches and results in one calendar. Reply in one tap when your guardian allows it, and your coach sees it on the register.",
          bullets: [
            "Match call-ups with the away venue and meeting point",
            "A reminder before every session",
            "Your week in your phone's calendar",
            "Arabic right to left, English and Russian",
          ],
          shot: shot(
            "athlete-week",
            "The athlete app week: Thursday training marked going, Saturday's away friendly with a call-up, a meeting point and Going and Can't make it buttons.",
          ),
          art: phoneCard(
            "athlete-week",
            "The athlete app week: Thursday training marked going, Saturday's away friendly with a call-up, a meeting point and Going and Can't make it buttons.",
            "Say going or can't make it. The coach sees it on the register.",
            {
              name: "athlete-lift-going",
              alt: "Thursday training at 17:00 on Court 2, marked Going",
              width: 280,
            },
          ),
        },
        {
          title: "Keep what you earn",
          body: "Awards, certificates and gradings stay on your record, so a belt or a certificate is never lost in a drawer.",
          bullets: [
            "Awards and certificates your academy issues",
            "Gradings and promotions: belts and stripes",
            "Pathways with levels and reviews",
            "Medals, badges and a trophy shelf",
          ],
          bulletStatus: [{ text: "Medals, badges and a trophy shelf", status: "coming" }],
          shot: shot(
            "athlete-record",
            "The athlete app record: an award, a certificate and a belt grading, with the trophy shelf marked as coming.",
          ),
          art: phoneCard(
            "athlete-record",
            "The athlete app record: an award, a certificate and a belt grading, with the trophy shelf marked as coming.",
            "Your record: an award, a certificate and a grading.",
            {
              name: "athlete-lift-award",
              alt: "Most improved, October: it stays on your record",
              width: 280,
            },
          ),
        },
      ],
    },
    {
      _type: "roleList",
      _key: "phone",
      anchor: "on-your-phone",
      eyebrow: "On your phone",
      title: "Your card is in your pocket",
      body: "Athlete accounts use the same Academorix app as your family. Your academy turns them on, a guardian sets up athletes under 13, and the app is free for athletes.",
      points: [
        "Your card, goals and week in one app",
        "Awards and certificates stay on your record",
        "Accounts for under-13s are managed by a guardian",
      ],
    },
    {
      _type: "sportTiles",
      _key: "sports",
      eyebrow: "Made for your sport",
      title: "A card that speaks your sport",
      titleMark: "sport",
      lede: "Football gets a rating card, swimming a lane card with times, karate a belt card. Whatever you play, the words and the attributes are yours.",
      items: [
        {
          name: "Football",
          line: "Rating cards, squads and matches",
          href: "/sports/football",
          tint: "team",
        },
        {
          name: "Swimming",
          line: "Lane cards, sets and galas",
          href: "/sports/swimming",
          tint: "aquatic",
        },
        {
          name: "Tennis",
          line: "Ladders, courts and lessons",
          href: "/sports/tennis",
          tint: "individual",
        },
        {
          name: "Basketball",
          line: "Stat lines, rosters and games",
          href: "/sports/basketball",
          tint: "team",
        },
        {
          name: "Karate",
          line: "Belts, stripes and gradings",
          href: "/sports/karate",
          tint: "combat",
        },
        {
          name: "Volleyball",
          line: "Rating cards, matches on court",
          href: "/sports/volleyball",
          tint: "team",
        },
        {
          name: "Handball",
          line: "Rating cards, squads and matches",
          href: "/sports/handball",
          tint: "team",
        },
        {
          name: "Padel",
          line: "Rating cards, matches on court",
          href: "/sports/padel",
          tint: "individual",
        },
        {
          name: "Athletics",
          line: "Best-time boards and events",
          href: "/sports/athletics",
          tint: "individual",
        },
        {
          name: "Gymnastics",
          line: "Levels and apparatus",
          href: "/sports/gymnastics",
          tint: "youth",
        },
        {
          name: "Any other sport",
          line: "The universal profile, from day one",
          href: "/sports",
          tint: "community",
        },
      ],
    },
    {
      _type: "roleVisibility",
      _key: "privacy",
      tone: "night",
      eyebrow: "Yours to see",
      title: "Seen by the people who help you",
      titleMark: "help",
      lede: "Your card is for you, your guardians and your coaches. Nobody else, and nobody is ever ranked.",
      points: [
        {
          title: "Children are never ranked",
          body: "No public leaderboards and no league tables of players.",
        },
        {
          title: "A guardian stays in the loop",
          body: "Under-13s are added and managed by a guardian, who sees what the athlete sees.",
        },
        {
          title: "The Assistant is for adults",
          body: "Adult athletes can use it once they agree. Under-18 athletes never see it.",
        },
        {
          title: "Wearable data needs a yes",
          body: "Footbar data for football reaches the card only with guardian consent, and only after your coach approves it.",
        },
      ],
      link: { label: "How Academorix protects children", href: "/safety" },
      rows: [
        {
          who: "You",
          body: "Your card, goals, notes and record.",
          chip: "Full view",
          level: "full",
          avatar: "/shots/roles/avatars/zayd.svg",
        },
        {
          who: "Your guardians",
          body: "Everything you see, so they can help. For under-13s they run the account.",
          chip: "Same view",
          level: "shared",
          avatar: "/shots/roles/avatars/fatima.svg",
        },
        {
          who: "Your coaches",
          body: "The card and goals of athletes in their own squads, and only those.",
          chip: "Their squads",
          level: "limited",
          photo: "img-038",
        },
        {
          who: "Other players",
          body: "Never. Cards are not shown to other athletes, and nobody is ranked.",
          chip: "No view",
          level: "none",
        },
      ],
      caption:
        "Official photos with the verified mark are for staff. Athletes and families keep a drawn avatar.",
    },
    {
      _type: "roleChecklist",
      _key: "checklist",
      eyebrow: "Everything for athletes",
      title: "What you get with an athlete account",
      lede: "Each feature lives on its own page. This is how an athlete sees them, with what comes next marked.",
      groups: [
        {
          title: "Your card",
          items: [
            { text: "One card layout for your sport" },
            { text: "Tiers and a holo finish as you grow" },
            { text: "Flip the card for the detail" },
            { text: "Overall rating against your age group" },
            { text: "Share your card as an image" },
            { text: "Last term's card stays as it was" },
          ],
        },
        {
          title: "Assessments and goals",
          items: [
            { text: "Test grids with norms and personal bests" },
            { text: "A coach's note on every assessment" },
            { text: "Goals you set and goals you agree with your coach" },
            { text: "Attendance and assessment goals that fill in by themselves" },
            { text: "Nudges that only praise" },
            { text: "Suggestions from tests and wearables, approved by your coach first" },
            { text: "Self and peer assessment", status: "coming" },
          ],
        },
        {
          title: "Your week",
          items: [
            { text: "Training, matches and results in one calendar" },
            { text: "Calendar feeds for your phone" },
            { text: "Match call-ups with the away venue and meeting point" },
            { text: "Reply going or can't make it, when your guardian allows" },
            { text: "Reminders before every session" },
            { text: "English, Arabic (right to left) and Russian" },
          ],
        },
        {
          title: "Recognition",
          items: [
            { text: "Awards and certificates on your record" },
            { text: "Gradings and promotions: belts and stripes" },
            { text: "Pathways with levels and reviews" },
            { text: "Football wearables with guardian consent (Footbar)" },
            { text: "Medals, badges and a trophy shelf", status: "coming" },
            { text: "A public certificate check", status: "coming" },
            { text: "Video review of your matches", status: "coming" },
            { text: "Media day portraits", status: "coming" },
          ],
        },
        {
          title: "Privacy and accounts",
          items: [
            { text: "Your card is seen by you, your guardians and your coaches" },
            { text: "Children are never ranked: no leaderboards" },
            { text: "Under-13s are managed by a guardian" },
            { text: "The Assistant is for adult athletes who agree to it" },
            {
              text: "Medical details open only to the people who need them, and every look is logged",
            },
            { text: "Export your data or delete your account" },
          ],
        },
      ],
    },
    {
      _type: "solutionSteps",
      _key: "steps",
      tone: "muted",
      eyebrow: "Getting started",
      title: "Three steps to your card",
      items: [
        {
          title: "Your academy turns it on",
          body: "Athlete accounts are an academy choice. Ask yours, or send them this page.",
        },
        {
          title: "A guardian sets you up, or you accept your invite",
          body: "Under-13s are added by a guardian. Older athletes get an invite.",
        },
        {
          title: "Open the app, see your card",
          body: "Your card, your goals and your week are waiting. Reply to the next session.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      eyebrow: "Athlete questions",
      title: "Asked in the changing room",
      structuredData: true,
      items: [
        {
          q: "How do I get an account?",
          a: "Your academy turns on athlete accounts. Under-13s are added by a guardian, who can see everything the athlete sees.",
        },
        {
          q: "Can other players see my rating?",
          a: "No. Your card is visible to you, your guardians and your coaches. There are no public rankings of children.",
        },
        {
          q: "Can I reply to sessions myself?",
          a: "Yes, if your guardian allows it. Your coach sees your reply straight away.",
        },
        {
          q: "What if I disagree with a score?",
          a: "Talk to your coach. Scores are their judgement from the session, and they can add a note explaining it.",
        },
        {
          q: "Can I use the Assistant?",
          a: "Only if you are 18 or over and you agree to it. Athletes under 18 never see the Assistant.",
        },
        {
          q: "What does it cost me?",
          a: "Nothing. Athlete accounts are free for athletes; your academy chooses whether to turn them on.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    {
      _type: "cta",
      _key: "cta",
      eyebrow: "Athletes",
      title: "Want a card of your own?",
      body: "Ask your academy to turn on athlete accounts, or send them this page.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: "Send this page to your academy", href: SEND_PAGE_HREF },
    },
  ],
};

/* ─── Schools (board LandOrgSchools) ─────────────────────────────────────────────────────── */

const SCHOOLS: SolutionDoc = {
  _type: "solution",
  _id: "solution.schools",
  slug: "schools",
  kind: "organisation",
  title: "Schools",
  pictogram: "programme-academic",
  summary: "Term timetables, invoices to the school.",
  seo: {
    title: "Academorix for schools and school sport providers",
    description:
      "Deliver school sport on the school's terms: timetables that follow the term and its breaks, family-paid clubs in the app, and every coach on site checked.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For schools",
      title: "School sport, on the school's terms",
      titleMark: "school's terms",
      body: "Clubs that ignore half-term and a bursar chasing parents for payments. For providers who coach in schools, and schools that run their own programmes: sessions follow the term and its breaks, families pay for clubs in the app, and every coach on site is checked.",
      ctas: [
        { label: "Visit the trust centre", href: "/trust", variant: "secondary" },
        { label: "How schools buy Academorix", href: "#buy", variant: "tertiary" },
      ],
      art: {
        width: 660,
        height: 560,
        panel: "secondary",
        layers: [
          layer(
            "schools-week",
            "The week calendar for all branches: sessions by day and venue, with a pitch clash marked on Friday.",
            { top: 36, start: 24, width: 600 },
          ),
          layer(
            "schools-lift-invoice",
            "An invoice to the school for after-school volleyball, term 2: 19 sessions with 4 skipped for the mid-term break, due on 30 November. Coming",
            { bottom: 22, end: 28, width: 340, lift: true },
          ),
        ],
      },
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "why-it-fits",
      eyebrow: "What changes",
      title: "Fewer emails to the bursar",
      titleMark: "bursar",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Coaches turn up on a staff training day because nobody updated the rota.",
          outcome:
            "Sessions follow the term dates; breaks and closures are skipped when the term is set.",
        },
        {
          pain: "Families pay for after-school clubs by bank transfer, and someone matches names.",
          outcome:
            "Families pay by card, Apple Pay or Google Pay in the app, and every payment has a receipt.",
        },
        {
          pain: "A coach's check expired last month and nobody noticed.",
          outcome:
            "Reminders before a check expires, and a coach with a lapsed check can't be assigned.",
        },
        {
          pain: "The school asks who attended, and the answer is a photo of a paper register.",
          outcome: "Registers are taken in the app, and attendance reports are ready to export.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Top three jobs",
      title: "What school programmes run on Academorix",
      counter: COUNTER,
      items: [
        {
          title: "Plan the term timetable",
          body: "Set the term and its breaks once. Weekly PE, swimming and after-school clubs repeat through the term and skip mid-term breaks and closure days.",
          bullets: [
            "Year groups and classes as teams",
            "A clash with another booking of the hall or pool is flagged",
            "Families of club members see the timetable in the app",
          ],
          shot: shot(
            "schools-term",
            "The term builder lists the dates it will create: 19 sessions, 4 skipped for the mid-term break, 1 blocked by a pitch hire, and 2 warnings",
            "Weekly sessions skip the breaks you set. The preview list is coming.",
          ),
        },
        {
          title: "Bill the families, and soon the school",
          body: "After-school clubs are paid by families in the app, with VAT on every invoice. Billing curriculum sessions to the school on its own terms is on the way.",
          bullets: [
            "Card, Apple Pay and Google Pay, paid to your own account",
            "One paying guardian per child; the other sees it read-only",
            "School invoices with a purchase order number",
          ],
          bulletStatus: [
            { text: "School invoices with a purchase order number", status: "coming" },
          ],
          shot: shot(
            "schools-invoice",
            "A family invoice: Swim Level 2 for November, a sibling discount, VAT at 5% and a total of AED 450.00, payable by card in the family app",
            "Family-paid clubs today. Invoices to the school, with its purchase order, are coming.",
          ),
          shotWidth: 600,
        },
        {
          title: "Only checked coaches on site",
          body: "Record each coach's background check, coaching licence and first aid with their expiry dates. A missing or expired one blocks assignment to classes and sessions.",
          bullets: [
            "Reminders before each credential expires",
            "Only the last 4 characters of a reference are kept",
            "Each coach sees only the schools and classes they deliver",
          ],
          shot: shot(
            "schools-credentials",
            "Staff credentials in the console: 14 staff, 11 verified, 2 expiring and 3 not verified, with each person's background check, coaching licence, first aid and safeguarding training, and who can't be assigned",
            "A lapsed check blocks the coach from being assigned to a class.",
          ),
        },
      ],
    },
    {
      _type: "roleProcurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Procurement notes",
      title: "What schools usually ask for",
      items: [
        {
          icon: "calendar",
          title: "Monthly or yearly",
          body: `Pay monthly, or once a year and pay for ${ANNUAL_MONTHS_CHARGED} months. ${ENTERPRISE.name} is a ${ENTERPRISE_TERM}-month contract that can start with your school year.`,
        },
        {
          icon: "receipt",
          title: "One invoice from us",
          body: `The organisation that subscribes gets one invoice from us for all its sites, in ${ACADEMY_PLAN_CURRENCY}. No VAT is charged on Academorix prices.`,
        },
        {
          icon: "persons",
          title: "Multi-coach delivery",
          body: `Unlimited staff logins on ${UNLIMITED_STAFF}. Each coach sees only the schools and classes they deliver.`,
        },
        {
          icon: "shield",
          title: "Safeguarding checks",
          body: "Record each coach's background check, qualifications and expiry dates. Expired checks block assignment.",
        },
        {
          icon: "lock",
          title: "Data protection",
          body: "Pupil data stays minimal: first name, class and medical notes where needed. Access is logged, and personal data is stored in the UAE.",
        },
        {
          icon: "file",
          title: "Supplier paperwork",
          body: "We complete supplier forms and security questionnaires during onboarding, and sign a data processing agreement.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "The school's term dates and breaks",
          "Classes or year groups taking part",
          "The bursar's billing contact and purchase order process",
          "Coach checks and qualifications",
        ],
      },
      plans: {
        heading: "Plans school programmes choose",
        items: [
          {
            name: BUSINESS.name,
            capacity: staffCapacity(BUSINESS),
            price: price(BUSINESS),
            term: "a month",
          },
          {
            name: ENTERPRISE.name,
            capacity: academyCapacity(ENTERPRISE),
            price: price(ENTERPRISE),
            term: `a month, ${ENTERPRISE_TERM} months`,
          },
        ],
        note: `No VAT charged. ${ACADEMY_PLANS.starter.name} and ${ACADEMY_PLANS.pro.name} suit a single school club.`,
        link: { label: "See pricing", href: "/pricing" },
      },
    },
    {
      _type: "roleList",
      _key: "start",
      anchor: "getting-started",
      eyebrow: "Getting started",
      title: "From first call to first club",
      body: "Start with a walk-through on your own term dates. We set up the school once, with its terms, breaks and venues, and your coaches and families join from there.",
      points: [
        "Book a demo and bring your term dates",
        "Set up terms, breaks and venues once",
        "Invite your coaches, with their checks on file",
        "Invite families to join their child's club",
      ],
    },
    {
      _type: "roleIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Card payments",
          icon: "card",
          status: "live",
          body: "Families pay for after-school clubs by card, through Academorix Pay with Stripe.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "For family-paid clubs, on phones and in the browser.",
        },
        {
          name: "Calendar sync",
          icon: "calendar",
          status: "live",
          body: "Families add their child's sessions to their own calendar, and changes follow.",
        },
        {
          name: "Spreadsheet import",
          icon: "file",
          status: "live",
          body: "Bring classes, pupils and guardians across from a spreadsheet during onboarding.",
        },
        {
          name: "English, Arabic and Russian",
          icon: "globe",
          status: "live",
          body: "For multilingual schools and families, right to left included.",
        },
        {
          name: "Accounting apps",
          icon: "receipt",
          status: "coming",
          body: "Invoices and payments sent to your accounting software, through the Apps catalogue.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "School questions",
      title: "Asked by heads and bursars",
      structuredData: true,
      items: [
        {
          q: "Can families pay for some sessions and the school for others?",
          a: "Families pay for after-school clubs in the app today. Billing curriculum sessions to the school, with its purchase order, is coming. Until then, the school can be invoiced outside Academorix.",
        },
        {
          q: "Do pupils need accounts?",
          a: "No. Coaches can run registers from class lists. Families only get accounts if you offer family-paid clubs.",
        },
        {
          q: "Can the school see attendance?",
          a: "Attendance reports are ready to export for the school. A school contact can also be given read-only access to their own timetable and registers.",
        },
        {
          q: "We coach in several schools with different term dates.",
          a: "Each school keeps its own terms and breaks, and each coach sees only the schools and classes they deliver.",
        },
        {
          q: "Where is pupil data stored?",
          a: "Personal data is stored in the UAE. The one exception is Academorix AI: when an academy turns it on, AI requests are processed in the EU or the US.",
        },
        {
          q: "Do you hold any certifications?",
          a: "Not yet. We publish what we do today on our trust pages and will say so clearly when that changes.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Schools",
      "Bring your school programmes together",
      "We'll set up one school's term with you in a demo.",
    ),
  ],
};

/* ─── The other organisation pages: the schools template with their own words ───────────── */

/** A wide earlier picture standing alone in a row (a fragment of a screen). */
const part = (name: ShotName, alt: string, caption: string) => shot(name, alt, caption);

const SPORTS_ACADEMIES: SolutionDoc = {
  _type: "solution",
  _id: "solution.sports-academies",
  slug: "sports-academies",
  kind: "organisation",
  title: "Sports academies",
  pictogram: "programme-elite",
  summary: "Multi-branch pathways from U6 to elite.",
  seo: {
    title: "Academorix for sports academies",
    description:
      "Run a multi-branch sports academy: one view of every branch, a player pathway from foundation to elite, and trials that turn into paid enrolments.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For sports academies",
      title: "One academy, every branch",
      titleMark: "every branch",
      body: "Each branch running its own spreadsheet with its own prices. Branches keep their own week while the academy keeps one set of prices, policies and books, and players move up a pathway you define, with every step on their record.",
      ctas: [
        { label: "See pricing", href: "/pricing", variant: "secondary" },
        { label: "How academies sign up", href: "#buy", variant: "tertiary" },
      ],
      art: scene("img-004"),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "why-it-fits",
      eyebrow: "What changes",
      title: "Grow without losing grip",
      titleMark: "grip",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Each branch runs its own spreadsheet with its own prices.",
          outcome: "One academy set-up with branch-level schedules and shared pricing rules.",
        },
        {
          pain: "Promotions to the next age group are decided in a car park.",
          outcome: "A pathway with levels and reviews, recorded on the athlete's history.",
        },
        {
          pain: "Trial requests arrive by phone, form and DM, and half are never followed up.",
          outcome: "Every trial in one list, from request to attended to enrolled and paid.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Top three jobs",
      title: "What academies run on Academorix",
      counter: COUNTER,
      items: [
        {
          title: "See every branch at once",
          body: "Athletes, attendance and money collected, side by side for each branch, or filtered to one.",
          bullets: [
            "Branch managers see their branch; owners see all",
            "Venues, pitches, courts and pools per branch",
            "Transfers between branches keep the athlete's history",
          ],
          shot: part(
            "mockup-multi-branch",
            "Three branches compared by athletes, attendance and money collected this month",
            "Every branch side by side, or one at a time.",
          ),
          shotWidth: 544,
        },
        {
          title: "Run a player pathway",
          body: "Define stages from foundation to elite, with age bands and the criteria to move up. Head coaches review each promotion.",
          bullets: [
            "Stages and age bands you define",
            "Promotion reviews with the assessment history",
            "Families see the next step, not a ranking",
          ],
          shot: part(
            "mockup-pathway",
            "A pathway with four stages from foundation to elite squad, with the athletes in each",
            "Stages you define, from foundation to elite.",
          ),
          shotWidth: 544,
        },
        {
          title: "Turn trials into members",
          body: "Trial requests from your website land in one list. Book them into a session, record how it went and send an offer.",
          bullets: [
            "Trial slots in real sessions, within capacity",
            "Offers link straight to registration and payment",
            "See where families drop off",
          ],
          shot: part(
            "mockup-trials-funnel",
            "Trials from requests to attended, offered and enrolled",
            "From the first request to a paid place.",
          ),
          shotWidth: 544,
        },
      ],
    },
    {
      _type: "roleProcurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How academies sign up",
      items: [
        {
          icon: "briefcase",
          title: "One subscription, all branches",
          body: "The academy holds the subscription. Branches are added inside it, so there's one contract and one invoice from us.",
        },
        {
          icon: "card",
          title: "Your own Stripe account",
          body: "Family payments go to your academy's Stripe account. You can route payouts per branch if they bank separately.",
        },
        {
          icon: "persons",
          title: "Guided onboarding",
          body: "We import families, athletes and groups from your spreadsheets and set up your first branch with you.",
        },
        {
          icon: "shield",
          title: "Safeguarding built in",
          body: "Safe pickup, consent, medical cards and safeguarding cases are in every plan, and guardians can see who opened their child's record.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "A list of branches and venues",
          "Your groups, age bands and prices",
          "A family and athlete export",
          "Who should have which access",
        ],
        note: "Plans differ by size only: athletes, branches and staff logins. No VAT charged.",
        link: { label: "See pricing", href: "/pricing" },
      },
    },
    {
      _type: "roleList",
      _key: "start",
      anchor: "getting-started",
      eyebrow: "Getting started",
      title: "From first call to every branch",
      body: "Start with a walk-through on your own branches. We set up the academy once, with its branches, venues and prices, and each branch's staff and families join from there.",
      points: [
        "Book a demo and bring your branch list",
        "Set up branches, venues and prices once",
        "Invite your staff, each to their own branch and teams",
        "Invite families and open trials from your website",
      ],
    },
    {
      _type: "roleIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Invoices, memberships and one-off fees paid by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Through Stripe, in the family app.",
        },
        {
          name: "NFC wristbands and QR passes",
          icon: "qr",
          status: "live",
          body: "Fast check-in at busy branches.",
        },
        {
          name: "English, Arabic and Russian",
          icon: "globe",
          status: "live",
          body: "Every app in three languages, right to left included.",
        },
        {
          name: "Website registration link",
          icon: "code",
          status: "live",
          body: "A public link for your website: families send registration requests straight to your list.",
        },
        {
          name: "Accounting export",
          icon: "file",
          status: "live",
          body: "Revenue and arrears reports exported as CSV for your accountant.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Academy questions",
      title: "Asked by academy directors",
      structuredData: true,
      items: [
        {
          q: "Can each branch have different prices?",
          a: "Yes. Prices can be shared across the academy or set per branch, and reports show both.",
        },
        {
          q: "Can a branch manager see other branches?",
          a: "Only if you give them access. By default staff see the branch and squads they work with.",
        },
        {
          q: "Do you support more than one sport?",
          a: "Yes. Each sport keeps its own progress card and terminology. If sport is your whole business, see the multi-sport centres page too.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Sports academies",
      "Put every branch in one place",
      "We'll walk through your branches, pathway and trials in a demo.",
    ),
  ],
};

const CLUBS: SolutionDoc = {
  _type: "solution",
  _id: "solution.clubs",
  slug: "clubs",
  kind: "organisation",
  title: "Clubs",
  pictogram: "programme-team",
  summary: "Squads, fixtures and memberships.",
  seo: {
    title: "Academorix for sports clubs",
    description:
      "Run a club's squads and fixtures, collect season memberships and give volunteer team managers exactly the access they need.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For clubs",
      title: "Matchday, sorted by Thursday",
      titleMark: "Thursday",
      body: "Who's available asked in a chat on Friday night, and a treasurer chasing transfers for weeks. Availability for every fixture, season memberships that renew themselves and team managers who can run their squad without seeing the club's books.",
      ctas: [
        { label: "See pricing", href: "/pricing", variant: "secondary" },
        { label: "How clubs sign up", href: "#buy", variant: "tertiary" },
      ],
      art: scene("img-032"),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "why-it-fits",
      eyebrow: "What changes",
      title: "Volunteers, not admins",
      titleMark: "Volunteers",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Team managers ask 'who's available?' in a chat on Friday night.",
          outcome:
            "Families mark availability for each fixture; the squad picks itself from the list.",
        },
        {
          pain: "Membership renewals mean a treasurer chasing bank transfers for weeks.",
          outcome: "Members renew and pay online, and the treasurer sees who hasn't.",
        },
        {
          pain: "A volunteer needs the whole club spreadsheet to message one team.",
          outcome: "Volunteers see their own team only, with safeguarding checks recorded.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Top three jobs",
      title: "What clubs run on Academorix",
      counter: COUNTER,
      items: [
        {
          title: "Run squads and fixtures",
          body: "Home and away fixtures for every team, with availability from families and the meet time sent once the squad is picked.",
          bullets: [
            "Availability per fixture: available, out, no reply",
            "Kit, meet time and venue sent to the picked squad",
            "Results and minutes recorded after the match",
          ],
          shot: part(
            "mockup-squads-fixtures",
            "Fixtures for the weekend: three teams with available, out and no-reply counts",
            "Availability for every fixture, team by team.",
          ),
          shotWidth: 544,
        },
        {
          title: "Collect season memberships",
          body: "Player, social and family memberships, each with a season price. Renewals open on the date you set and members pay online.",
          bullets: [
            "Membership types with their own prices",
            "Renewal reminders to members who haven't renewed",
            "Family add-ons for siblings",
          ],
          shot: part(
            "mockup-club-membership",
            "Season renewals: 214 of 260 renewed, three membership types and a reminder action",
            "Renewals that open on the date you set.",
          ),
          shotWidth: 544,
        },
        {
          title: "Give volunteers the right access",
          body: "Team managers get the app with their squad, fixtures and a way to message their families. Payments and medical notes stay with the club.",
          bullets: [
            "Access limited to their team",
            "Safeguarding check status recorded per volunteer",
            "Access ends when the season does",
          ],
          shot: shot(
            "mockup-team-managers",
            "The team manager's app: what the volunteer can and can't see, with a verified safeguarding check",
          ),
          art: phoneCard(
            "mockup-team-managers",
            "The team manager's app: what the volunteer can and can't see, with a verified safeguarding check",
            "A volunteer sees their own team, and nothing more.",
          ),
        },
      ],
    },
    {
      _type: "roleProcurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How clubs sign up",
      items: [
        {
          icon: "briefcase",
          title: "Priced for the club",
          body: "One subscription for the club, sized by its athletes. Volunteers and families don't add seats.",
        },
        {
          icon: "receipt",
          title: "The treasurer's view",
          body: "Membership income, outstanding renewals and payouts in one place, ready for the annual meeting.",
        },
        {
          icon: "shield",
          title: "Volunteer checks",
          body: "Record each volunteer's safeguarding check and expiry date. Access can be withheld until it's valid.",
        },
        {
          icon: "calendar",
          title: "Season-shaped set-up",
          body: "Start at pre-season: we import last season's members and teams so renewals can open straight away.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "Last season's member list",
          "Teams and their managers",
          "Membership types and prices",
          "The club's Stripe account, or we'll help you open one",
        ],
      },
    },
    {
      _type: "roleList",
      _key: "start",
      anchor: "getting-started",
      eyebrow: "Getting started",
      title: "From first call to first fixture",
      body: "Start with a walk-through on your own teams. We bring last season across, set up memberships and fixtures, and your volunteers and families join from there.",
      points: [
        "Book a demo and bring last season's member list",
        "Set up teams, memberships and prices once",
        "Invite team managers, with their checks on file",
        "Open renewals and invite families",
      ],
    },
    {
      _type: "roleIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Season memberships and match fees paid online.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Quick renewals from the family app.",
        },
        {
          name: "QR passes",
          icon: "qr",
          status: "live",
          body: "Members' passes checked at the clubhouse or gate.",
        },
        {
          name: "English, Arabic and Russian",
          icon: "globe",
          status: "live",
          body: "Multilingual clubs, multilingual apps.",
        },
        {
          name: "Calendar feeds",
          icon: "calendar",
          status: "live",
          body: "Subscribe to a team's fixtures in any calendar app.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Club questions",
      title: "Asked by club committees",
      structuredData: true,
      items: [
        {
          q: "Do volunteers need to pay for an account?",
          a: "No. Volunteers, families and athletes use the apps for free. The club's subscription covers them.",
        },
        {
          q: "Can adults and juniors be in the same club?",
          a: "Yes. Adult members manage their own accounts; juniors are managed by guardians.",
        },
        {
          q: "What happens at the end of the season?",
          a: "Teams and results are archived with the season. Members roll over to renewal, and volunteer access ends unless you extend it.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Clubs",
      "Give your committee its weekends back",
      "See fixtures, renewals and volunteer access set up for your club.",
    ),
  ],
};

const SWIM_SCHOOLS: SolutionDoc = {
  _type: "solution",
  _id: "solution.swim-schools",
  slug: "swim-schools",
  kind: "organisation",
  title: "Swim schools",
  pictogram: "programme-aquatic",
  summary: "Lanes, sets, personal bests and levels.",
  seo: {
    title: "Academorix for swim schools",
    description:
      "Run a swim school: lanes and sets by level, personal best times from every gala and level badges families can follow.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For swim schools",
      title: "Every lane, every level, every PB",
      titleMark: "every PB",
      body: "A laminated lane plan that's wrong by week three. Plan the pool by lane and level, record times from every gala, and sign off skills so families see the next badge coming.",
      ctas: [
        { label: "See swimming", href: "/sports/swimming", variant: "secondary" },
        { label: "How swim schools sign up", href: "#buy", variant: "tertiary" },
      ],
      art: scene("img-009"),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "why-it-fits",
      eyebrow: "What changes",
      title: "Out of the spreadsheet, into the pool",
      titleMark: "pool",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "The lane plan is a laminated sheet that's wrong by week three.",
          outcome:
            "Lanes, levels and teacher ratios planned in the console, with the set for each lane.",
        },
        {
          pain: "Gala times are typed from a results PDF, if at all.",
          outcome: "Times recorded per swimmer and event, with personal bests flagged.",
        },
        {
          pain: "Families ask 'when will she move up?' every week.",
          outcome:
            "Skills are signed off in the app, so families see exactly what's left for the next level.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Top three jobs",
      title: "What swim schools run on Academorix",
      counter: COUNTER,
      items: [
        {
          title: "Plan lanes and sets",
          body: "Assign each lane a level and a teacher, keep within your ratios and write the set for the squad lanes.",
          bullets: [
            "Pools, lanes and lengths per venue",
            "Capacity per lane by level",
            "Sets shared with the teachers on poolside",
          ],
          shot: part(
            "mockup-lane-sets",
            "A pool plan: four lanes by level with swimmer counts and a written set for lane 4",
            "Every lane with its level, its teacher and its set.",
          ),
          shotWidth: 544,
        },
        {
          title: "Track times and personal bests",
          body: "Record times from club nights and galas. Personal bests are flagged, and swimmers see their season's progress in each event.",
          bullets: [
            "Events by stroke and distance",
            "Personal bests and changes against the last swim",
            "A season chart per event",
          ],
          shot: shot(
            "mockup-pb-times",
            "The family app's times from a club gala: three events, two marked as personal bests, and a season chart",
          ),
          art: phoneCard(
            "mockup-pb-times",
            "The family app's times from a club gala: three events, two marked as personal bests, and a season chart",
            "Every gala time, with the personal bests marked.",
          ),
        },
        {
          title: "Award levels and badges",
          body: "Each level has its skills. Teachers sign them off in the app; when the last one is done, the swimmer is ready to move up.",
          bullets: [
            "Your own levels, or a national scheme's names",
            "Sign-off per skill, with the date and teacher",
            "Families see what's next",
          ],
          shot: shot(
            "mockup-level-badges",
            "The family app's level screen: three of four level 3 skills signed off and a level track",
          ),
          art: phoneCard(
            "mockup-level-badges",
            "The family app's level screen: three of four level 3 skills signed off and a level track",
            "Families see what's left before the next level.",
          ),
        },
      ],
    },
    {
      _type: "roleProcurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How swim schools sign up",
      items: [
        {
          icon: "pin",
          title: "Pools you hire",
          body: "Set up venues you own or hire by the hour. Pool time you don't use isn't scheduled.",
        },
        {
          icon: "calendar",
          title: "Term blocks or rolling",
          body: "Sell lessons in term blocks, or as a rolling monthly membership. Both can run side by side.",
        },
        {
          icon: "persons",
          title: "Teachers and assistants",
          body: "Teachers, assistants and lifeguards each have a role, with qualification expiry dates recorded.",
        },
        {
          icon: "heartPulse",
          title: "Medical notes on poolside",
          body: "Relevant notes, like asthma or epilepsy, are shown to the swimmer's teachers while they are on duty, and only to them.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "Pools, lanes and times you use",
          "Your levels and their skills",
          "Teacher ratios per level",
          "Swimmer and family export",
        ],
      },
    },
    {
      _type: "roleList",
      _key: "start",
      anchor: "getting-started",
      eyebrow: "Getting started",
      title: "From first call to first lesson",
      body: "Start with a walk-through on your own pool and levels. We set up your venues, lanes and levels once, and your teachers and families join from there.",
      points: [
        "Book a demo and bring your levels and timetable",
        "Set up pools, lanes and levels once",
        "Invite your teachers, with their qualifications on file",
        "Invite families to follow their swimmer's level",
      ],
    },
    {
      _type: "roleIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Term blocks and monthly memberships paid by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "Swimmers' families pay term blocks with a tap, through Stripe.",
        },
        {
          name: "NFC wristbands",
          icon: "qr",
          status: "live",
          body: "Waterproof check-in at the pool door.",
        },
        {
          name: "English, Arabic and Russian",
          icon: "globe",
          status: "live",
          body: "Every app in three languages, right to left included.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Swim school questions",
      title: "Asked on poolside",
      structuredData: true,
      items: [
        {
          q: "Can we use a national learn-to-swim scheme's levels?",
          a: "You can name levels and skills to match the scheme you teach. We don't claim endorsement by any scheme.",
        },
        {
          q: "Can teachers use the app with wet hands?",
          a: "Registers and sign-offs are big-target taps, and the app works offline for pools with poor signal.",
        },
        {
          q: "Do make-up lessons work?",
          a: "Yes. A missed lesson can become wallet credit or a make-up slot in another class with space.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Swim schools",
      "Plan your pool in the console",
      "Bring your levels and timetable; we'll set up a lane plan in the demo.",
    ),
  ],
};

const MULTI_SPORT_CENTRES: SolutionDoc = {
  _type: "solution",
  _id: "solution.multi-sport-centres",
  slug: "multi-sport-centres",
  kind: "organisation",
  title: "Multi-sport centres",
  pictogram: "programme-community",
  summary: "Every programme, one family account.",
  seo: {
    title: "Academorix for multi-sport centres",
    description:
      "Run football, swimming, tennis and martial arts under one roof: per-sport programmes, shared venues without clashes and one bill per family.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For multi-sport centres",
      title: "Many sports, one front desk",
      titleMark: "one front desk",
      body: "Five sports, five spreadsheets and two of them booked into the same hall. Each sport keeps its own levels, cards and coaches; the centre shares venues without double-booking, and families see one account and one bill.",
      ctas: [
        { label: "Browse sports", href: "/sports", variant: "secondary" },
        { label: "How centres sign up", href: "#buy", variant: "tertiary" },
      ],
      art: scene("img-020"),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "why-it-fits",
      eyebrow: "What changes",
      title: "One centre, not five businesses",
      titleMark: "One centre",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Each sport uses different software, or none.",
          outcome: "Every sport in one console, each with its own terms and progress card.",
        },
        {
          pain: "Two sports booked the same hall because nobody could see both diaries.",
          outcome: "One venue calendar across sports, with clashes flagged before they happen.",
        },
        {
          pain: "A family with three children gets three bills and three logins.",
          outcome: "One account, one bill, and a sibling discount applied by rule.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Top three jobs",
      title: "What multi-sport centres run on Academorix",
      counter: COUNTER,
      items: [
        {
          title: "Run a programme per sport",
          body: "Football, swimming, tennis and karate each get their own groups, levels and progress card, managed by that sport's head coach.",
          bullets: [
            "Sport-specific cards: ratings, times, ladders, belts",
            "Head coach per sport",
            "Centre-wide reports across all of them",
          ],
          shot: part(
            "mockup-sport-programmes",
            "Programmes grouped by four sports, with their groups and card types",
            "Each sport with its own groups and its own card.",
          ),
          shotWidth: 544,
        },
        {
          title: "Share venues without clashes",
          body: "Halls, pools and courts on one calendar. When a session would overlap another sport's booking, you see it and move it.",
          bullets: [
            "Venue calendar by hour",
            "Clash warnings with suggested alternatives",
            "Private hire alongside programmes",
          ],
          shot: part(
            "mockup-venue-clash",
            "Wednesday's venue calendar with sessions by hour and one clash flagged",
            "One calendar for every hall, pool and court.",
          ),
          shotWidth: 544,
        },
        {
          title: "Bill families once",
          body: "Children in different sports appear on one family bill. Sibling and multi-sport discounts apply by rule, not by hand.",
          bullets: [
            "One family, one payment",
            "Discount rules across sports",
            "Each sport's revenue still reported separately",
          ],
          shot: shot(
            "mockup-family-bundle",
            "The family app's bill for three children in three sports, with a sibling discount and one total",
          ),
          art: phoneCard(
            "mockup-family-bundle",
            "The family app's bill for three children in three sports, with a sibling discount and one total",
            "Three children, three sports, one bill.",
          ),
        },
      ],
    },
    {
      _type: "roleProcurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How centres sign up",
      items: [
        {
          icon: "briefcase",
          title: "One subscription for the centre",
          body: "All sports under one plan. Adding a sport doesn't add a contract.",
        },
        {
          icon: "chart",
          title: "Revenue by sport",
          body: "Reports split income by sport and venue, so each programme's lead sees their numbers.",
        },
        {
          icon: "pin",
          title: "Venues set up once",
          body: "Halls, pools and courts are shared resources that every sport books from.",
        },
        {
          icon: "persons",
          title: "Staff across sports",
          body: "Coaches who teach two sports have one account and see both schedules.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "Your sports and their programmes",
          "Halls, pools and courts you book",
          "Prices and family discount rules",
          "A family and athlete export",
        ],
      },
    },
    {
      _type: "roleList",
      _key: "start",
      anchor: "getting-started",
      eyebrow: "Getting started",
      title: "From first call to every sport",
      body: "Start with a walk-through on two of your sports and a shared venue. We set up your venues and programmes once, and each sport's coaches and families join from there.",
      points: [
        "Book a demo and bring your timetable",
        "Set up venues and each sport's programme once",
        "Invite each sport's head coach and coaches",
        "Invite families to one account for every child",
      ],
    },
    {
      _type: "roleIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "One family bill across sports, paid by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "One tap pays for every child's sport, through Stripe.",
        },
        {
          name: "NFC wristbands and QR passes",
          icon: "qr",
          status: "live",
          body: "One pass for every sport at the front desk.",
        },
        {
          name: "English, Arabic and Russian",
          icon: "globe",
          status: "live",
          body: "Every app in three languages, right to left included.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Centre questions",
      title: "Asked by centre managers",
      structuredData: true,
      items: [
        {
          q: "Can each sport have its own term dates?",
          a: "Yes. Swimming can run rolling monthly while football runs in terms, in the same centre.",
        },
        {
          q: "Which sports have their own progress card?",
          a: "Every built-in sport has its own card: ratings for team sports, times for swimming and athletics, ladders for tennis and padel, belts for karate and levels for gymnastics. Any other sport uses the universal profile.",
        },
        {
          q: "Can a coach work across sports?",
          a: "Yes. One account shows every sport they coach, with access to each set separately.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Multi-sport centres",
      "Bring every sport under one roof",
      "We'll set up two of your sports and a shared venue in the demo.",
    ),
  ],
};

const GYMS: SolutionDoc = {
  _type: "solution",
  _id: "solution.gyms-and-activity-centres",
  slug: "gyms-and-activity-centres",
  kind: "organisation",
  title: "Gyms and activity centres",
  pictogram: "programme-individual",
  summary: "Classes, capacity and passes.",
  seo: {
    title: "Academorix for gyms and activity centres",
    description:
      "Run kids' and family classes: a bookable timetable, capacity and waitlists that fill themselves, and memberships and class passes checked at the door.",
  },
  sections: [
    {
      _type: "roleHero",
      _key: "hero",
      eyebrow: "For gyms and activity centres",
      title: "Full classes, happy door staff",
      titleMark: "Full classes",
      body: "Classes marked full while three children don't turn up, and a punch card at the door. Families book classes from the app, waitlists fill cancelled places on their own, and passes are checked with a tap at the door.",
      ctas: [
        { label: "See pricing", href: "/pricing", variant: "secondary" },
        { label: "How centres sign up", href: "#buy", variant: "tertiary" },
      ],
      art: scene("img-024"),
    },
    {
      _type: "painOutcome",
      _key: "pain",
      anchor: "why-it-fits",
      eyebrow: "What changes",
      title: "No more empty spots in full classes",
      titleMark: "full classes",
      beforeLabel: "Today",
      afterLabel: "With Academorix",
      pairs: [
        {
          pain: "Classes are 'full' but three children don't turn up.",
          outcome:
            "Cancellations free the place and the first family on the waitlist gets an offer.",
        },
        {
          pain: "Front desk checks a paper list and a punch card.",
          outcome: "A QR pass or wristband tap shows the membership and classes left.",
        },
        {
          pain: "Ratios are guessed on the day.",
          outcome: "Capacity is set from the coach ratio, and bookings stop when it's reached.",
        },
      ],
    },
    {
      _type: "jobTour",
      _key: "jobs",
      anchor: "what-you-use",
      tone: "muted",
      eyebrow: "Top three jobs",
      title: "What gyms and activity centres run on Academorix",
      counter: COUNTER,
      items: [
        {
          title: "Publish a bookable timetable",
          body: "Families see today's classes with places left and book in one tap. Full classes offer the waitlist instead.",
          bullets: [
            "Recurring classes by day and time",
            "Age limits on each class",
            "Booking windows you control",
          ],
          shot: shot(
            "mockup-class-timetable",
            "The family app's class timetable for Wednesday: four classes with book buttons and a waitlist",
          ),
          art: phoneCard(
            "mockup-class-timetable",
            "The family app's class timetable for Wednesday: four classes with book buttons and a waitlist",
            "Places left on every class, booked in one tap.",
          ),
        },
        {
          title: "Keep classes full and safe",
          body: "Capacity follows the number of coaches and the ratio for the age group. When someone cancels, the waitlist is offered the place.",
          bullets: [
            "Ratios per age group",
            "Offers with a time limit to accept",
            "No overbooking, ever",
          ],
          shot: part(
            "mockup-capacity-waitlist",
            "A class with 12 of 12 places filled, a ratio of one to six and a three-person waitlist",
            "Full means full, and a cancelled place goes to the waitlist.",
          ),
          shotWidth: 544,
        },
        {
          title: "Sell memberships and passes",
          body: "Monthly unlimited, class packs or drop-ins. Passes are checked at the door and count down by themselves.",
          bullets: [
            "Memberships, packs and drop-ins",
            "Expiry dates and pause rules",
            "QR passes and NFC wristbands",
          ],
          shot: shot(
            "mockup-passes",
            "The family app's pass: a class pack with four classes left and a QR code for the door",
          ),
          art: phoneCard(
            "mockup-passes",
            "The family app's pass: a class pack with four classes left and a QR code for the door",
            "A pass that counts down at the door.",
          ),
        },
      ],
    },
    {
      _type: "roleProcurement",
      _key: "buy",
      anchor: "buy",
      tone: "muted",
      eyebrow: "Buying Academorix",
      title: "How centres sign up",
      items: [
        {
          icon: "briefcase",
          title: "Monthly, no long contract",
          body: "A monthly plan sized by your athletes, with no long contract.",
        },
        {
          icon: "tag",
          title: "Your products, your prices",
          body: "Memberships, packs and drop-ins are set up with your prices, taxes and expiry rules.",
        },
        {
          icon: "qr",
          title: "Door hardware",
          body: "Use a phone or tablet to scan QR passes, or NFC wristbands for faster check-in.",
        },
        {
          icon: "shield",
          title: "Waivers and consent",
          body: "Families accept your terms and waivers when they sign up, and you can see who has.",
        },
      ],
      checklist: {
        heading: "Have these ready",
        items: [
          "Your class timetable",
          "Ratios per age group",
          "Memberships, packs and their prices",
          "A member and family export",
        ],
      },
    },
    {
      _type: "roleList",
      _key: "start",
      anchor: "getting-started",
      eyebrow: "Getting started",
      title: "From first call to first class",
      body: "Start with a walk-through on your own timetable. We set up your classes, capacity and passes once, and your coaches and families join from there.",
      points: [
        "Book a demo and bring your timetable",
        "Set up classes, ratios and passes once",
        "Invite your coaches and door staff",
        "Open booking to families in the app",
      ],
    },
    {
      _type: "roleIntegrations",
      _key: "integrations",
      eyebrow: "Integrations",
      title: "Works with",
      items: [
        {
          name: "Stripe card payments",
          icon: "card",
          status: "live",
          body: "Memberships renew and packs are bought by card.",
        },
        {
          name: "Apple Pay and Google Pay",
          icon: "wallet",
          status: "live",
          body: "One-tap purchases in the family app.",
        },
        {
          name: "NFC wristbands and QR passes",
          icon: "qr",
          status: "live",
          body: "Check-in at the door with a tap or a scan.",
        },
        {
          name: "English, Arabic and Russian",
          icon: "globe",
          status: "live",
          body: "Every app in three languages, right to left included.",
        },
      ],
    },
    {
      _type: "roleQuestions",
      _key: "faq",
      anchor: "questions",
      tone: "muted",
      eyebrow: "Centre questions",
      title: "Asked at the front desk",
      structuredData: true,
      items: [
        {
          q: "Can adults book too?",
          a: "Yes. Adults manage their own accounts, and guardians book for their children from the same app.",
        },
        {
          q: "What happens when a pass runs out?",
          a: "The family is told before it runs out and can buy another in the app. At the door, the scan shows it has expired.",
        },
        {
          q: "Can members pause their membership?",
          a: "Yes, within the pause rules you set, such as a maximum number of weeks per year.",
        },
      ],
    },
    { _type: "roleNext", _key: "next" },
    closing(
      "Gyms and activity centres",
      "Fill every class",
      "See your timetable, waitlists and passes set up in a demo.",
    ),
  ],
};

export const DOCS: AnyDoc[] = [
  SOLUTIONS_INDEX,
  ACADEMY_OWNERS,
  COACHES,
  FRONT_DESK,
  MEDICAL_STAFF,
  FAMILIES,
  ATHLETES,
  SPORTS_ACADEMIES,
  CLUBS,
  SCHOOLS,
  SWIM_SCHOOLS,
  MULTI_SPORT_CENTRES,
  GYMS,
];
