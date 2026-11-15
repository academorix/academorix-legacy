/**
 * Documents of the "home" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `page.home` replaces the earlier home (`../pages.ts`). Every earlier section is kept, restyled
 * and brought up to the canvas v22 boards: LandHomeRich P1 to P5 (the page), LandHomeP1 and
 * LandHomePhoneP1 with LandHeroScenes (the hero's six scenes), LandPlayerCardHolo (the player
 * card, replacing the sport switcher) and LandPersonasRich (who it's for, replacing "By role").
 * Prices, allowances, the trial, the sport and language counts come from code, never typed.
 *
 * Shots are captured from the v22 boards (`scripts/land-shot.mjs`) into `public/shots/home/`:
 * the scenes from LandHeroScenes and the four Shot* boards, the persona screens from
 * LandPersonasRich, the rest from LandHomeRichP1.
 */
import { ACADEMY_PLANS, REGISTRY_SPORTS, TRIAL_DAYS, TRIAL_PLAN } from "@academorix/domain";

import { LOCALES } from "../../../../i18n/locale";
import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type {
  AnyDoc,
  HomeAppsSection,
  HomePricingSection,
  HoloCardData,
  PageDoc,
  PersonaCardsSection,
  PlayerCardHoloSection,
  ProductShot,
  Section,
} from "../../schema";
import { SPORTS_FAQ_ANSWER } from "../../sport-counts";

/** The console's host, as the boards draw it. */
const URL = "app.academorix.com";
const TRIAL_PLAN_NAME = ACADEMY_PLANS[TRIAL_PLAN].name;
const TRIAL_LABEL = `Start ${TRIAL_DAYS}-day free trial`;

/** Frame, size, theme and address of each captured shot, as the capture tool printed them. */
const SHOTS = {
  // the hero's six scenes (LandHeroScenes, ShotSessionPlanCard, ShotStationCheckIn,
  // ShotMedicalCardPhone, ShotPickupCodeCard)
  "scene-owner": { frame: "browser", width: 1600, height: 980, theme: "dark", url: URL },
  "scene-session-plan": { frame: "phone", width: 1170, height: 2532, theme: "dark" },
  "scene-station": { frame: "tablet", width: 1600, height: 1112, theme: "dark" },
  "scene-medical": { frame: "phone", width: 1170, height: 2532, theme: "dark" },
  "scene-pickup": { frame: "phone", width: 1170, height: 2532, theme: "dark" },
  "scene-athlete": { frame: "phone", width: 729, height: 1572, theme: "dark" },
  // the platform (LandHomeRichP1)
  "mod-schedule": { frame: "browser", width: 936, height: 399, theme: "dark", url: URL },
  "mod-front-desk": { frame: "browser", width: 936, height: 399, theme: "dark", url: URL },
  "mod-coaching": { frame: "stage", width: 936, height: 507 },
  "mod-safety": { frame: "stage", width: 936, height: 459 },
  "mod-money": { frame: "browser", width: 936, height: 399, theme: "dark", url: URL },
  "mod-community": { frame: "stage", width: 936, height: 507 },
  "mod-marketing": { frame: "browser", width: 936, height: 399, theme: "dark", url: URL },
  "mod-ai": { frame: "browser", width: 936, height: 399, theme: "dark", url: URL },
  "mod-apps": { frame: "browser", width: 936, height: 399, theme: "dark", url: URL },
  // who it's for (LandPersonasRich)
  "who-owner": { frame: "browser", width: 1600, height: 1003, theme: "light", url: URL },
  "who-coach": { frame: "phone", width: 756, height: 1638, theme: "light" },
  "who-family": { frame: "phone", width: 756, height: 1638, theme: "light" },
  "who-athlete": { frame: "phone", width: 756, height: 1638, theme: "light" },
  // the bands (LandHomeRichP1)
  "safety-pickup": { frame: "phone", width: 711, height: 1536, theme: "dark" },
  "academy-charts": { frame: "stage", width: 1600, height: 1443 },
  "rtl-athletes": { frame: "stage", width: 1600, height: 584 },
  "app-coach-register": { frame: "phone", width: 843, height: 1821, theme: "dark" },
  "app-family-card": { frame: "phone", width: 843, height: 1821, theme: "dark" },
} satisfies Record<string, Pick<ProductShot, "frame" | "width" | "height" | "theme" | "url">>;

/** A captured shot of this area: its frame and size from `SHOTS`, the words from the document. */
const shot = (
  name: keyof typeof SHOTS,
  alt: string,
  caption?: string,
  status?: ProductShot["status"],
): ProductShot => ({
  ...SHOTS[name],
  src: `/shots/home/${name}.webp`,
  alt,
  ...(caption ? { caption } : {}),
  ...(status ? { status } : {}),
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
      text: "No VAT is charged on Academorix plans. The fees your families see include VAT where it applies",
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
    shot(
      "app-coach-register",
      "A coach marks the U12 Girls register on a phone: Present, Late, Absent or Excused for each athlete, saved as they go",
      "Coach: the next session, replies and the register.",
    ),
    shot(
      "app-family-card",
      "The family app opens a child's new player card from their coach, with the week, payments and family in the tab bar.",
      "Family: every child's week, their card and every invoice.",
    ),
  ],
  link: { label: "Download the apps", href: "/download" },
};

/** Who it's for (board LandPersonasRich, replacing the "By role" tiles). */
const WHO: PersonaCardsSection = {
  _type: "personaCards",
  _key: "roles",
  anchor: "roles",
  eyebrow: "Who it's for",
  title: "Built for everyone on the team",
  titleMark: "everyone",
  lede: "Owners run the console; coaches, families and athletes use the app. Each person sees their own screens, and only what their role allows.",
  officialPhoto: "Official photo",
  lead: {
    role: "Academy owners",
    surface: "Console",
    name: "Khalid Al Mansoori, owner",
    photo: "img-034",
    points: [
      "See every branch, invoice and register on one screen",
      "Collect what you are owed without chasing",
      "Give each person exactly the access their role needs",
    ],
    href: "/solutions/academy-owners",
    linkLabel: "Academorix for owners",
    shot: shot(
      "who-owner",
      "The owner's console home: money collected this month, attendance, active athletes and overdue invoices, collected against billed by month, today's sessions and an Assistant note with a drafted message",
    ),
  },
  apps: [
    {
      role: "Coaches",
      surface: "App",
      name: "Omar Haddad, head coach",
      photo: "img-038",
      points: [
        "Take the register on the pitch, signal or not",
        "Rate on the sport's own card in a minute",
        "Plan Thursday's session and share the board",
      ],
      href: "/solutions/coaches",
      linkLabel: "Academorix for coaches",
      shot: shot(
        "who-coach",
        "Omar Haddad's register for U12 Girls: two still to mark, Layla marked late, and a button to mark the rest present",
      ),
    },
    {
      role: "Families",
      surface: "App",
      name: "Fatima Al Zaabi, guardian",
      avatar: "/shots/home/avatars/fatima.svg",
      points: [
        "See every child's week in one place",
        "Collect with a one-time pickup code",
        "Pay fees and sign forms from the phone",
      ],
      href: "/solutions/families",
      linkLabel: "Academorix for families",
      shot: shot(
        "who-family",
        "Fatima Al Zaabi's Today: Zayd checked in at 16:24 for U10 Boys football, today's pickup code and a note from Omar Haddad",
      ),
    },
    {
      role: "Athletes",
      surface: "App",
      name: "Zayd, U10 Boys",
      avatar: "/shots/home/avatars/zayd.svg",
      points: [
        "Watch the card move up a tier",
        "See what the coach wants next",
        "Know their role before Thursday",
      ],
      href: "/solutions/athletes",
      linkLabel: "Academorix for athletes",
      shot: shot(
        "who-athlete",
        "Zayd's Progress: his Gold card at 77, his ratings since September and what to work on next",
      ),
    },
  ],
  more: [
    {
      role: "Front desk",
      name: "Noor Kareem",
      photo: "img-048",
      line: "Check-in, visitors and pickup at the busiest hour",
      href: "/solutions/front-desk",
    },
    {
      role: "Medical staff",
      name: "Dr Leila Farouk",
      photo: "img-042",
      line: "Health records only the right people open",
      href: "/solutions/medical-staff",
    },
    {
      role: "Admins",
      name: "Mariam Saleh",
      photo: "img-036",
      line: "Registrations, roles and the academy's settings",
      href: "/solutions/academy-owners#jobs",
    },
  ],
};

/**
 * The four children of the player card (board LandPlayerCardHolo): first names only, the values a
 * coach entered. The overall, the tier, the stat names and the time format come from the sport
 * registry (`holo/card-model.ts`).
 */
const HOLO_CARDS: HoloCardData[] = [
  {
    key: "zayd",
    sport: "football",
    name: "Zayd",
    photo: "img-003",
    avatar: "/shots/home/avatars/zayd.svg",
    group: "U10 Boys",
    ageGroup: "U10",
    season: "2026/27",
    academy: "Elite Sports Academy",
    chips: ["MID", "Right"],
    role: "Midfield",
    values: [
      { key: "pac", value: 75 },
      { key: "sho", value: 74 },
      { key: "pas", value: 74 },
      { key: "dri", value: 80 },
      { key: "def", value: 75 },
      { key: "phy", value: 82 },
    ],
    improved: ["pas", "dri"],
    period: "This season · 1 Sep to 14 Nov",
    totals: [
      { value: "31/34", label: "sessions" },
      { value: "8", label: "matches" },
      { value: "3", label: "goals" },
    ],
    measured: "Measured: top speed 24.1 km/h, 9 Nov",
    quote: "Passing range is much better this term. Next: tracking runners.",
    approvedBy: { line: "Approved by Omar Haddad · 3 Nov 2026", photo: "img-038" },
  },
  {
    key: "layla",
    sport: "volleyball",
    name: "Layla",
    avatar: "/shots/home/avatars/layla.svg",
    group: "U14 Girls",
    ageGroup: "U14",
    season: "2026/27",
    academy: "Elite Sports Academy",
    chips: ["Outside", "Right"],
    role: "Outside hitter",
    values: [
      { key: "serve", value: 84 },
      { key: "reception", value: 86 },
      { key: "setting", value: 83 },
      { key: "attack", value: 89 },
      { key: "block", value: 85 },
      { key: "defense", value: 88 },
    ],
    improved: ["attack"],
    period: "This season · 1 Sep to 14 Nov",
    totals: [
      { value: "28/30", label: "sessions" },
      { value: "9", label: "matches" },
      { value: "14", label: "aces" },
    ],
    measured: "Measured: vertical jump 46 cm, 6 Nov",
    quote: "Reads the setter early now. Next: a steadier jump serve.",
    approvedBy: { line: "Approved by Omar Haddad · 7 Nov 2026", photo: "img-038" },
  },
  {
    key: "lina",
    sport: "swimming",
    name: "Lina",
    avatar: "/shots/home/avatars/lina.svg",
    group: "Swim Level 2",
    season: "2026/27",
    academy: "Elite Sports Academy",
    chips: ["Freestyle"],
    headline: "50 m freestyle, best",
    role: "Freestyle",
    values: [
      { key: "free50", value: 34.82 },
      { key: "back50", value: 41.1 },
      { key: "breast50", value: 46.35 },
      { key: "fly50", value: 39.9 },
    ],
    improved: ["free50", "fly50"],
    period: "This season · 1 Sep to 14 Nov",
    totals: [
      { value: "22/24", label: "sessions" },
      { value: "2", label: "galas" },
      { value: "3", label: "bests" },
    ],
    measured: "Timed on touchpads: gala, 2 Nov",
    quote: "Turns are quicker. Next: a steady breathing pattern on backstroke.",
    approvedBy: { line: "Approved by Sara Nasser · 4 Nov 2026", photo: "img-040" },
    pickLine: "Swimming · best times",
  },
  {
    key: "maya",
    sport: "gymnastics",
    name: "Maya",
    avatar: "/shots/home/avatars/maya.svg",
    group: "Gymnastics Juniors",
    season: "2026/27",
    academy: "Elite Sports Academy",
    chips: ["Artistic"],
    role: "Artistic",
    level: 4,
    values: [
      { key: "floor", value: 6 },
      { key: "vault", value: 5 },
      { key: "bars", value: 4 },
      { key: "beam", value: 7 },
    ],
    improved: ["beam"],
    period: "This season · 1 Sep to 14 Nov",
    totals: [
      { value: "26/28", label: "sessions" },
      { value: "1", label: "competition" },
      { value: "5", label: "new skills" },
    ],
    measured: "Signed off on video, 10 Nov",
    quote: "Beam is steady and confident. Next: the kip on bars.",
    approvedBy: { line: "Approved by Sara Nasser · 10 Nov 2026", photo: "img-040" },
  },
];

/** The player card (board LandPlayerCardHolo, replacing "Switch sport, watch the card change"). */
const CARDS: PlayerCardHoloSection = {
  _type: "playerCardHolo",
  _key: "sports",
  anchor: "sports",
  tone: "night",
  eyebrow: "Player cards",
  title: "A card worth earning",
  titleMark: "earning",
  lede: "Coaches rate on the sport's own card. Players and families get it in the app: a card that tilts, catches the light and turns over, and moves up a tier when the numbers do.",
  points: [
    "Every sport its own card: ratings for football and volleyball, best times for swimming, levels for gymnastics, belts for karate",
    "Rated against the age group, approved by the coach before a family sees it",
    "Measured data from wearables and timing becomes a number only when the coach approves it",
    "A photo only with consent; otherwise the child's own drawn character",
  ],
  links: [
    { label: "See player development", href: "/product/coaching" },
    { label: "Explore every sport", href: "/sports" },
  ],
  cards: HOLO_CARDS,
  labels: {
    showBack: "Show the back",
    showFront: "Show the front",
    hint: "Point at the card to tilt it. Press it to turn it over.",
    hintTouch: "Tap the card to turn it over.",
    pickTitle: "Pick a card",
    pickBody: "Four children, four sports, one card built from each sport's own fields.",
    ladderTitle: "How a tier is earned",
    ladderBody:
      "The overall is the average of the ratings on the card, against the age group. Times and levels have no tier: they move with personal bests and skills signed off.",
    tierRules: {
      bronze: "Overall under {silver}",
      silver: "Overall {silver} to {silverTop}",
      gold: "Overall {gold} to {goldTop}",
      elite: "{elite} and over, with foil",
    },
    against: "vs {group}",
    ratingsAgainst: "Ratings, against {group}",
    personalBests: "Personal bests",
    bestTimes: "Best times, 50 m",
    level: "Level {level}",
    skillsFor: "Skills signed off for level {next}",
    of: "{passed} of {total}",
    pb: "PB",
    srRating:
      "{name}'s {sport} card. {tier}, overall {overall} against the {group} age group. {stats}.",
    srTimes: "{name}'s {sport} card. No tier: best times. {stats}.",
    srLevel: "{name}'s {sport} card. Level {level}. Skills signed off: {stats}.",
  },
};

const SECTIONS: Section[] = [
  {
    _type: "personaHero",
    _key: "hero",
    eyebrow: "The operating system for sports academies",
    title: "Every sport. One academy.",
    titleMark: "One",
    body: "Schedules, squads, attendance, progress, safe pickup and payments, for football pitches and swimming pools, dojos and courts, across every branch.",
    bodyShort: "One platform for every session, family and payment.",
    ctas: [
      { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
      { label: TRIAL_LABEL, href: START_TRIAL_HREF, variant: "secondary" },
      { label: "Explore the platform", href: "/features", variant: "tertiary" },
    ],
    secondaryShort: "Free trial",
    note: "The trial needs no card.",
    personasLabel: "See it as",
    carousel: {
      label: "Academorix as each person sees it",
      previous: "Previous person",
      next: "Next person",
      pause: "Pause the tour",
      play: "Play the tour",
      count: "{n} of {total}",
    },
    phoneOrder: ["parent", "coach", "frontDesk", "medical", "owner", "athlete"],
    personas: [
      {
        key: "owner",
        label: "Owner",
        line: "Every branch, the money and the safety counts on one screen",
        person: {
          name: "Khalid Al Mansoori",
          line: "Owner, Elite Sports Academy",
          photo: "img-034",
        },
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
        shot: shot(
          "scene-owner",
          "The owner's overview in the console: athletes, attendance, money collected and overdue, staff cover gaps and safety counts for the term",
        ),
      },
      {
        key: "coach",
        label: "Coach",
        line: "Today's plan, the register and the squad on the touchline",
        person: { name: "Omar Haddad", line: "Head football coach", photo: "img-038" },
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
        shot: shot(
          "scene-session-plan",
          "A coach opens today's U10 Boys session plan on a phone: the squad count, the minutes planned and the four steps from warm-up to cool-down",
        ),
      },
      {
        key: "frontDesk",
        label: "Front desk",
        line: "Check-in, visitors and verified pickups at the desk",
        person: { name: "Noor Kareem", line: "Front desk", photo: "img-048" },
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
        shot: shot(
          "scene-station",
          "The front-desk station on a tablet: arrivals to check in, who is on site and a verified pickup",
        ),
      },
      {
        key: "medical",
        label: "Medical",
        line: "The medical card, only while you are on duty",
        person: { name: "Dr Leila Farouk", line: "Medical lead", photo: "img-042" },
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
        shot: shot(
          "scene-medical",
          "A coach on duty opens a child's medical card on a phone: the emergency plan, allergies, medication and emergency contacts",
        ),
      },
      {
        key: "parent",
        label: "Family",
        line: "The week, pickup codes, payments and messages",
        person: {
          name: "Fatima Al Zaabi",
          line: "Parent of Zayd and Aisha",
          avatar: "/shots/home/avatars/fatima.svg",
        },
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
        shot: shot(
          "scene-pickup",
          "The family app shows a one-time pickup code for the relative collecting, with the time it expires",
        ),
      },
      {
        key: "athlete",
        label: "Athlete",
        line: "Their card, their progress and their next session",
        person: { name: "Zayd", line: "Athlete, U10 Boys", avatar: "/shots/home/avatars/zayd.svg" },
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
        shot: shot(
          "scene-athlete",
          "The athlete's own player card in the app, with the week, payments and family in the tab bar",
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
      {
        value: String(LOCALES.length),
        label: "languages: English, Arabic and Russian, with right to left",
      },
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
        shot: shot(
          "mod-schedule",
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
        shot: shot(
          "mod-front-desk",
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
        shot: shot(
          "mod-coaching",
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
        shot: shot(
          "mod-safety",
          "The emergency roll-call: 47 of 54 people have acknowledged, one guardian needs help, and each session lists who is safe and who is still waiting.",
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
        shot: shot(
          "mod-money",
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
        shot: shot(
          "mod-community",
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
        shot: shot(
          "mod-marketing",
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
        shot: shot(
          "mod-ai",
          "The Assistant panel beside the Athletes list: it answers which U12 Girls families have not paid, for Lina, Maya and Layla, and waits for approval before sending 3 reminders",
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
        shot: shot(
          "mod-apps",
          "The Apps catalogue in the console: the academy's apps with their providers and status, and the Run the money category with Payments, Accounting and Payroll",
          undefined,
          "coming",
        ),
        href: "/product/apps",
        linkLabel: "Apps tour",
      },
    ],
  },
  WHO,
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
  CARDS,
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
    shot: shot(
      "safety-pickup",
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
    shot: shot(
      "academy-charts",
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
    shot: shot(
      "rtl-athletes",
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
