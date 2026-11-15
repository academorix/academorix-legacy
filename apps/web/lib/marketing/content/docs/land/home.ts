/**
 * Documents of the "home" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `page.home` replaces the earlier home (`../pages.ts`), brought to canvas v43 (batch v21-4): the
 * hero is direction C (LandHomeHeroC / CPhone), direction A is the "A day at the academy" section
 * and direction B the "Every sport" section (owner, 15 Nov); the rest follows LandHome P1 to P4
 * and LandHomePhone (capability cards as light cropped moments, zoomed role phones with one part
 * lifted out, the day as one thread, the charts), with LandHomeDataBand for where data lives. The
 * player card (LandPlayerCardHolo) is kept as it was. The order of the sections is the order of
 * `SECTIONS` below: a composed board can reorder them here without touching a component.
 *
 * Prices, allowances, the trial, the sport and language counts come from code, never typed.
 * Shots are captured from the v43 boards (`scripts/land-shot.mjs`) into `public/shots/home/`.
 */
import {
  ACADEMY_PLAN_IDS,
  ADD_ONS,
  REGISTRY_SPORTS,
  TRIAL_DAYS,
  formatMoney,
} from "@academorix/domain";

import { LOCALES } from "../../../../i18n/locale";
import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type {
  AnyDoc,
  HomeAppsSection,
  HomeDataBandSection,
  HomeDaySection,
  HomeFactsSection,
  HomeFeatureSection,
  HomeHeroSection,
  HomePlatformSection,
  HomePricingSection,
  HomeSafetySection,
  HomeSportsSection,
  HoloCardData,
  PageDoc,
  PlayerCardHoloSection,
  ProductShot,
  Section,
} from "../../schema";
import { SPORTS_FAQ_ANSWER } from "../../sport-counts";

/** The console's host, as the boards draw it. */
const URL = "app.academorix.com";

/** Frame, size, theme and address of each captured shot, as the capture tool printed them. */
const SHOTS = {
  // the hero (LandHomeHeroC): the owner's home at 17:00 and the three parts lifted out
  "hero-today": { frame: "browser", width: 1600, height: 588, theme: "light", url: URL },
  "hero-lift-register": { frame: "stage", width: 1020, height: 252 },
  "hero-lift-paid": { frame: "stage", width: 1098, height: 207 },
  "hero-lift-pickup": { frame: "stage", width: 1068, height: 252 },
  // the platform rail (LandHome)
  "cap-schedule": { frame: "browser", width: 1008, height: 960, theme: "light", url: URL },
  "cap-front-desk": { frame: "browser", width: 1008, height: 960, theme: "light", url: URL },
  "cap-studio": { frame: "browser", width: 696, height: 555, theme: "light", url: URL },
  "cap-studio-card": { frame: "stage", width: 480, height: 519 },
  "cap-medical": { frame: "browser", width: 1008, height: 774, theme: "light", url: URL },
  "cap-ledger": { frame: "browser", width: 1008, height: 618, theme: "light", url: URL },
  "cap-messages": { frame: "browser", width: 1008, height: 558, theme: "light", url: URL },
  // a day at the academy (LandHomeHeroA)
  "day-schedule": { frame: "browser", width: 1600, height: 813, theme: "light", url: URL },
  "day-kiosk": { frame: "browser", width: 840, height: 732, theme: "light", url: URL },
  "day-pickup": { frame: "phone", width: 1008, height: 2178, theme: "light" },
  "day-pickup-code": { frame: "stage", width: 996, height: 579 },
  // every sport (LandHomeHeroB)
  "sport-fan": { frame: "stage", width: 1600, height: 489 },
  // guardian safety, the charts, right to left, the apps, websites (LandHome)
  "safety-pickup": { frame: "phone", width: 1020, height: 2205, theme: "dark" },
  "safety-code": { frame: "stage", width: 1167, height: 555 },
  "academy-charts": { frame: "browser", width: 1600, height: 992, theme: "light", url: URL },
  "rtl-athletes": { frame: "stage", width: 1600, height: 584 },
  "app-coach": { frame: "phone", width: 1020, height: 2208, theme: "light" },
  "app-coach-mark": { frame: "stage", width: 1056, height: 384 },
  "app-family": { frame: "phone", width: 1020, height: 2208, theme: "light" },
  "app-family-code": { frame: "stage", width: 1056, height: 555 },
  "app-athlete": { frame: "phone", width: 1020, height: 2208, theme: "light" },
  "app-athlete-card": { frame: "stage", width: 636, height: 519 },
  "site-academy": {
    frame: "browser",
    width: 1600,
    height: 1281,
    theme: "light",
    url: "elitesports.sites.academorix.com",
  },
  // where your data lives (LandHomeDataBand)
  "data-map": { frame: "stage", width: 1560, height: 780 },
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

const aed = (minor: number) => formatMoney({ amountMinor: minor, currency: "AED" });

/**
 * Own domain: the owner's decision (15 Nov) makes it a priced add-on on every plan; the price is the
 * price book's (its first priced plan).
 */
const OWN_DOMAIN_PRICE = (() => {
  const def = ADD_ONS.own_domain;
  const plan = ACADEMY_PLAN_IDS.find((p) => def.perPlan[p].kind === "price");
  const on = plan ? def.perPlan[plan] : undefined;
  return on?.kind === "price" ? aed(on.amount.AED) : "";
})();

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const numberWord = (n: number) => WORDS[n] ?? String(n);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The people with their own app or console home (the facts strip counts them). */
const PERSONAS = ["owner", "coach", "family", "athlete"] as const;

/* -------------------------------------------------------------------------------- the hero */

/** The hero, direction C (board LandHomeHeroC). */
const HERO: HomeHeroSection = {
  _type: "homeHero",
  _key: "hero",
  eyebrow: "Software for sports academies",
  title: "Who's in, who's paid, who's collecting?",
  titleMark: "collecting?",
  lede: "Every owner asks the same three things at five o'clock. Academorix answers them on one screen, live from the registers, the front desk and the family app, for every sport and every venue.",
  primary: { label: "Book a demo", href: DEMO_HREF },
  secondary: { label: "Start free trial", href: START_TRIAL_HREF },
  note: `${TRIAL_DAYS} days free. No card needed.`,
  shot: shot(
    "hero-today",
    "The owner's home at 17:00 for Elite Sports Academy: 41 athletes in of 44 expected across four sessions, AED 3,375.00 overdue on 11 invoices, and 12 pickups due by 18:30 with one new person waiting for approval.",
  ),
  lifts: [
    {
      place: "start",
      shot: shot(
        "hero-lift-register",
        "Register taken at 17:02: Omar Haddad, U12 Girls volleyball, 11 of 12 present",
      ),
    },
    {
      place: "top",
      shot: shot("hero-lift-paid", "The Rahman family paid term 1 fees at 16:52: AED 1,234.00"),
    },
    {
      place: "end",
      shot: shot(
        "hero-lift-pickup",
        "Noor Kareem asked Hana's guardian: Mariam is not on the pickup list yet. Approve for today?",
      ),
    },
  ],
};

/* ------------------------------------------------------------------------------- the facts */

const FACTS: HomeFactsSection = {
  _type: "homeFacts",
  _key: "facts",
  eyebrow: "Academorix at a glance",
  items: [
    {
      value: String(REGISTRY_SPORTS.length),
      label: "sports coded in the registry, plus a universal profile for any other",
    },
    {
      value: String(PERSONAS.length),
      label: "personas: owner, coach, family and athlete",
    },
    { value: "4", label: "access layers: academy, branch, team, person" },
    {
      value: String(LOCALES.length),
      label: "languages: English, Arabic and Russian, with right to left",
    },
  ],
  built: "Built with academies in the UAE",
  residency: "Personal data stored in the UAE",
  pilot: "Piloting with an academy in the UAE",
};

/* ---------------------------------------------------------------------------- the platform */

const PLATFORM: HomePlatformSection = {
  _type: "homePlatform",
  _key: "platform",
  anchor: "platform",
  tone: "muted",
  eyebrow: "The platform",
  title: "Everything an academy runs",
  titleMark: "runs",
  lede: "One system with one record of every child, family and session. Each person sees the parts their role needs.",
  link: { label: "See the whole platform", href: "/product" },
  labels: {
    list: "Capabilities",
    previous: "Previous",
    next: "Next",
    usedBy: "Used by",
  },
  cards: [
    {
      title: "Schedule and attendance",
      body: "Timetables for every branch, and the register on the coach's phone, even with no signal.",
      icon: "calendar",
      href: "/product/schedule",
      who: ["Owners", "Coaches", "Front desk", "Families"],
      shot: shot(
        "cap-schedule",
        "The week grid across sports: a clash on Court 1 on Thursday at 17:00 is fixed by moving U14 basketball to Court 2",
      ),
    },
    {
      title: "Registrations and front desk",
      body: "Trials, registrations and waitlists in one queue, and check-in at the busiest hour.",
      icon: "checklist",
      href: "/product/front-desk",
      who: ["Admins", "Front desk", "Families"],
      shot: shot(
        "cap-front-desk",
        "Front desk check-in at the busiest hour: 38 of 52 in, search by name, phone or pass, and the latest arrival ticking in at the top",
      ),
    },
    {
      title: "Player cards and Coach Studio",
      body: "A player card shaped by each sport, and session plans drawn once in Coach Studio.",
      icon: "medal",
      href: "/product/coaching",
      who: ["Coaches", "Athletes", "Families"],
      shot: shot(
        "cap-studio",
        "A Coach Studio court board for U14 basketball with a pass and a run drawn",
      ),
      lift: shot(
        "cap-studio-card",
        "The basketball player card a coach updated after the session: Silver, 74 overall for U14",
      ),
    },
    {
      title: "Safety and medical",
      body: "Pickup codes, consent, and a medical card only the coach on duty can open.",
      icon: "shield",
      href: "/safety",
      who: ["Medical staff", "Coaches", "Families"],
      shot: shot(
        "cap-medical",
        "A medical card the coach on duty can open only during the session window: a severe allergy, an inhaler plan and the guardian to call",
      ),
    },
    {
      title: "Money and payroll",
      body: "Fees, invoices and card payments in one ledger, refunds with a reason, and payroll.",
      icon: "wallet",
      href: "/product/payments",
      who: ["Owners", "Finance", "Families"],
      shot: shot(
        "cap-ledger",
        "The ledger for November: a term fee paid by card with VAT included, a refund with its reason, and the payroll run with its WPS file ready",
      ),
    },
    {
      title: "Messages and community",
      body: "Messages with a guardian copied on every staff thread with a child, and announcements.",
      icon: "comments",
      href: "/product/messaging",
      who: ["Coaches", "Families", "Athletes"],
      shot: shot(
        "cap-messages",
        "A coach message to an under-18 athlete with the guardian copied automatically",
      ),
    },
  ],
};

/* ---------------------------------------------------------------------- a day at the academy */

const DAY: HomeDaySection = {
  _type: "homeDay",
  _key: "day",
  anchor: "day",
  eyebrow: "A day at the academy",
  title: "From sign-up to receipt, one thread",
  titleMark: "one thread",
  lede: "Follow one child through one day. Every step is recorded once and shown to the right people, and nobody types anything twice.",
  scene: {
    alt: "An afternoon at Elite Sports Academy: at 16:58 Hana checks herself in at the Marina kiosk; at 17:02 Coach Omar Haddad marks Maya present for U12 Girls volleyball; at 18:05 Noor Kareem verifies Lina's pickup code at the desk.",
    caption:
      "The busiest hour, handled: the kiosk, the register and the pickup, for every sport you teach.",
    console: {
      chip: { time: "17:02", label: "Register" },
      shot: shot(
        "day-schedule",
        "Today's schedule across two venues: Squad swim 13 of 14 in, and the U12 Girls volleyball register open with Layla and Maya marked present",
      ),
    },
    kiosk: {
      chip: { time: "16:58", label: "Kiosk" },
      shot: shot(
        "day-kiosk",
        "The kiosk at the Marina Aquatics Centre: Hana checked in for Squad swim, and Coach Sara knows she is here",
      ),
    },
    phone: {
      chip: { time: "18:05", label: "Pickup" },
      shot: shot(
        "day-pickup",
        "The family app at 18:04: Lina is ready at the Marina desk and Fatima Rahman is collecting today",
      ),
      lift: shot(
        "day-pickup-code",
        "The pickup code for Lina, 4 8 2 7, verified by Noor Kareem at the front desk: released and the code now closed",
      ),
    },
  },
  open: 2,
  stops: [
    {
      key: "registration",
      time: "09:12",
      title: "Registration",
      who: "Guardian · app",
      body: "A guardian registers their child for U10 Swim. Photo and medical consent are recorded with the registration, not in a separate form.",
    },
    {
      key: "session",
      time: "15:00",
      title: "Session reminder",
      who: "Coach · app",
      body: "Families get one reminder and reply going or not going. The coach sees the count before picking the squad.",
    },
    {
      key: "attendance",
      time: "17:05",
      title: "Attendance",
      who: "Coach · offline",
      body: "The register is taken at the poolside with no signal and syncs later. Late and excused are recorded, not guessed.",
    },
    {
      key: "progress",
      time: "17:50",
      title: "Progress",
      who: "Coach · console",
      body: "The assessment lands on the sport's own card, rated against what the age group should do.",
    },
    {
      key: "full-time",
      time: "19:40",
      title: "Full time",
      who: "Family · app",
      body: "Families who follow the team get the score at full time. A guardian sees their own child's goals, never another child's.",
    },
    {
      key: "payment",
      time: "21:14",
      title: "Payment",
      who: "Payer · app",
      body: "The term invoice is paid by card. Both guardians see the receipt; only the payer is charged.",
    },
  ],
  labels: {
    list: "The day, stop by stop",
    previous: "Previous",
    next: "Next",
    count: "{n} of {total}",
    previousStop: "Previous stop: {name}",
    nextStop: "Next stop: {name}",
  },
};

/* ------------------------------------------------------------------------------ every sport */

const SPORTS: HomeSportsSection = {
  _type: "homeSports",
  _key: "every-sport",
  anchor: "every-sport",
  eyebrow: "Every sport",
  title: "Every sport keeps its own score.",
  titleMark: "score.",
  lede: "Swim times, belts, ratings and levels. Academorix speaks each sport's language, and runs the schedule, the register, safe pickup and family billing the same way for all of them.",
  link: { label: "Explore every sport", href: "/sports" },
  shot: shot(
    "sport-fan",
    "Player cards from five sports at Elite Sports Academy, each on its own surface: Maya's volleyball card, overall 78, Court 1 at 17:00; Zayd's karate orange belt with the next grading on 12 December, Dojo at 17:00; Lina's 50 m freestyle in 31.84, a personal best, Pool lanes 3 to 4 at 17:00; Hana's gymnastics level 4, Sports hall at 16:30; Adam's football card, overall 82, Pitch 2 at 18:00.",
  ),
};

/* ------------------------------------------------------- the player card (kept as it was) */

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

/* --------------------------------------------------------------------------- guardian safety */

const SAFETY: HomeSafetySection = {
  _type: "homeSafety",
  _key: "safety-highlight",
  anchor: "safety",
  tone: "night",
  eyebrow: "Guardian safety",
  title: "Families know the moment training ends",
  titleMark: "the moment",
  lede: "Academorix tells guardians who collected their child, and when. Safety that runs on its own, without adding a single job for your coaches.",
  pickup: {
    childName: "Zayd",
    by: "Uncle",
    time: "17:45",
    method: "One-time code",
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
    "The family app: a pickup code for Rashid Al Hammadi, Zayd's uncle, on his pickup list, for U10 football ending at 17:45 on Pitch 2",
    "Families send a one-time code to whoever collects. It works once.",
  ),
  lift: shot(
    "safety-code",
    "A one-time pickup code, 7 3 1 5 9 4, that expires in 3 hours 12 minutes and works once",
  ),
};

/* ------------------------------------------------------------------------------- the apps */

const APPS: HomeAppsSection = {
  _type: "homeApps",
  _key: "app",
  anchor: "app",
  tone: "muted",
  eyebrow: "One app, three personas",
  title: "The academy in their pocket",
  lede: "Coaches, families and athletes share one app. It opens on what matters to each of them, and anyone who is both a coach and a guardian switches in one tap.",
  roles: [
    {
      title: "Coaches",
      body: "The register, the session plan and replies, from the poolside or the court.",
      icon: "clock",
      link: { label: "For coaches", href: "/solutions/coaches" },
      shot: shot(
        "app-coach",
        "The coach app: the U12 Girls volleyball register, saved as the coach marks it",
      ),
      lift: shot("app-coach-mark", "The register control for Maya H., marked Present at 16:31"),
    },
    {
      title: "Families",
      body: "Every child's week, their progress, the invoices and a safe pickup.",
      icon: "persons",
      link: { label: "For families", href: "/solutions/families" },
      shot: shot(
        "app-family",
        "The family app: a pickup code for a relative collecting Adam from squad swim",
      ),
      lift: shot(
        "app-family-code",
        "A one-time pickup code, 5 2 8 0 6 3, that expires in 3 hours 12 minutes and works once",
      ),
    },
    {
      title: "Athletes",
      body: "Your own card, your best times and your goals, and nobody else's.",
      icon: "medal",
      link: { label: "For athletes", href: "/solutions/athletes" },
      shot: shot(
        "app-athlete",
        "The athlete app: best times in swimming and the goal for the 100 m freestyle",
      ),
      lift: shot(
        "app-athlete-card",
        "Lina's swimming card: a new best of 34.82 in the 50 m freestyle, with her other best times",
      ),
    },
  ],
  alsoTitle: "Also at the academy",
  also: [
    {
      title: "Front desk",
      line: "Check-in, visitors and pickup at the busiest hour",
      icon: "checklist",
      href: "/solutions/front-desk",
    },
    {
      title: "Medical staff",
      line: "Health records only the right people open",
      icon: "heartPulse",
      href: "/solutions/medical-staff",
    },
    {
      title: "Owners and admins",
      line: "Every branch and every invoice, in one console",
      icon: "home",
      href: "/solutions/academy-owners",
    },
  ],
  link: { label: "Download the apps", href: "/download" },
  linkNote: "For iPhone and Android. The store listings open with the first release.",
};

/* ------------------------------------------------------------------------- academy websites */

const WEBSITES: HomeFeatureSection = {
  _type: "homeFeature",
  _key: "websites",
  anchor: "websites",
  eyebrow: "Academy websites",
  title: "Your academy online in two minutes",
  body: "A website built from what is already in Academorix: who you are, when you train and where. Change the timetable in Schedule and the site follows.",
  checks: [
    { text: "Your timetable, kept up to date from Schedule" },
    { text: "Your branches with directions, and how to reach you" },
    { text: "Trial requests that land in Enrolment", status: "coming" },
    { text: `In every plan; your own domain is an add-on at ${OWN_DOMAIN_PRICE} a month` },
  ],
  link: { label: "Explore academy websites", href: "/product/websites" },
  flip: true,
  shot: shot(
    "site-academy",
    "An academy's public website made from its own data: the timetable for this week, a free trial booking card and three branches with directions",
    "Made from your own teams, timetable and branches, in your crest and colours.",
    "coming",
  ),
};

/* -------------------------------------------------------------------- where your data lives */

const DATA_BAND: HomeDataBandSection = {
  _type: "homeDataBand",
  _key: "data",
  anchor: "data",
  eyebrow: "Where your data lives",
  line: "Your academy's data stays in the UAE. AI processing in the US and EU, not used to train models.",
  keys: { stored: "Stored in the UAE", ai: "AI processing only" },
  link: { label: "Visit the Trust centre map", href: "/trust" },
  shot: shot(
    "data-map",
    "Map: your academy's data is stored in the UAE; AI requests go to the United States and the EU and are not stored there",
  ),
};

/* -------------------------------------------------------------------------------- pricing */

const PRICING: HomePricingSection = {
  _type: "homePricing",
  _key: "pricing",
  anchor: "pricing",
  tone: "muted",
  eyebrow: "Pricing",
  title: "Try it free, then grow into it",
  titleMark: "grow into it",
  lede: `${upper(numberWord(ACADEMY_PLAN_IDS.length))} plans, sized by athletes, branches and staff, and a ${TRIAL_DAYS}-day free trial. Guardian safety, the coach, family and athlete apps and a website are in every plan.`,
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
    {
      text: "Nothing stops in the middle of the month: you are warned at 80% and at 100% of an allowance",
    },
    { text: "Child safety is never counted or capped on any plan" },
    { text: "Add-ons such as your own domain or payroll live in Apps, priced once" },
    { text: "No VAT charged on Academorix prices" },
  ],
};

/* --------------------------------------------------------------------------- the sections */

const SECTIONS: Section[] = [
  HERO,
  FACTS,
  {
    // Empty until a club gives written permission: logos render only with
    // `permissionConfirmed` ticked in Sanity. No club names or logos are assumed.
    _type: "trustLogos",
    _key: "logos",
    eyebrow: "Academies on Academorix",
  },
  PLATFORM,
  DAY,
  SPORTS,
  CARDS,
  {
    _type: "academyCharts",
    _key: "insight",
    eyebrow: "See the academy",
    title: "Know who turns up and who owes what",
    lede: "Attendance by week, and money collected against billed by month. The console turns the week's records into charts an owner reads in seconds, and the Assistant can explain any number on them.",
    note: "Sample records from Elite Sports Academy. Your console shows your own.",
    shot: shot(
      "academy-charts",
      "Sample data on the owner's overview: attendance 93%, 93% of billed collected, 11 invoices overdue; collected against billed by month and the attendance rate by week, ending at 93%",
    ),
    link: { label: "See reports", href: "/product/reports" },
  },
  SAFETY,
  {
    _type: "aiTeaser",
    _key: "ai-teaser",
    tone: "muted",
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
  DATA_BAND,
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
  WEBSITES,
  PRICING,
  {
    _type: "faq",
    _key: "faq",
    eyebrow: "Questions",
    title: "Before you book a demo",
    structuredData: true,
    items: [
      {
        q: "What is Academorix?",
        a: "The operating system for sports academies: scheduling, attendance, player development, safeguarding and payments in one platform. A mobile app for coaches, families and athletes, and a web console for owners and admins.",
      },
      {
        q: "Which sports does it support?",
        // Counted from the registry and the sport pages (`../../sport-counts.ts`), never typed.
        a: SPORTS_FAQ_ANSWER,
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
    eyebrow: "Set up in a day",
    title: "Bring your whole academy with you",
    body: `Start a ${TRIAL_DAYS}-day free trial with no card, or see Academorix with your own sports, branches and squads in a 30-minute demo.`,
    primary: { label: "Book a demo", href: DEMO_HREF },
    secondary: { label: `Start ${TRIAL_DAYS}-day free trial`, href: START_TRIAL_HREF },
    fine: "The trial needs no card. No VAT charged on Academorix prices.",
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
