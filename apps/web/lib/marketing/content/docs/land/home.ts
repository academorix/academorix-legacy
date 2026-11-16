/**
 * Documents of the "home" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `page.home` replaces the earlier home (`../pages.ts`), brought to canvas v43 (batch v21-4): the
 * hero is direction C (LandHomeHeroC / CPhone), direction A is the "A day at the academy" section
 * and direction B the "Every sport" section (owner, 15 Nov); the rest follows LandHome P1 to P4
 * and LandHomePhone (capability cards as light cropped moments, zoomed role phones with one part
 * lifted out, the day as one thread, the charts), with LandHomeDataBand for where data lives. The
 * player cards are the one player card (PAGE-TYPES 15). The order of the sections is the order of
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
  currencyExponent,
} from "@academorix/domain";

import { LOCALES } from "../../../../i18n/locale";
import { DEMO_HREF, START_TRIAL_HREF } from "../../../site";
import type {
  AnyDoc,
  HomeAppsSection,
  HomeDaySection,
  HomeFactsSection,
  HomeFeatureSection,
  HomeHeroSection,
  HomeLanguagesSection,
  HomeSportCardsSection,
  HomeThreadSection,
  HomeWebsitesSection,
  HomePlatformSection,
  HomePricingSection,
  HomeSafetySection,
  PageDoc,
  PlayerCardData,
  PlayerCardLabels,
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
  // guardian safety, the charts, right to left, the apps, websites (LandHome)
  "safety-pickup": { frame: "phone", width: 1020, height: 2205, theme: "light" },
  "safety-code": { frame: "stage", width: 1119, height: 555 },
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

/** Money from integer minor units with every decimal it is charged in: "AED 29.00" (owner, 15 Nov). */
const aed = (minor: number) => {
  const exp = currencyExponent("AED");
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "AED",
    currencyDisplay: "code",
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(minor / 10 ** exp);
};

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
  title: "The busiest hour, handled",
  titleMark: "handled",
  lede: "At five o'clock the registers open on three courts, children arrive at the desk and parents ask who is collecting whom. Academorix runs that hour, and the rest of the day, for every sport you teach.",
  scene: {
    alt: "An afternoon at Elite Sports Academy: at 16:58 Hana checks herself in at the Marina kiosk; at 17:02 Coach Omar Haddad marks Maya present for U12 Girls volleyball; at 18:05 Noor Kareem verifies Lina's pickup code at the desk.",
    caption:
      "The busiest hour, handled: the kiosk, the register and the pickup, for every sport you teach.",
    railLabel: "The busiest hour, step by step",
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
};

/* ------------------------------------------------------------------------- the day thread */

/** The day, 09:12 to 21:14 (PAGE-TYPES 13; board LandHomeV3P2, sentences word for word). */
const THREAD: HomeThreadSection = {
  _type: "homeThread",
  _key: "thread",
  anchor: "thread",
  eyebrow: "One child, one day",
  title: "From sign-up to receipt, one thread",
  titleMark: "one thread",
  lede: "Follow one child through one day. Every step is recorded once and shown to the right people, and nobody types anything twice.",
  groupLabel: "One child's day in six stops, from 09:12 to 21:14",
  stops: [
    {
      key: "registration",
      time: "09:12",
      title: "Registration",
      who: "Guardian · app",
      label: "Registration · Guardian, in the app",
      body: "A guardian registers a child from the app and signs the consent once. It lands in the academy's queue the moment she presses send.",
    },
    {
      key: "session",
      time: "15:00",
      title: "Session reminder",
      who: "Coach · app",
      label: "Session reminder · Coach, in the app",
      body: "The reminder goes to every family with the court and the time. If the court changes, they hear it the same minute.",
    },
    {
      key: "attendance",
      time: "17:05",
      title: "Attendance",
      who: "Coach · offline",
      label: "Attendance · Coach, offline",
      body: "The register is taken at the poolside with no signal and syncs later. Late and excused are recorded, not guessed.",
    },
    {
      key: "progress",
      time: "17:50",
      title: "Progress",
      who: "Coach · console",
      label: "Progress · Coach, in the console",
      body: "The coach updates each player card from what was marked. Nothing is typed twice.",
    },
    {
      key: "full-time",
      time: "19:40",
      title: "Full time",
      who: "Family · app",
      label: "Full time · Family, in the app",
      body: "Guardians see that the session is over, who collected their child, and when.",
    },
    {
      key: "payment",
      time: "21:14",
      title: "Payment",
      who: "Payer · app",
      label: "Payment · Payer, in the app",
      body: "The term invoice is paid by card, and the ledger turns it to Paid with a receipt.",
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

/* ----------------------------------------------------------------------- the one player card */

/** The academy on every card's foot: the demo academy (fictional). */
const DEMO_ACADEMY = "Elite Sports Academy";

/**
 * The words every player card shares (PAGE-TYPES 15). `{name}`, `{sport}`, `{tier}`, `{figure}`,
 * `{sub}`, `{chip}` and `{stats}` are filled from the card and the sport registry.
 */
const CARD_LABELS: PlayerCardLabels = {
  turn: "Turn {name}'s card over",
  bestTimes: "Best times",
  level: "Level {level}",
  belt: "{belt} belt",
  bests: "Personal bests",
  next: "Next to work on",
  sessions: "Sessions this season · {done} of {of}",
  approved: "Approved by {by}",
  srRating: "{name}'s {sport} card. {tier}, overall {figure}, {sub}. {stats}.",
  srPlain: "{name}'s {sport} card. {chip}, no tier: {figure}, {sub}. {stats}.",
  srBack: "On the back: {bests}. Next to work on: {next}. {sessions}. {approved}.",
};

/**
 * The cast of the player cards (the Player Card Lab's ten athletes, one per sport; fictional, first
 * names only). The overall, the tier, the stat names and the time format come from the sport
 * registry; these are the values a coach entered. A photo is used with the guardian's consent,
 * otherwise the athlete's own drawn character in the same pose (`/cast`).
 */
const CAST = {
  zayd: {
    key: "zayd",
    sport: "football",
    name: "Zayd",
    photo: "photo-zayd",
    character: "char-zayd",
    sub: "against U10 · midfield",
    tag: "MID",
    values: [
      { key: "pac", value: 75 },
      { key: "sho", value: 74 },
      { key: "pas", value: 74 },
      { key: "dri", value: 80 },
      { key: "def", value: 75 },
      { key: "phy", value: 82 },
    ],
    group: "U10 Boys · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Sprint, 30 m", value: "5.4 s" },
        { label: "Keepy-ups", value: "46" },
        { label: "Passes in one match", value: "31" },
      ],
      next: "Tracking runners when we lose the ball.",
      by: "Omar Haddad · 3 Nov 2026",
      done: 31,
      of: 34,
    },
  },
  noura: {
    key: "noura",
    sport: "basketball",
    name: "Noura",
    photo: "photo-noura",
    character: "char-noura",
    sub: "against U14 · guard",
    tag: "PG",
    values: [
      { key: "shooting", value: 70 },
      { key: "handling", value: 72 },
      { key: "passing", value: 74 },
      { key: "defense", value: 66 },
      { key: "rebounding", value: 64 },
    ],
    line: [
      { key: "pts", value: 9.4 },
      { key: "reb", value: 4.8 },
      { key: "ast", value: 3.6 },
      { key: "fgPct", value: 38 },
    ],
    group: "U14 Girls · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Free throws in ten", value: "7" },
        { label: "Assists in one game", value: "6" },
        { label: "Lay-ups, left hand", value: "8 of 10" },
      ],
      next: "Eyes up on the dribble.",
      by: "Omar Haddad · 6 Nov 2026",
      done: 28,
      of: 32,
    },
  },
  adam: {
    key: "adam",
    sport: "tennis",
    name: "Adam",
    photo: "photo-adam",
    sub: "against U12 · right-handed",
    tag: "RH",
    values: [
      { key: "serve", value: 64 },
      { key: "forehand", value: 62 },
      { key: "backhand", value: 56 },
      { key: "volley", value: 58 },
      { key: "movement", value: 66 },
    ],
    group: "U12 Mixed · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Rally, cross-court", value: "24" },
        { label: "First serves in", value: "7 of 10" },
        { label: "Backhand to target", value: "5 of 10" },
      ],
      next: "A full turn on the backhand.",
      by: "Sara Nasser · 8 Nov 2026",
      done: 25,
      of: 30,
    },
  },
  layla: {
    key: "layla",
    sport: "volleyball",
    name: "Layla",
    photo: "photo-layla",
    character: "char-layla",
    sub: "against U12 · setter",
    tag: "SET",
    values: [
      { key: "serve", value: 84 },
      { key: "reception", value: 86 },
      { key: "setting", value: 83 },
      { key: "attack", value: 89 },
      { key: "block", value: 85 },
      { key: "defense", value: 88 },
    ],
    group: "U12 Girls · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Serves in, one set", value: "11" },
        { label: "Sets to target", value: "9 of 10" },
        { label: "Block touches", value: "6" },
      ],
      next: "Calling the play before the serve.",
      by: "Omar Haddad · 7 Nov 2026",
      done: 33,
      of: 34,
    },
  },
  omar: {
    key: "omar",
    sport: "handball",
    name: "Omar",
    photo: "photo-omar",
    sub: "against U14 · left back",
    tag: "LB",
    values: [
      { key: "throwing", value: 73 },
      { key: "passing", value: 70 },
      { key: "handling", value: 71 },
      { key: "defending", value: 68 },
      { key: "speed", value: 74 },
    ],
    group: "U14 Boys · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Jump shots on target", value: "6 of 10" },
        { label: "Passes in one match", value: "24" },
        { label: "Sprint, 20 m", value: "3.6 s" },
      ],
      next: "Planting the back foot before the jump shot.",
      by: "Hamad Saleh · 12 Nov 2026",
      done: 27,
      of: 31,
    },
  },
  sofia: {
    key: "sofia",
    sport: "padel",
    name: "Sofia",
    photo: "photo-sofia",
    sub: "against U12 · right side",
    tag: "RS",
    values: [
      { key: "serve", value: 62 },
      { key: "volley", value: 60 },
      { key: "bandeja", value: 55 },
      { key: "walls", value: 57 },
      { key: "movement", value: 63 },
    ],
    group: "U12 Mixed · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Serves in, out of ten", value: "7" },
        { label: "Bandeja to the back wall", value: "6 of 10" },
        { label: "Longest rally", value: "19" },
      ],
      next: "Letting the ball come off the back wall.",
      by: "Sara Nasser · 11 Nov 2026",
      done: 24,
      of: 29,
    },
  },
  lina: {
    key: "lina",
    sport: "swimming",
    name: "Lina",
    photo: "photo-lina",
    character: "char-lina",
    sub: "50 m freestyle",
    tag: "FREE",
    values: [
      { key: "free50", value: 34.82 },
      { key: "back50", value: 41.1 },
      { key: "breast50", value: 46.35 },
      { key: "fly50", value: 39.9 },
    ],
    group: "Swim level 2 · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "50 m freestyle", value: "34.82" },
        { label: "50 m backstroke", value: "41.10" },
        { label: "100 m freestyle", value: "1:18.40" },
      ],
      next: "Breathing every three strokes on the second length.",
      by: "Sara Nasser · 4 Nov 2026",
      done: 29,
      of: 32,
    },
  },
  idris: {
    key: "idris",
    sport: "athletics",
    name: "Idris",
    photo: "photo-idris",
    character: "char-idris",
    sub: "100 m · sprints",
    tag: "SPR",
    values: [
      { key: "m100", value: 14.2 },
      { key: "m200", value: 29.6 },
      { key: "m400", value: 68.4 },
      { key: "longJump", value: 4.12 },
    ],
    group: "U14 Track · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "100 m", value: "14.20" },
        { label: "200 m", value: "29.60" },
        { label: "Long jump", value: "4.12 m" },
      ],
      next: "Driving the arms out of the blocks.",
      by: "Sara Nasser · 5 Nov 2026",
      done: 26,
      of: 30,
    },
  },
  maya: {
    key: "maya",
    sport: "gymnastics",
    name: "Maya",
    photo: "photo-maya",
    character: "char-maya",
    sub: "Level 4 · artistic",
    tag: "ART",
    level: 4,
    values: [
      { key: "floor", value: 6 },
      { key: "vault", value: 5 },
      { key: "bars", value: 4 },
      { key: "beam", value: 7 },
    ],
    group: "Gymnastics juniors · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Floor skills signed off", value: "6 of 8" },
        { label: "Beam skills signed off", value: "7 of 8" },
        { label: "Vault skills signed off", value: "5 of 6" },
      ],
      next: "Kip on the low bar without a spot.",
      by: "Sara Nasser · 10 Nov 2026",
      done: 30,
      of: 33,
    },
  },
  hana: {
    key: "hana",
    sport: "karate",
    name: "Hana",
    photo: "photo-hana",
    character: "char-hana",
    sub: "6th kyu",
    tag: "KYU",
    figure: "6",
    belt: "Orange",
    values: [
      { key: "kihon", text: "Pass" },
      { key: "kata", text: "Pass" },
      { key: "kumite", text: "Next" },
    ],
    group: "Juniors dojo · 2026/27",
    academy: DEMO_ACADEMY,
    back: {
      bests: [
        { label: "Kata signed off", value: "Heian Nidan" },
        { label: "Kihon", value: "Passed" },
        { label: "Next grading", value: "14 Dec" },
      ],
      next: "Hip turn on the reverse punch.",
      by: "Sara Nasser · 9 Nov 2026",
      done: 27,
      of: 30,
    },
  },
} satisfies Record<string, PlayerCardData>;

/* ------------------------------------------------------------------- every sport, one card */

/** The ONLY card section (PAGE-TYPES 13): the ten sports in the order the shelf shows them. */
const SPORT_CARDS: HomeSportCardsSection = {
  _type: "homeSportCards",
  _key: "every-sport",
  anchor: "every-sport",
  eyebrow: "Every sport",
  title: "Every sport, one card",
  titleMark: "one card",
  lede: "Swim times, belts, ratings and levels. Academorix speaks each sport's language, and runs the schedule, the register, safe pickup and family billing the same way for all of them.",
  link: { label: "Explore every sport", href: "/sports" },
  cards: [
    { card: CAST.lina, venue: "Pool lanes 3 to 4", time: "17:00", what: "Times and splits" },
    { card: CAST.zayd, venue: "Pitch 2", time: "18:00", what: "Ratings by position" },
    { card: CAST.hana, venue: "Dojo", time: "17:00", what: "Belts and gradings" },
    { card: CAST.noura, venue: "Court 2", time: "17:00", what: "Ratings by position" },
    {
      card: CAST.maya,
      venue: "Sports hall",
      time: "16:30",
      what: "Levels and apparatus scores",
    },
    { card: CAST.layla, venue: "Court 1", time: "17:00", what: "Ratings by position" },
    { card: CAST.adam, venue: "Tennis court 2", time: "16:00", what: "Ratings by shot" },
    { card: CAST.idris, venue: "Track", time: "16:30", what: "Times and personal bests" },
    { card: CAST.sofia, venue: "Padel court 1", time: "18:00", what: "Levels and shot scores" },
    { card: CAST.omar, venue: "Sports hall 2", time: "17:30", what: "Ratings by position" },
  ],
  cardLabels: CARD_LABELS,
  labels: {
    shelf: "Player cards from ten sports at Elite Sports Academy",
    previous: "Earlier sports",
    next: "More sports",
    pickCard: "Show {name}'s {sport} card",
    hint: "Point at the card to tilt it. Press it to turn it over.",
    hintTouch: "Drag across the card to tilt it. Tap it to turn it over.",
    showBack: "Show the back",
    showFront: "Show the front",
    pause: "Pause the sports",
    play: "Play through the sports",
    pauseShort: "Pause",
    playShort: "Play",
  },
};

/* --------------------------------------------------------- one academy, every family's language */

/** The order of `language` is documented on `HomeLanguage` (schema). Drafts for a native reader. */
const LANGUAGES: HomeLanguagesSection = {
  _type: "homeLanguages",
  _key: "languages",
  anchor: "languages",
  eyebrow: "Languages",
  title: "One academy, every family's language",
  titleMark: "language",
  lede: "Each family reads the app in the language they chose, and the academy never has to pick one for them. The layout turns with the language.",
  languages: [
    {
      code: "en",
      dir: "ltr",
      language: [
        "English",
        "Messages",
        "New notice",
        "Draft",
        "To",
        "U12 Girls volleyball · 14 families",
        "Notice",
        "Thursday's session moves to Court 2, 17:00",
        "Wed 18 Nov, 16:40",
        "Term 2 fee · AED 450.00",
        "Delivered",
        "14 of 14",
        "Back",
        "Send to 14 families",
        "Notices",
        "Notice",
        "Elite Sports Academy",
        "Same coach, same time. Please arrive 10 minutes early.",
        "Term 2 fee · AED 450.00 · due 1 Dec",
      ],
    },
    {
      code: "ar",
      dir: "rtl",
      language: [
        "العربية",
        "الرسائل",
        "إشعار جديد",
        "مسودة",
        "إلى",
        "كرة الطائرة للفتيات تحت 12 · 14 عائلة",
        "الإشعار",
        "تنتقل حصة الخميس إلى الملعب 2، الساعة 17:00",
        "الأربعاء 18 نوفمبر، 16:40",
        "رسوم الفصل 2 · AED 450.00",
        "تم التسليم",
        "14 من 14",
        "رجوع",
        "إرسال إلى 14 عائلة",
        "الإشعارات",
        "إشعار",
        "Elite Sports Academy",
        "المدرب نفسه والموعد نفسه. يُرجى الحضور قبل 10 دقائق.",
        "رسوم الفصل 2 · AED 450.00 · تُستحق في 1 ديسمبر",
      ],
    },
    {
      code: "ru",
      dir: "ltr",
      language: [
        "Русский",
        "Сообщения",
        "Новое уведомление",
        "Черновик",
        "Кому",
        "Волейбол, девочки до 12 · 14 семей",
        "Уведомление",
        "Занятие в четверг переносится на корт 2, 17:00",
        "ср, 18 нояб., 16:40",
        "Взнос за второй семестр · AED 450.00",
        "Доставлено",
        "14 из 14",
        "Назад",
        "Отправить 14 семьям",
        "Уведомления",
        "Уведомление",
        "Elite Sports Academy",
        "Тот же тренер, то же время. Пожалуйста, приходите за 10 минут.",
        "Взнос за второй семестр · AED 450.00 · срок 1 декабря",
      ],
    },
  ],
  labels: {
    console: "The console's new notice screen, shown in the language chosen below",
    phones: "The same notice on three family phones, in English, Arabic and Russian",
    switch: "Language of the console screen",
    proofs: "Four proofs",
  },
  proofs: [
    {
      key: "mirror",
      title: "The layout mirrors",
      body: "Tabs, back arrows, progress bars and charts turn with the reading direction.",
    },
    {
      key: "pick",
      title: "Everyone picks their own",
      body: "Each person chooses the language they read. The academy does not have to pick one for them.",
    },
    {
      key: "digits",
      title: "Digits stay Latin",
      body: "Digits are Latin in every language by default. A person or an academy may choose otherwise.",
    },
    {
      key: "money",
      title: "Money names its currency",
      body: "Prices print with their currency code. Your own sport and level words stay yours in every language.",
    },
  ],
  demo: {
    latin: "AED 450.00",
    eastern: "AED ٤٥٠٫٠٠",
    latinNote: "Latin, the default",
    easternNote: "Chosen by the person",
    amount: "3,299.00",
    currencies: ["AED", "SAR", "USD"],
    ownWord: "Level 4 gymnastics",
  },
};

/* --------------------------------------------------------------------------- guardian safety */

const SAFETY: HomeSafetySection = {
  _type: "homeSafety",
  _key: "safety-highlight",
  anchor: "safety",
  tone: "default",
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

/** Three invented academies; none of the names, crests or colours belongs to a real club. */
const WEBSITES: HomeWebsitesSection = {
  _type: "homeWebsites",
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
  alt: "An academy's public website made from its own data: the timetable for this week, a free trial booking card and three branches with directions. The picture changes between three invented academies: Elite Sports Academy, Palm Court Racquets and Saffron Dojo.",
  caption: "Made from your own teams, timetable and branches, in your crest and colours.",
  academies: [
    {
      key: "elite",
      name: "Elite Sports Academy",
      host: "elitesports.sites.academorix.com",
      initials: "ES",
      crest: "shield",
      ground: "oklch(0.31 0.07 245)",
      accent: "oklch(0.62 0.13 235)",
      button: "oklch(0.76 0.12 215)",
      lines: "pool",
      headline: "Sport for every child in Dubai",
      body: "Football, swimming, tennis and karate for ages 4 to 16, at 3 branches across the city.",
      cta: "Book a free trial",
      rows: [
        {
          time: "Mon 16:30",
          name: "U10 Boys · Football",
          place: "Downtown",
          color: "oklch(0.6 0.15 150)",
        },
        {
          time: "Tue 17:15",
          name: "Learn to swim",
          place: "Marina",
          color: "oklch(0.62 0.13 235)",
        },
        {
          time: "Wed 16:00",
          name: "Junior Tennis Group",
          place: "Downtown",
          color: "oklch(0.65 0.14 60)",
        },
        {
          time: "Thu 16:30",
          name: "U12 Girls · Volleyball",
          place: "Al Ain",
          color: "oklch(0.58 0.17 300)",
        },
      ],
      sport: "Swimming",
      slots: ["Sat 10:00", "Sun 17:00"],
      branches: ["Downtown Sports Park", "Marina Aquatics Centre", "Al Ain Football Centre"],
      contact: "hello@elitesports.example · Dubai",
    },
    {
      key: "palm",
      name: "Palm Court Racquets",
      host: "palmcourt.sites.academorix.com",
      initials: "PC",
      crest: "roundel",
      ground: "oklch(0.36 0.09 160)",
      accent: "oklch(0.6 0.12 160)",
      button: "oklch(0.85 0.15 85)",
      lines: "court",
      headline: "Racquet sports, from first rally",
      body: "Tennis, padel and squash for ages 6 to 17, on 8 courts with coaches who stay for the whole term.",
      cta: "Book a free session",
      rows: [
        {
          time: "Mon 16:00",
          name: "Mini tennis · Ages 6 to 8",
          place: "Court 1",
          color: "oklch(0.6 0.13 150)",
        },
        {
          time: "Tue 17:00",
          name: "Padel juniors",
          place: "Padel 2",
          color: "oklch(0.66 0.14 85)",
        },
        {
          time: "Thu 16:30",
          name: "Squash beginners",
          place: "Glass court",
          color: "oklch(0.6 0.12 200)",
        },
        {
          time: "Fri 15:00",
          name: "Tennis match play",
          place: "Court 4",
          color: "oklch(0.6 0.13 150)",
        },
      ],
      sport: "Padel",
      slots: ["Sat 09:00", "Sun 16:00"],
      branches: ["Palm Court Centre", "Al Majaz Courts", "Khalid Lagoon Club"],
      contact: "play@palmcourt.example · Sharjah",
    },
    {
      key: "saffron",
      name: "Saffron Dojo",
      host: "saffrondojo.sites.academorix.com",
      initials: "SD",
      crest: "diamond",
      ground: "oklch(0.34 0.12 25)",
      accent: "oklch(0.6 0.17 30)",
      button: "oklch(0.9 0.12 95)",
      lines: "mat",
      headline: "Discipline you can see in a child",
      body: "Karate, judo and gymnastics for ages 5 to 17, with belts and levels families can follow.",
      cta: "Book a free class",
      rows: [
        {
          time: "Mon 17:00",
          name: "White to orange belts",
          place: "Main dojo",
          color: "oklch(0.6 0.17 30)",
        },
        {
          time: "Tue 16:30",
          name: "Judo foundations",
          place: "Mat hall",
          color: "oklch(0.58 0.15 270)",
        },
        {
          time: "Wed 17:30",
          name: "Level 3 gymnastics",
          place: "Sports hall",
          color: "oklch(0.62 0.15 350)",
        },
        { time: "Sat 10:00", name: "Grading day", place: "Main dojo", color: "oklch(0.6 0.17 30)" },
      ],
      sport: "Karate",
      slots: ["Sat 11:00", "Mon 17:00"],
      branches: ["Khalidiyah Dojo", "Yas Sports Hall", "Reem Island Studio"],
      contact: "hello@saffrondojo.example · Abu Dhabi",
    },
  ],
  words: {
    timetable: "Timetable",
    branches: "Branches",
    seeTimetable: "See the timetable",
    thisWeek: "This week",
    sport: "Sport",
    directions: "Directions",
    poweredBy: "Powered by Academorix",
    bookSlot: "Book {slot}",
  },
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
  THREAD,
  SPORT_CARDS,
  SAFETY,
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
  LANGUAGES,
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
    _type: "homeCta",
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
