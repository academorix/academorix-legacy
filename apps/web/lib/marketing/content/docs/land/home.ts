/**
 * Documents of the "home" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `page.home` replaces the earlier home (`../pages.ts`). Every earlier section is kept, restyled
 * and brought up to the boards (LandHomeRich P1 to P5); the boards add the platform's parts, the
 * solution grids, the apps, the plans and Academorix Oversight. Prices, allowances, the trial and
 * the sport count come from `@academorix/domain`, never typed.
 */
import { ACADEMY_PLANS, REGISTRY_SPORTS, TRIAL_DAYS, TRIAL_PLAN } from "@academorix/domain";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type {
  AnyDoc,
  HomeAppsSection,
  HomePricingSection,
  PageDoc,
  ProductShot,
  Section,
} from "../../schema";
import { SPORTS_FAQ_ANSWER } from "../../sport-counts";

/** The console's host, as the v18 boards draw it. */
const URL = "app.academorix.com";
const TRIAL_PLAN_NAME = ACADEMY_PLANS[TRIAL_PLAN].name;
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/** A console screen in a browser window. */
const browser = (
  name: string,
  width: number,
  height: number,
  alt: string,
  caption?: string,
  status?: ProductShot["status"],
): ProductShot => ({
  frame: "browser",
  src: `/shots/home/${name}.webp`,
  width,
  height,
  url: URL,
  alt,
  ...(caption ? { caption } : {}),
  ...(status ? { status } : {}),
});

/** A fragment captured with its own stage panel (canvas v18). */
const stage = (
  name: string,
  width: number,
  height: number,
  alt: string,
  caption?: string,
): ProductShot => ({
  frame: "stage",
  src: `/shots/home/${name}.webp`,
  width,
  height,
  alt,
  ...(caption ? { caption } : {}),
});

/** The front-desk station on a tablet. */
const tablet = (
  name: string,
  width: number,
  height: number,
  alt: string,
  caption?: string,
): ProductShot => ({
  frame: "tablet",
  src: `/shots/home/${name}.webp`,
  width,
  height,
  alt,
  ...(caption ? { caption } : {}),
});

/** One part of a screen, cropped. */
const detail = (
  name: string,
  width: number,
  height: number,
  alt: string,
  caption?: string,
): ProductShot => ({
  frame: "detail",
  src: `/shots/home/${name}.webp`,
  width,
  height,
  alt,
  ...(caption ? { caption } : {}),
});

/** An app screen in a phone. */
const phone = (
  name: string,
  width: number,
  height: number,
  alt: string,
  caption?: string,
): ProductShot => ({
  frame: "phone",
  src: `/shots/home/${name}.webp`,
  width,
  height,
  alt,
  ...(caption ? { caption } : {}),
});

/** The people with their own screens (the facts strip counts them). */
const ROLES_WITH_SCREENS = [
  "owner",
  "admin",
  "coach",
  "front desk",
  "finance",
  "medical",
  "family",
  "athlete",
] as const;

const PRICING: HomePricingSection = {
  _type: "homePricing",
  _key: "pricing",
  anchor: "pricing",
  eyebrow: "Pricing",
  title: "Try it free, then grow into it",
  titleMark: "grow into it",
  lede: `Four plans, sized by athletes, branches and staff, and a ${TRIAL_DAYS}-day free trial with every ${TRIAL_PLAN_NAME} feature. Guardian safety and the coach, family and athlete apps are in every plan.`,
  link: { label: "See pricing and compare plans", href: "/pricing" },
  labels: {
    athletes: "Athletes",
    staff: "Staff logins",
    aiCredits: "AI credits a month",
    perMonth: "a month",
    from: "from",
    mostPopular: "Most popular",
    unlimited: "Unlimited",
  },
  notes: [
    { text: "Child safety is never counted or capped on any plan", icon: "shield" },
    {
      text: "Nothing stops mid-month: you are warned at 80% and 100% of an allowance",
      icon: "bell",
    },
    {
      text: "Plan prices are before VAT. The fees your families see always include VAT",
      icon: "receipt",
    },
  ],
};

const APPS: HomeAppsSection = {
  _type: "homeApps",
  _key: "app",
  anchor: "app",
  tone: "muted",
  eyebrow: "The apps",
  title: "One app in every pocket, the console on every desk",
  lede: "Coaches, families and athletes share one app, and it opens on what matters to each of them. Anyone who is both a coach and a guardian switches in one tap. The academy runs from the console.",
  platforms: [
    {
      title: "The Academorix app",
      body: "iPhone and Android, for coaches, families and athletes. The store listings open with the first release.",
      icon: "phone",
    },
    {
      title: "The console",
      body: "In any browser, for owners, admins, front desk, finance and medical staff.",
      icon: "console",
    },
    {
      title: "The desktop app",
      body: "The console for Mac and Windows, with label printing for the front desk.",
      icon: "console",
      status: "beta",
    },
  ],
  shots: [
    phone(
      "app-coach-register",
      602,
      1338,
      "A coach marks the U12 Girls register on a phone: Present, Late, Absent or Excused for each athlete, saved as they go",
      "Coach: the next session, replies and the register.",
    ),
    phone(
      "app-family-card",
      602,
      1356,
      "The family app opens a child's new player card from their coach, with the week, payments and family in the tab bar. The child's name is hidden here.",
      "Family: every child's week, their card and every invoice.",
    ),
  ],
  link: { label: "Download the apps", href: "/download" },
};

const SECTIONS: Section[] = [
  {
    _type: "personaHero",
    _key: "hero",
    eyebrow: "The operating system for sports academies",
    title: "Every sport. One academy.",
    titleMark: "One",
    body: "Schedules, squads, attendance, progress, safe pickup and payments, for football pitches and swimming pools, dojos and courts, across every branch. One console for the people who run the academy, one app for everyone around it.",
    ctas: [
      { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      { label: TRIAL_LABEL, href: START_TRIAL_HREF, variant: "secondary" },
      { label: "Explore the platform", href: "/features", variant: "tertiary" },
    ],
    note: "The trial needs no card.",
    personasLabel: "See it as",
    personas: [
      {
        key: "owner",
        label: "Owner",
        headline: "The whole academy on one screen",
        points: [
          "Every branch's sessions, athletes and capacity",
          "Collected, due and overdue in one ledger",
          "Ratio and credential alerts before they bite",
        ],
        phone: "owner",
        console: "overview",
        href: "/solutions/academy-owners",
        linkLabel: "Academorix for academy owners",
        shot: browser(
          "persona-owner",
          1424,
          872,
          "The owner's overview in the console: athletes, attendance, money collected and overdue, staff cover gaps and safety counts for the term",
          "The owner's overview: the term, the money and the safety counts on one page.",
        ),
      },
      {
        key: "coach",
        label: "Coach",
        headline: "Run the session, not the admin",
        points: [
          "Today's sessions and who's actually coming",
          "The register in a few taps, even offline",
          "Assess players on their sport's own card",
        ],
        phone: "coach",
        console: "schedule",
        href: "/solutions/coaches",
        linkLabel: "Academorix for coaches",
        shot: browser(
          "persona-coach",
          1200,
          752,
          "The coach's Home in the console: today's three sessions with the register to open, what needs the coach, the two teams they coach and the Assistant. Children's names are hidden here.",
          "A coach's day: sessions, replies, registers and plans, for their teams only.",
        ),
      },
      {
        key: "frontDesk",
        label: "Front desk",
        headline: "A calm desk at the busiest hour",
        points: [
          "Who is arriving, and check-in by name, phone or pass",
          "Walk-ins booked and visitors signed in at the counter",
          "Pickup checked against the family's own list",
        ],
        phone: "owner",
        console: "schedule",
        href: "/solutions/front-desk",
        linkLabel: "Academorix for front desk",
        shot: browser(
          "persona-front-desk",
          1200,
          736,
          "The front desk home for Noor at Downtown Sports Park: live figures, the Assistant, check-in by name, phone or pass, three things that need the desk and who is arriving now",
          "The desk at 16:18: who is arriving, what needs the desk, and check-in by name, phone or pass.",
        ),
      },
      {
        key: "medical",
        label: "Medical",
        headline: "Health records, kept close",
        points: [
          "Profiles, clearances, injuries and return to play in one place",
          "Coaches get the status they need to pick a team, never a diagnosis",
          "Every read is logged, and families can see who opened what",
        ],
        phone: "owner",
        console: "overview",
        href: "/solutions/medical-staff",
        linkLabel: "Academorix for medical staff",
        shot: browser(
          "persona-medical",
          1200,
          752,
          "Medical and clearances in the console for medical staff: 3 injured, 2 cleared to return, 4 clearances expired and 9 with none on file, and a list of athletes with their status and the note coaches see. Names are hidden here.",
          "The medical list: status, clearance and the note coaches see.",
        ),
      },
      {
        key: "parent",
        label: "Family",
        headline: "Every child, one calm app",
        points: [
          "All your children's weeks together",
          "Reply going or not going in one tap",
          "Pay invoices and see every receipt",
        ],
        phone: "family",
        console: "finance",
        href: "/solutions/families",
        linkLabel: "Academorix for families",
        shot: phone(
          "persona-family",
          602,
          1338,
          "The family app's week for two children: football and karate sessions from Monday to Sunday, each with the child, the place and the reply, and one still waiting for an answer. Children's names are hidden here.",
          "Every child's week in one list, whatever they play.",
        ),
      },
      {
        key: "athlete",
        label: "Athlete",
        headline: "Your card, your progress",
        points: [
          "A card shaped by your sport",
          "Attendance streaks and gradings",
          "What to work on next, from your coach",
        ],
        phone: "athlete",
        console: "progress",
        href: "/solutions/athletes",
        linkLabel: "Academorix for athletes",
        shot: detail(
          "persona-athlete",
          680,
          518,
          "A football player card: Gold tier, overall 76 against the U12 age group, six ratings",
          "Every athlete gets a card, rated against their age group.",
        ),
      },
    ],
  },
  {
    _type: "facts",
    _key: "facts",
    title: "Academorix at a glance",
    items: [
      {
        value: String(REGISTRY_SPORTS.length),
        label:
          "sports built in, each with its own words and card, plus a universal profile for any other",
      },
      {
        value: String(ROLES_WITH_SCREENS.length),
        label:
          "roles with their own screens: owner, admin, coach, front desk, finance, medical, family and athlete",
      },
      { value: "4", label: "access layers: academy, branch, team, person" },
      { value: "2", label: "languages, English and Arabic, with right to left" },
    ],
  },
  {
    // Empty until a club gives written permission: logos render only with
    // `permissionConfirmed` ticked in Sanity. No club names or logos are assumed.
    _type: "trustLogos",
    _key: "logos",
    eyebrow: "Academies on Academorix",
  },
  {
    _type: "moduleGrid",
    _key: "platform",
    anchor: "platform",
    tone: "muted",
    eyebrow: "The platform",
    title: "Everything an academy runs",
    titleMark: "runs",
    lede: "Nine parts of one system that share one record of every child, family and session. Each person sees the parts their role needs, and nothing is typed twice.",
    link: { label: "See the whole platform", href: "/features" },
    items: [
      {
        module: "schedule",
        title: "Schedule and attendance",
        body: "Timetables for every branch, replies from families, the register on the coach's phone even with no signal, and check-in at the desk or by pass.",
        icon: "calendar",
        who: ["owner", "coach", "frontDesk", "family"],
        shot: browser(
          "mod-schedule",
          624,
          266,
          "The week calendar for all branches: sessions by day and venue, a pitch clash marked on Friday, and the selected session with its replies and a fix for the clash",
        ),
        href: "/product/schedule",
        linkLabel: "Schedule and attendance tour",
      },
      {
        module: "front-desk",
        title: "Registrations and front desk",
        body: "Trials, registrations and waitlists in one queue. A desk home for check-in, visitors and pickup at the busiest hour.",
        icon: "briefcase",
        who: ["admin", "frontDesk", "family"],
        shot: browser(
          "mod-front-desk",
          624,
          266,
          "The front desk home for Noor at Downtown Sports Park: live figures, the Assistant, check-in by name, phone or pass, three things that need the desk and who is arriving now",
        ),
        href: "/product/front-desk",
        linkLabel: "Front desk tour",
      },
      {
        module: "coaching",
        title: "Player development and Coach Studio",
        body: "A player card shaped by each sport, assessments against the age group, and drills and session plans drawn once in Coach Studio.",
        icon: "medal",
        who: ["coach", "athlete", "family"],
        shot: detail(
          "mod-coaching",
          624,
          338,
          "Coach Studio's set builder for swimming: Tuesday aerobic set for Swim Level 2 in a 25 m pool, with warm-up, cool-down, an AI draft main set of 8×100 free on 1:45, totals by zone and lanes",
        ),
        href: "/product/coaching",
        linkLabel: "Coaching tour",
      },
      {
        module: "safety",
        title: "Safety and medical",
        body: "Pickup codes, consent, a medical card only the coach on duty can open, incidents, emergency alerts and safeguarding cases.",
        icon: "shield",
        who: ["medical", "coach", "family"],
        shot: detail(
          "mod-safety",
          624,
          306,
          "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting. Children's names are hidden here.",
        ),
        href: "/product/safety",
        linkLabel: "Safety tour",
      },
      {
        module: "money",
        title: "Money and payroll",
        body: "Memberships, invoices and card payments in one ledger, refunds with a reason, and payroll with bank details masked.",
        icon: "card",
        who: ["owner", "finance", "family"],
        shot: browser(
          "mod-money",
          624,
          266,
          "The November pay run: steps from draft to paid, gross and net pay, and payslips with bank accounts and labour numbers masked to the last four digits",
        ),
        href: "/product/money",
        linkLabel: "Money tour",
      },
      {
        module: "community",
        title: "Messages and community",
        body: "Messages with a guardian copied on every staff thread with a child, announcements, and a community feed with moderation.",
        icon: "comments",
        who: ["coach", "family", "athlete"],
        shot: detail(
          "mod-community",
          624,
          338,
          "Community feed: a coach's post about the U12 Girls skills block with three photos shown as plain tiles here, and a post by an athlete under 18 held for approval",
        ),
        href: "/product/families",
        linkLabel: "Families tour",
      },
      {
        module: "marketing",
        title: "Marketing and websites",
        body: "Campaigns only to adults who said yes, a consent ledger, and website numbers without cookies.",
        icon: "megaphone",
        who: ["owner", "admin"],
        shot: browser(
          "mod-marketing",
          624,
          266,
          "The Campaigns page in the console: five campaigns with their state, channels, audience and results, and the month's text message allowance",
        ),
        href: "/product/marketing",
        linkLabel: "Marketing tour",
        comingNote: "Academy websites",
      },
      {
        module: "ai",
        title: "Academorix AI",
        body: "Answers that show their sources, and drafts a person confirms. Off until an owner switches it on.",
        icon: "bulb",
        who: ["owner", "coach", "family"],
        shot: browser(
          "mod-ai",
          624,
          266,
          "The Assistant panel beside the Athletes list: it answers which U12 Girls families have not paid, with their names hidden here, and waits for approval before sending 3 reminders",
        ),
        href: "/ai",
        linkLabel: "AI tour",
        status: "beta",
      },
      {
        module: "apps",
        title: "Apps",
        body: "Payments with Stripe, text messages, accounting and wearables connect today. One catalogue, priced once, is on its way.",
        icon: "layers",
        who: ["owner", "finance"],
        shot: browser(
          "mod-apps",
          624,
          266,
          "The Apps catalogue in the console: the academy's apps with their providers and status, and the Run the money category with Payments, Accounting and Payroll",
          undefined,
          "coming",
        ),
        href: "/product/apps",
        linkLabel: "Apps tour",
      },
    ],
  },
  {
    _type: "solutionIndex",
    _key: "roles",
    anchor: "roles",
    eyebrow: "Who it's for",
    title: "Built for everyone on the team",
    titleMark: "everyone",
    lede: "Each person gets their own screens and sees only what their role allows. Find yours, or find the kind of organisation you run.",
    kind: "role",
    large: true,
    exploreLabel: "Explore",
    label: "By role",
    cards: [
      {
        slug: "academy-owners",
        line: "Every branch, every invoice, one console",
        linkLabel: "For academy owners",
      },
      { slug: "coaches", line: "Run the session, not the admin", linkLabel: "For coaches" },
      {
        slug: "front-desk",
        line: "Check-in, visitors and pickup at the busiest hour",
        linkLabel: "For front desk",
      },
      {
        slug: "medical-staff",
        line: "Health records only the right people open",
        linkLabel: "For medical staff",
      },
      { slug: "families", line: "Every child, one calm app", linkLabel: "For families" },
      { slug: "athletes", line: "Your card, your progress, your goals", linkLabel: "For athletes" },
    ],
  },
  {
    _type: "solutionIndex",
    _key: "organisations",
    anchor: "organisations",
    title: "By organisation",
    kind: "organisation",
    compact: true,
    exploreLabel: "Explore",
    cards: [
      {
        slug: "sports-academies",
        line: "Multi-branch pathways from U6 to elite",
        linkLabel: "For sports academies",
      },
      { slug: "clubs", line: "Squads, fixtures and memberships", linkLabel: "For clubs" },
      {
        slug: "schools",
        line: "Term timetables, invoices to the school",
        linkLabel: "For schools",
      },
      {
        slug: "swim-schools",
        line: "Lanes, sets, best times and levels",
        linkLabel: "For swim schools",
      },
      {
        slug: "multi-sport-centres",
        line: "Every programme, one family account",
        linkLabel: "For multi-sport centres",
      },
      {
        slug: "gyms-and-activity-centres",
        line: "Classes, capacity and passes",
        linkLabel: "For gyms and activity centres",
      },
      {
        slug: "academy-groups",
        line: "Several academies under one organisation",
        linkLabel: "For academy groups",
      },
      {
        slug: "sports-authorities",
        line: "Licences, coaches and inspections across an area",
        linkLabel: "For sports authorities",
        status: "beta",
      },
    ],
  },
  {
    _type: "sportSwitcher",
    _key: "sports",
    anchor: "sports",
    tone: "muted",
    eyebrow: "Every sport, its own card",
    title: "Switch sport, watch the card change",
    lede: "One player card, driven by the sport registry. The brand stays; the sport changes the pattern, the pictogram and the words. Any sport we have not coded yet runs on the universal profile from day one.",
    sports: [...REGISTRY_SPORTS, "generic"],
    link: { label: "Explore every sport", href: "/sports" },
    cards: [
      {
        sport: "football",
        label: "Football",
        shot: detail(
          "card-football",
          512,
          438,
          "A football player card: Gold tier, midfielder on the right foot, overall 76 against the U12 age group, with six ratings. The child's name is hidden here.",
          "Football gets a rating card, swimming a lane card with times, karate a belt card.",
        ),
      },
      {
        sport: "handball",
        label: "Handball",
        shot: detail(
          "card-handball",
          512,
          436,
          "A handball rating card: Gold tier, centre back with the right hand, overall 76 against the U16 age group, with five ratings. The child's name is hidden here.",
          "Handball gets a rating card with throwing, passing and defence.",
        ),
      },
      {
        sport: "basketball",
        label: "Basketball",
        shot: detail(
          "card-basketball",
          512,
          590,
          "A basketball stat line card: Silver tier, point guard, overall 70 against the U14 age group over 9 games, with five ratings and points, rebounds, assists and shooting per game. The child's name is hidden here.",
          "Basketball gets a stat line from every game.",
        ),
      },
      {
        sport: "volleyball",
        label: "Volleyball",
        shot: detail(
          "card-volleyball",
          512,
          436,
          "A volleyball rating card: Silver tier, setter, overall 70 against the U14 age group, with six ratings. The child's name is hidden here.",
          "Volleyball gets a rating card from serve to block.",
        ),
      },
      {
        sport: "tennis",
        label: "Tennis",
        shot: detail(
          "card-tennis",
          512,
          438,
          "A tennis ladder card: Silver tier, right-handed, overall 71 against the U14 age group, third of 12 on the ladder, with five ratings. The child's name is hidden here.",
          "Tennis gets a ladder card with a place on the club ladder.",
        ),
      },
      {
        sport: "padel",
        label: "Padel",
        shot: detail(
          "card-padel",
          512,
          436,
          "A padel ladder card: Silver tier, right side, overall 69 against the U16 age group, second of 10 on the ladder, with five ratings. The child's name is hidden here.",
          "Padel gets a ladder card with play off the walls.",
        ),
      },
      {
        sport: "swimming",
        label: "Swimming",
        shot: detail(
          "card-swimming",
          512,
          514,
          "A swimming card of personal bests in freestyle, backstroke, breaststroke and butterfly over 50 metres, one with no time yet. The child's name is hidden here.",
          "Swimming gets a lane card with personal bests.",
        ),
      },
      {
        sport: "athletics",
        label: "Athletics",
        shot: detail(
          "card-athletics",
          512,
          512,
          "An athletics card of best marks in sprints: 100 m, 200 m, a 400 m with no time yet, and the long jump. The child's name is hidden here.",
          "Athletics gets best marks for every event.",
        ),
      },
      {
        sport: "gymnastics",
        label: "Gymnastics",
        shot: detail(
          "card-gymnastics",
          512,
          512,
          "A gymnastics level card: level 4 artistic, with skills passed towards level 5 on floor, vault, bars and beam. The child's name is hidden here.",
          "Gymnastics gets a level card, skill by skill.",
        ),
      },
      {
        sport: "karate",
        label: "Karate",
        shot: detail(
          "card-karate",
          512,
          314,
          "A karate belt card: Silver tier, orange belt with 2 of 3 stripes, with kihon and kata rated and kumite not assessed. The child's name is hidden here.",
          "Karate gets a belt card with stripes and gradings.",
        ),
      },
      {
        sport: "generic",
        label: "Any other sport",
        note: "Any other sport runs on the universal profile from day one: attendance, sessions, goals and a coach's notes, in your sport's own words.",
      },
    ],
  },
  {
    _type: "safetyHighlight",
    _key: "safety-highlight",
    anchor: "safety",
    tone: "night",
    eyebrow: "Guardian safety",
    title: "Families know the moment training ends",
    titleMark: "the moment",
    lede: "Academorix tells guardians who collected their child, and when. Safety that runs on its own, without adding a single job for your coaches.",
    pickup: {
      childName: "Lina",
      by: "Dad",
      time: "18:32",
      method: "QR scanned by Coach Dana",
    },
    stages: ["Arrived", "Training", "Collected"],
    points: [
      {
        icon: "qr",
        title: "Pickup by code",
        body: "Nobody leaves with a child unless a guardian named them.",
      },
      {
        icon: "eye",
        title: "An access log for guardians",
        body: "Families see which staff opened their child's record.",
      },
      {
        icon: "persons",
        title: "Ratios checked before kick-off",
        body: "Short-staffed sessions are stopped before they start.",
      },
    ],
    note: "In every plan. Child safety is never counted against an allowance or locked.",
    link: { label: "Explore guardian safety", href: "/safety" },
    shot: phone(
      "safety-pickup",
      602,
      1058,
      "The family app shows a one-time pickup code for the person collecting, with the time it expires. The child's name is hidden here.",
      "Families send a one-time code to whoever collects. It works once.",
    ),
  },
  {
    _type: "dayTimeline",
    _key: "day",
    eyebrow: "A day at the academy",
    title: "From sign-up to receipt, one thread",
    titleMark: "one thread",
    lede: "Follow one child through one day. Every step is recorded once and shown to the right people, and nobody types anything twice.",
    steps: [
      {
        key: "registration",
        time: "09:12",
        title: "Registration",
        who: "Guardian · app",
        body: "A guardian registers their child for U10 Swim. Photo and medical consent are recorded with the registration, not in a separate form.",
        pictogram: "guardian",
      },
      {
        key: "session",
        time: "15:00",
        title: "Session reminder",
        who: "Coach · app",
        body: "Families get one reminder and reply going or not going. The coach sees the count before picking the squad.",
        pictogram: "session",
      },
      {
        key: "attendance",
        time: "17:05",
        title: "Attendance",
        who: "Coach · offline",
        body: "The register is taken at the poolside with no signal and syncs later. Late and excused are recorded, not guessed.",
        pictogram: "attendance",
      },
      {
        key: "progress",
        time: "17:50",
        title: "Progress",
        who: "Coach · console",
        body: "The assessment lands on the sport's own card, rated against what the age group should do.",
        pictogram: "athlete",
      },
      {
        key: "full-time",
        time: "19:40",
        title: "Full time",
        who: "Family · app",
        body: "Families who follow the team get the score at full time. A guardian sees their own child's goals, never another child's.",
        pictogram: "message",
      },
      {
        key: "payment",
        time: "21:14",
        title: "Payment",
        who: "Payer · app",
        body: "The term invoice is paid by card. Both guardians see the receipt; only the payer is charged.",
        pictogram: "payment",
      },
    ],
  },
  {
    _type: "academyCharts",
    _key: "insight",
    tone: "muted",
    eyebrow: "See the academy",
    title: "Know who turns up and who owes what",
    lede: "Attendance by week, and money collected against billed by month. The console turns the week's records into charts an owner reads in seconds, and the Assistant can explain any number on them.",
    note: "Sample records from Elite Sports Academy. Your console shows your own.",
    shot: detail(
      "academy-charts",
      1282,
      1156,
      "Two widgets from the owner's overview: collected against billed by month, and the attendance rate by week for 12 weeks",
    ),
    link: { label: "See reports", href: "/solutions/academy-owners" },
  },
  {
    _type: "aiTeaser",
    _key: "ai-teaser",
    eyebrow: "Academorix Intelligence",
    badge: "Beta",
    status: "On every plan",
    title: "An assistant for everyone at the academy",
    titleMark: "everyone",
    summary: "Your records in, explainable suggestions out, and a person makes every call.",
    assistants: [
      { name: "Coaches", line: "A brief before every session", icon: "clock" },
      { name: "Owners", line: "Answers in plain language", icon: "chart" },
      { name: "Athletes 18 and over", line: "One thing to work on next", icon: "target" },
      { name: "Families", line: "A weekly summary in their language", icon: "mail" },
    ],
    promises: [
      { text: "Every answer shows where it came from", icon: "book" },
      { text: "Anything it would send or change is a draft you confirm", icon: "checklist" },
      {
        text: "Only for a child whose guardian said yes, never for athletes under 18",
        icon: "shield",
      },
    ],
    link: { label: "Explore Academorix AI", href: "/ai" },
  },
  {
    _type: "comparison",
    _key: "compare",
    tone: "muted",
    eyebrow: "Why switch",
    title: "Academorix vs the usual toolkit",
    lede: "Most academies run on spreadsheets and group chats, or on gym software built for memberships rather than athletes.",
    columns: [
      { key: "academorix", label: "Academorix", highlight: true },
      { key: "diy", label: "Spreadsheets and WhatsApp" },
      { key: "gym", label: "Generic gym software" },
    ],
    rows: [
      { feature: "Sport-specific progress cards", values: ["yes", "no", "no"] },
      { feature: "Squads, fixtures and RSVP together", values: ["yes", "partial", "partial"] },
      {
        feature: "Attendance register that works offline",
        values: ["yes", { text: "Paper" }, "no"],
      },
      { feature: "Safe pickup with one-time codes", values: ["yes", "no", "no"] },
      { feature: "Families see who viewed their child's data", values: ["yes", "no", "no"] },
      { feature: "Guardian copied on every coach message", values: ["yes", "no", "no"] },
      { feature: "One account for several children", values: ["yes", "no", "partial"] },
      { feature: "Card payments with automatic reminders", values: ["yes", "no", "yes"] },
      { feature: "Branches with scoped staff access", values: ["yes", "no", "partial"] },
      { feature: "Arabic, right to left", values: ["yes", "partial", "partial"] },
    ],
    note: "Based on typical setups. Individual products vary; ask us to compare against yours in a demo.",
  },
  {
    _type: "rtlDemo",
    _key: "rtl",
    eyebrow: "English and العربية",
    title: "Right to left, done properly",
    lede: "Arabic isn't a layer bolted on at the end. Layout, navigation and numbers mirror correctly, and each family reads the app in the language they choose.",
    points: [
      "The whole layout mirrors: tabs, cards, progress bars and arrows",
      "Each family chooses their language; the academy doesn't have to",
      "Times and amounts stay readable in both directions",
    ],
    shot: detail(
      "rtl-athletes",
      1282,
      468,
      "The Athletes list in the console in Arabic, right to left: names, teams, attendance and status",
      "Every screen works in Arabic, right to left.",
    ),
  },
  APPS,
  PRICING,
  {
    _type: "productBand",
    _key: "oversight",
    anchor: "oversight",
    tone: "night",
    eyebrow: "For sports authorities",
    title: "Academorix Oversight",
    titleMark: "Oversight",
    body: "For a ministry, a sports council, a federation or a school group: licences, qualified coaches, inspections and standards across your area, read from the evidence academies already keep. It shows numbers and academies, never a child.",
    badges: [
      { label: "Beta", kind: "beta" },
      { label: "By invitation", kind: "invitation" },
    ],
    points: [
      {
        title: "Licences and standards",
        body: "Which academies meet your standards, and which licences expire this month.",
        icon: "checklist",
      },
      {
        title: "Coaches and credentials",
        body: "Registered coaches with valid checks, licences and first aid, counted per academy.",
        icon: "persons",
      },
      {
        title: "Inspections",
        body: "Visits planned and findings recorded on a tablet, even offline, with no child in a photo.",
        icon: "file",
      },
    ],
    cta: { label: "Request an invitation", href: "/contact?topic=oversight" },
    link: { label: "How Oversight works", href: "/solutions/sports-authorities" },
  },
  {
    _type: "faq",
    _key: "faq",
    tone: "muted",
    eyebrow: "Questions",
    title: "Before you book a demo",
    structuredData: true,
    items: [
      {
        q: "What is Academorix?",
        a: "The operating system for sports academies: scheduling, attendance, registrations, player development, safety, payments and messages in one platform. A mobile app for coaches, families and athletes, and a console for owners and staff.",
      },
      {
        q: "Which sports does it support?",
        // Counted from the registry and the sport pages (`../../sport-counts.ts`), never typed.
        a: SPORTS_FAQ_ANSWER,
      },
      {
        q: "Who is it for?",
        a: "Everyone at the academy. Owners, admins, front desk, finance and medical staff work in the console; coaches, families and athletes use the app. Each person sees only what their role allows.",
      },
      {
        q: "How is children's data protected?",
        a: "Access is scoped to each person's role, medical details are shown only to the right staff, families can see who viewed their child's data, and child data stays out of product analytics. Personal data is stored in the UAE; AI processing in the EU or US is the one exception. The Trust centre has the detail.",
      },
      {
        q: "Can we move over from spreadsheets?",
        a: "Yes. We help you import squads, athletes and guardians, and families are invited to the app by email or phone.",
      },
      {
        q: "Does it work for several branches?",
        a: "Yes. Branches, divisions and teams form one tree; each person sees the part of it their role allows.",
      },
    ],
  },
  {
    _type: "cta",
    _key: "cta",
    title: "Bring your whole academy with you",
    body: `Start a ${TRIAL_DAYS}-day free trial with every ${TRIAL_PLAN_NAME} feature and no card, or see Academorix with your own sports, branches and squads in a 30-minute demo.`,
    primary: { label: "Book a demo", href: DEMO_HREF },
    secondary: { label: TRIAL_LABEL, href: START_TRIAL_HREF },
  },
];

const HOME: PageDoc = {
  _type: "page",
  _id: "page.home",
  slug: "home",
  path: "/",
  title: "Home",
  seo: {
    title: "Academorix: the operating system for sports academies",
    description:
      "Schedules, squads, attendance, progress, safeguarding and payments for every sport. One app for coaches, families and athletes, and a console for the people who run the academy.",
  },
  sections: SECTIONS,
};

export const DOCS: AnyDoc[] = [HOME];
