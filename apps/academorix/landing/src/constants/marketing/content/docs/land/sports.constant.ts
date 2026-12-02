/**
 * Documents of the "sports" area (canvas v43, batch v21-4; boards LandSports v2 and LandSport*).
 * A document here with the same type and slug as an earlier one replaces it.
 *
 * - the sports index (`/sports`, LandSports v2), replacing `page.sports`;
 * - a `sport` document for every sport in the registry (`/sports/<key>`): LandSportFootball,
 *   LandSport (swimming), LandSportTennis, LandSportBasketball, LandSportMartialArts (karate),
 *   LandSportVolleyball, LandSportHandball, LandSportNew (padel), LandSportAthletics and
 *   LandSportGymnastics. Every page has the same anatomy: the hero with the sport's own scene, six
 *   topic rows (the product bar's topics), the sport's own feature, its words, what is measured,
 *   questions, the previous / next sports and the closing band.
 *
 * Every screen is captured from the boards with `scripts/land-shot.mjs` and drawn live once
 * `scripts/land-live.mjs build` has run. A sport's words, name and capabilities are read from the
 * sport registry (`@academorix/domain`) by the components; every count written into the words below
 * (ratings, surfaces, tier thresholds, the number of sports, trial days) is read from the registry
 * or the price book here, never typed.
 */
import {
  CARD_TIER_THRESHOLDS,
  REGISTRY_SPORTS,
  TIER_LABEL,
  sport,
  type SportKey,
} from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";

import { DEMO_HREF, START_TRIAL_HREF } from "../../../../../functions/marketing/site.function";
import { comingStatusOf } from "../../../../../functions/marketing/addon-coming.function";
import type {
  AnyDoc,
  Cta,
  PageDoc,
  ProductShot,
  Section,
  SportDoc,
  SportPoint,
  SportTheme,
  TerminologyRow,
} from "../../schema";
import { TRIAL_DAYS_TOKEN } from "../../../prices/plan-tokens.constant";

/* ------------------------------------------------------------------ counts from the registry */

const ratingCount = (k: SportKey) =>
  sport(k).attributeSet.attributes.filter((a) => a.type === "rating").length;
/** Number of rated attributes on the sport's card. */
const ratings = (k: SportKey) => ratingCount(k);
/** "1 to 99": the rating scale of the sport's rated attributes. */
const scale = (k: SportKey) => {
  const r = sport(k).attributeSet.attributes.find((a) => a.type === "rating");
  return `${r?.min ?? 1} to ${r?.max ?? 99}`;
};
const surfaces = (k: SportKey) => sport(k).studio.surfaces.length;
const WORDS = [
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
/** A count from the registry in words, at the start of a sentence or a title ("Six ratings"). */
const Spell = (value: number) => {
  const w = WORDS[value] ?? String(value);
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const T = CARD_TIER_THRESHOLDS;
const TIER = TIER_LABEL;
/** "The tier rises from Bronze to Silver at 65, Gold at 75 and Elite at 85." from the card config. */
const tierLine = (start: boolean) =>
  `${start ? "The" : "the"} tier rises from ${TIER.bronze} to ${TIER.silver} at ${T.silver}, ${TIER.gold} at ${T.gold} and ${TIER.diamond} at ${T.elite}.`;
const SPORT_COUNT = REGISTRY_SPORTS.length;
const VB = sport("volleyball");
const HB = sport("handball");

/* ------------------------------------------------------------------------ shared parts */

const DEMO: Cta = { label: "Book a demo", href: DEMO_HREF, variant: "primary" };
const TRIAL: Cta = {
  label: `Start ${TRIAL_DAYS_TOKEN}-day free trial`,
  href: START_TRIAL_HREF,
  variant: "secondary",
};
const FINE = "The trial needs no card.";

/** One topic row of a sport page (the product bar's topics, then the sport's own feature). */
interface Topic {
  anchor: string;
  label: string;
  labelStatus?: "coming";
  title: string;
  body: string;
  points: SportPoint[];
  /** Providers on the "Works with" line, by their key in the provider marks. */
  works?: (keyof typeof PROVIDERS)[];
  flip?: boolean;
  /** The page's one dark band. */
  dark?: boolean;
  shot: ProductShot;
  shotPhone?: ProductShot;
}

interface SportPage {
  slug: SportKey;
  name: string;
  pictogram: PictogramName;
  theme: SportTheme;
  summary: string;
  tagline: string;
  hero: {
    eyebrow: string;
    title: string;
    mark: string;
    body: string;
    stage: ProductShot;
    stagePhone: ProductShot;
  };
  topics: Topic[];
  /** The element lifted out in front of the family's phone. */
  lift: { lead: string; value: string; note: string };
  words: {
    title: string;
    lede: string;
    example: string;
    caption: string;
    column: string;
    rows: TerminologyRow[];
    /** The general word for a training session on this board ("Training session" or "Training"). */
    training: string;
  };
  measured: { title: string; facts: { title: string; body: string }[] };
  faq: { title: string; items: { q: string; a: string }[] };
  cta: { eyebrow: string; title: string; body: string };
}

/**
 * The written names of the providers on the "Works with" lines. Only what works in production today:
 * WhatsApp left the lines while production has no WhatsApp number (ACA-2971).
 */
const PROVIDERS = {
  stripe: "Stripe",
  resend: "Resend",
  unifonic: "Unifonic",
  footbar: "Footbar",
} as const;

function toDoc(p: SportPage): SportDoc {
  // English words; the Arabic and Russian descriptions are exact-text dictionary entries that use the
  // words of `src/functions/marketing/sport-terms.function.ts` (`scripts/__tests__/sport-terms.test.mjs` checks it).
  const words = sport(p.slug).terminology;
  const sections: Section[] = [
    {
      _type: "sportPageHero",
      _key: "hero",
      anchor: "overview",
      eyebrow: p.hero.eyebrow,
      title: p.hero.title,
      titleMark: p.hero.mark,
      body: p.hero.body,
      ctas: [DEMO, TRIAL],
      stage: p.hero.stage,
      stagePhone: p.hero.stagePhone,
    },
    ...p.topics.map((t): Section => ({
      _type: "sportTopic",
      _key: t.anchor,
      anchor: t.anchor,
      label: t.label,
      ...(t.labelStatus ? { labelStatus: t.labelStatus } : {}),
      title: t.title,
      body: t.body,
      points: t.points,
      ...(t.works?.length
        ? {
            worksWith: {
              label: "Works with",
              providers: t.works.map((key) => ({ key, name: PROVIDERS[key] })),
            },
          }
        : {}),
      ...(t.flip ? { flip: true } : {}),
      ...(t.dark ? { tone: "night" as const } : {}),
      shot: t.shot,
      ...(t.shotPhone ? { shotPhone: t.shotPhone } : {}),
      ...(t.anchor === "for-families" ? { lift: p.lift } : {}),
    })),
    {
      _type: "sportTerminology",
      _key: "words",
      anchor: "words",
      sport: p.slug,
      eyebrow: "The sport’s words",
      title: p.words.title,
      lede: p.words.lede,
      example: p.words.example,
      exampleCaption: p.words.caption,
      columnLabel: p.words.column,
      generalLabel: "In general",
      rows: p.words.rows,
      terms: {
        event: "Event",
        events: "Events",
        training: p.words.training,
        venue: "Venue",
        score: "Score",
        mvp: "Best player award",
        squad: "Group",
        position: "Position",
      },
    },
    {
      _type: "sportAttributes",
      _key: "measured",
      anchor: "measured",
      sport: p.slug,
      eyebrow: "What is measured",
      title: p.measured.title,
      howAssessed: [],
      cards: p.measured.facts,
    },
    {
      _type: "sportFaq",
      _key: "questions",
      anchor: "questions",
      eyebrow: "Questions",
      title: p.faq.title,
      items: p.faq.items,
      structuredData: true,
    },
    { _type: "sportNext", _key: "keep-exploring", anchor: "keep-exploring" },
    {
      _type: "cta",
      _key: "cta",
      eyebrow: p.cta.eyebrow,
      title: p.cta.title,
      body: p.cta.body,
      primary: DEMO,
      secondary: TRIAL,
      fine: FINE,
    },
  ];
  return {
    _type: "sport",
    _id: `sport-${p.slug}`,
    slug: p.slug,
    title: p.name,
    sport: p.slug,
    status: "registry",
    summary: p.summary,
    tagline: p.tagline,
    pictogram: p.pictogram,
    theme: p.theme,
    seo: {
      title: `${p.name} academy software`,
      description: `${p.summary} Academorix speaks ${p.name.toLowerCase()}: ${words.events.toLowerCase()}, ${words.venue.toLowerCase()} and ${words.squad.toLowerCase()}.`,
    },
    sections,
  };
}

/* ------------------------------------------------------------- the lifted family moments */

const LIFT_FOOTBALL = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};
const LIFT_SWIMMING = {
  lead: "New best ·",
  value: "50 free 0:34.12",
  note: "0.41 s faster than the last best",
};
const LIFT_TENNIS = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};
const LIFT_BASKETBALL = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};
const LIFT_KARATE = {
  lead: "Grading result:",
  value: "Passed",
  note: "Orange to green · the card moves to the next belt",
};
const LIFT_VOLLEYBALL = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};
const LIFT_HANDBALL = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};
const LIFT_PADEL = {
  lead: "Court changed:",
  value: "Court 2",
  note: "Sent to the whole group the moment the coach saves it",
};
const LIFT_ATHLETICS = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};
const LIFT_GYMNASTICS = {
  lead: "You replied:",
  value: "Going",
  note: "Reminder sent 24 hours before, only to families who had not answered",
};

/* -------------------------------------------------------------------------- the sport pages */

/* ------------------------------------------------------------------------------ football (LandSportFootball) */

const FOOTBALL: SportPage = {
  slug: "football",
  name: "Football",
  pictogram: "sport-football",
  theme: { heroVariant: "pitchDiagonal", motif: "pitch", tint: "team", motion: "ballArc" },
  summary: "Squads, positions, matches and a rating card every player wants to level up.",
  tagline: "Rating cards, squads and matches",
  hero: {
    eyebrow: "Football",
    title: "Stop picking the squad from a group chat",
    mark: "group chat",
    body: "Squads by age group, positions and preferred foot, match days with line-ups and replies, and a six-rating card that moves when a player does.",
    stage: {
      frame: "stage",
      src: "/shots/sports/football-hero.webp",
      width: 1600,
      height: 623,
      alt: "A 9-a-side pitch board with a 3-3-2 line-up, a pass and two runs",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/football-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "A 9-a-side pitch board with a 3-3-2 line-up, a pass and two runs",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Pick the squad from who is actually coming",
      body: "Replies for Saturday arrive before you name the line-up, and the register works on the touchline with no signal.",
      points: [
        { text: "Replies for the match before you name the line-up" },
        { text: "Positions and preferred foot on every player" },
        { text: "Rate PAC, SHO, PAS, DRI, DEF and PHY pitch-side, after the session" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/football-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: the register for a football session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/football-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: the register for a football session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Every squad, every pitch, one view",
      body: "U8 to U18 squads across branches with capacity per age group, pitch bookings that never double-book, and fees in one ledger.",
      points: [
        { text: "U8 to U18 squads across branches, with capacity per age group" },
        { text: "Pitch bookings without double-booking between squads" },
        { text: "Term fees and match-kit invoices in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/football-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for football, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/football-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for football, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Know the kick-off, the pitch and the kit",
      body: "Match reminders with the pitch and the meeting time, a reply in one tap, and the rating card rising over the season.",
      points: [
        { text: "Match reminders with the pitch and the meeting time" },
        { text: "Reply going or not going in one tap" },
        { text: "See the rating card rise over the season" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/football-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Maya H.’s phone: Match · Gulf Youth League, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "Your card, your position, your season",
      body: `An overall from six ratings, a tier from ${TIER.bronze} to ${TIER.diamond}, and the two ratings your coach wants you to work on, shown once the coach approves.`,
      points: [
        { text: `Your overall rating and tier, from ${TIER.bronze} to ${TIER.diamond}` },
        { text: "The two ratings your coach wants you to work on" },
        { text: "Player of the match moments on your record" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/football-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Zayd Al Zaabi, Football · 2026/27, Gold, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/football-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Zayd Al Zaabi, Football · 2026/27, Gold, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Draw it on the pitch you train on",
      body: "A field board on football’s own surfaces: players, cones, passes and runs, drawn in steps you can play back and share with the squad.",
      points: [
        { text: `${Spell(surfaces("football"))} surfaces, from 11-a-side to futsal` },
        { text: "Corners, free kicks, penalties and throw-ins as set pieces" },
        { text: "Formations and line-ups, with up to 9 on the bench" },
        { text: "Season plan by week and phase" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/football-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for football: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/football-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for football: Session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Measured, then approved",
      body: "Test results, wearables and video are read into drafts. Nothing reaches a card until the coach says yes.",
      points: [
        {
          text: "Distance, sprints and top speed from each session, with a guardian’s consent, football only",
        },
        {
          text: "Video analysis: the coach confirms who is who by shirt number, never by face",
          ...comingStatusOf("video_analysis"),
        },
        { text: "Wearables and video are apps, switched on only for the sports they support" },
      ],
      works: ["footbar"],
      shot: {
        frame: "stage",
        src: "/shots/sports/football-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for football waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/football-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for football waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Matches and tables",
      title: "From the call-up to the league table",
      body: "3 points for a win and 1 for a draw. Ties go to goal difference, goals scored, then head-to-head. The opponent is a club name; their players are never recorded.",
      points: [
        { text: "League, cup and tournament formats" },
        { text: "Results entered once, on the phone, with no signal needed" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/football-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Competitions › Matches and tables for football: Matches and tables",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/football-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Competitions › Matches and tables for football: Matches and tables",
      },
    },
  ],
  lift: LIFT_FOOTBALL,
  words: {
    title: "Matches, pitches and squads",
    lede: "Every screen, message and receipt uses football’s own words. Rename any of them for your academy; how football works never changes.",
    example:
      "Saturday’s match on Pitch 2: the squad meets at 08:30, player of the match announced after.",
    caption: "How a match reminder reads for football",
    column: "In football",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "Ratings, positions and fitness tests",
    facts: [
      {
        title: `${Spell(ratings("football"))} ratings`,
        body: `Pace, shooting, passing, dribbling, defending and physical, each rated ${"from " + scale("football")} by the player’s coach.`,
      },
      {
        title: "Position and foot",
        body: "Goalkeeper, defender, midfielder or forward, and left, right or both. Recorded once, updated when they change.",
      },
      {
        title: "Fitness tests by age",
        body: "20 m sprint, 5-0-5 agility and vertical jump from age 5; the Yo-Yo test joins from age 12. A new best can suggest a card change.",
      },
    ],
  },
  faq: {
    title: "Football questions",
    items: [
      {
        q: "Can we run small-sided formats as well as 11-a-side?",
        a: "Yes. Squads and line-ups are not tied to one format: an U8 5-a-side squad and an U16 11-a-side squad live side by side, and the coaching board has a pitch for each.",
      },
      {
        q: "Do families see other children’s ratings?",
        a: "No. A family sees only their own child’s card. Coaches see the players in the squads they are assigned to.",
      },
      {
        q: "Does Footbar work today?",
        a: "Yes. With a guardian’s consent, the Footbar app brings distance, sprints and top speed from each session, as suggestions the coach approves. It is for football only.",
      },
    ],
  },
  cta: {
    eyebrow: "Football",
    title: "Bring your football programme",
    body: "See Academorix with your own squads, pitches and timetable in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ swimming (LandSport) */

const SWIMMING: SportPage = {
  slug: "swimming",
  name: "Swimming",
  pictogram: "sport-swimming",
  theme: { heroVariant: "laneRipple", motif: "lanes", tint: "aquatic", motion: "ripple" },
  summary: "Lanes, sets, best times and meets, with progress measured in hundredths.",
  tagline: "Lane cards, sets and galas",
  hero: {
    eyebrow: "Swimming",
    title: "Stop losing best times on a clipboard",
    mark: "clipboard",
    body: "Squads by ability, sets for each swim session, best times per stroke and the improvement shown to the hundredth, in the words swimmers use: meets, swim sessions, pools and strokes.",
    stage: {
      frame: "stage",
      src: "/shots/sports/swimming-hero.webp",
      width: 1600,
      height: 623,
      alt: "Swimming in Academorix: Coach Studio › Set builder",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/swimming-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "Swimming in Academorix: Coach Studio › Set builder",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Sets and times from the poolside",
      body: "Take the register with no signal at the pool, write sets with distance, send-off and zone, and log 50 m times that become the new best.",
      points: [
        { text: "Take the register with no signal at the pool; it syncs later" },
        { text: "Write sets with distance, send-off and zone" },
        { text: "Log 50 m times per stroke; a faster time becomes the new best" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: the register for a swimming session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/swimming-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: the register for a swimming session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Fill every swim session",
      body: "A capacity on every session so a busy slot never overbooks, a waiting list when it is full, and term fees and receipts in one ledger.",
      points: [
        { text: "A capacity on every session, so a busy slot never overbooks" },
        { text: "A waiting list when a session is full" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for swimming, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/swimming-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for swimming, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "See the best time the moment it lands",
      body: "Session reminders with the pool, best times with the time dropped since the last one, and fees and receipts in one place.",
      points: [
        { text: "Session reminders with the pool" },
        { text: "Best times and the time dropped since the last one" },
        { text: "Fees and receipts in one place" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/swimming-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Lina R.’s phone: Swim session · Level 2, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "Race your own last time",
      body: "Four best times, 50 m in each stroke, with your main stroke beside them. Lower is better, so there is no tier: the card moves when a best time does.",
      points: [
        { text: "Your best times for freestyle, backstroke, breaststroke and butterfly" },
        { text: "Improvement since your last best, to the hundredth" },
        { text: "Your next swim session and pool" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Lina R., Personal bests, Freestyle, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/swimming-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Lina R., Personal bests, Freestyle, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Write the set the way coaches say it",
      body: "A set builder with distance, send-off and zone, totals per zone and time in the water, and a drill library for each stroke.",
      points: [
        { text: "Sets with distance, send-off and zone" },
        { text: "Totals per zone and time in the water for the fastest lane" },
        { text: "A drill library for each stroke" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for swimming: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/swimming-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for swimming: Session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Times arrive as suggestions",
      body: "Gala and time-trial results are read into drafts for the coach. Nothing changes a card until the coach says yes.",
      points: [
        { text: "Meet results read in as suggestions for the coach" },
        { text: "A faster time becomes the new best; slower times stay as history" },
        { text: "Video of a start or a turn, tagged by the coach" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for swimming waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/swimming-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for swimming waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Best times, levels and meets",
      title: "Every lane, every level, every best time",
      body: "Run Level 1, 2 and 3 as classes with their own roster, sessions and fees, record 50 m times per stroke in seconds and hundredths, and run time trials and meets.",
      points: [
        { text: "Levels as classes, moved up from the next session" },
        { text: "Time trials, league tables and a drill library come with the sport" },
        { text: "Meet results arrive as suggestions for the coach" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Competitions › Best times for swimming: Best times",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/swimming-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Competitions › Best times for swimming: Best times",
      },
    },
  ],
  lift: LIFT_SWIMMING,
  words: {
    title: "Meets, not matches",
    lede: "Every screen, message and receipt uses swimming’s own words. Rename any of them for your academy.",
    example: "Tuesday’s swim session in Pool A: the squad swims 4 × 50 m on the minute.",
    caption: "How a session reminder reads for swimming",
    column: "In swimming",
    rows: ["event", "training", "venue", "score", "squad", "position", "mvp"],
    training: "Training",
  },
  measured: {
    title: "Best times, levels and meets",
    facts: [
      {
        title: "Best times",
        body: "50 m freestyle, backstroke, breaststroke and butterfly, in seconds and hundredths. A faster time becomes the new best; slower times stay as history.",
      },
      {
        title: "Levels as classes",
        body: "Run Level 1, Level 2 and Level 3 as classes with their own roster, sessions, register and fees, and move a swimmer up from the next session.",
      },
      {
        title: "Time trials and meets",
        body: "Time trials, league tables and a drill library come with the sport. Meet results arrive as suggestions for the coach.",
      },
    ],
  },
  faq: {
    title: "Swimming questions",
    items: [
      {
        q: "Can we record short-course and long-course times separately?",
        a: "Times are recorded against the event you set up. Short-course and long-course pools are separate venues, so their times stay apart.",
      },
      {
        q: "Does it work at a pool with no signal?",
        a: "Yes. The coach app takes the register and times offline and syncs when it is back online.",
      },
      {
        q: "Can swimmers move up a level mid-term?",
        a: "Yes. A move up applies from the next session; attendance history stays where it was recorded.",
      },
    ],
  },
  cta: {
    eyebrow: "Swimming",
    title: "See your swim school on Academorix",
    body: "We set up a practice academy with your levels, pools and squads, and show you a week from the poolside.",
  },
};

/* ------------------------------------------------------------------------------ tennis (LandSportTennis) */

const TENNIS: SportPage = {
  slug: "tennis",
  name: "Tennis",
  pictogram: "sport-tennis",
  theme: {
    heroVariant: "courtPerspective",
    motif: "tennisCourt",
    tint: "individual",
    motion: "rally",
  },
  summary: "Groups and practices, matches decided in sets, brackets and a stroke-by-stroke rating.",
  tagline: "Courts, sets and brackets",
  hero: {
    eyebrow: "Tennis",
    title: "Stop sketching the doubles point on a napkin",
    mark: "napkin",
    body: "Groups and practices, matches decided in sets, brackets for tournaments, and a rating card built from serve, forehand, backhand, volley and movement.",
    stage: {
      frame: "stage",
      src: "/shots/sports/tennis-hero.webp",
      width: 1600,
      height: 623,
      alt: "A doubles court board: serve to the T, the net player poaches, and the return",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/tennis-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "A doubles court board: serve to the T, the net player poaches, and the return",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "The plan and the practice",
      body: "Draw the point before it is played, mark the register at the court side, and rate the strokes after the match.",
      points: [
        { text: "Singles and doubles match plans drawn on the court board" },
        { text: "Right-handed or left-handed kept on every profile" },
        { text: "Rate serve, forehand, backhand, volley and movement" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/tennis-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: Register · Group B, Tuesday for a tennis session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/tennis-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: Register · Group B, Tuesday for a tennis session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Courts booked, groups full",
      body: "Practices and matches on one court calendar, with a capacity on every session.",
      points: [
        { text: "Practices and matches on one court calendar" },
        { text: "A capacity on every session, so a court never overbooks" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/tennis-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for tennis, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/tennis-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for tennis, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Match day, sorted",
      body: "Where, when and who drives, with the result and the set scores after.",
      points: [
        { text: "Where and when, with the court number" },
        { text: "Reply going or not going in one tap" },
        { text: "The score the moment the coach saves it" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/tennis-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Idris K.’s phone: Match · Junior tournament, round 2, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "A card that grows",
      body: `Five ratings and a play style, against what is expected at your age. The overall is the average; ${tierLine(false)}`,
      points: [
        { text: "Families see the card only after the coach approves it" },
        { text: "Right-handed or left-handed kept on the profile" },
        { text: "Turns over to show the season’s attendance and notes" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/tennis-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Idris K., Tennis · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/tennis-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Idris K., Tennis · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Draw the point on your court",
      body: "A tennis court board for singles and doubles, with the serve, the return and the rally drawn in steps you can play back and share with the group.",
      points: [
        { text: "Singles and doubles on one court board" },
        { text: "Serve on the deuce or ad side, and the return, drawn in steps" },
        { text: "Session plans from the drill library, block by block" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/tennis-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for tennis: Tuesday practice plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/tennis-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for tennis: Tuesday practice plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Suggestions the coach approves",
      body: "Test results can suggest a rating change. Nothing moves a card until the coach says yes.",
      points: [
        { text: "A serve speed or spider drill best can suggest a card change" },
        { text: "The coach approves every suggestion, one writer" },
        { text: "Video analysis for tennis", ...comingStatusOf("video_analysis") },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/tennis-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for tennis waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/tennis-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for tennis waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Matches and tables",
      title: "Matches decided in sets",
      body: "A match is won in sets. A win earns 1 point and a loss none; there are no draws. Tables rank by wins, then head to head, then the ratio of sets won to sets lost, then games.",
      points: [
        { text: "Leagues, cups and tournaments across the academy" },
        { text: "Results entered once, on the phone, at the court side" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/tennis-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Group B team league for tennis: Group B team league",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/tennis-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Group B team league for tennis: Group B team league",
      },
    },
  ],
  lift: LIFT_TENNIS,
  words: {
    title: "Tennis words, everywhere",
    lede: "Every screen, message and receipt uses tennis’s own words. Rename any of them for your academy; how tennis is scored never changes.",
    example:
      "Tuesday practice on Court 3: serve and return first, then doubles points. Layla, bring a second racket.",
    caption: "How a reminder reads for families",
    column: "In tennis",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "What coaches assess",
    facts: [
      {
        title: `${Spell(ratings("tennis"))} ratings`,
        body: `Serve, forehand, backhand, volley and movement, each rated ${"from " + scale("tennis")} by the coach. Typed ratings are versioned, so this term’s record stays this term’s.`,
      },
      { title: "Play style", body: "Right-handed or left-handed, kept on the profile." },
      {
        title: "Fitness tests",
        body: "A 20 m sprint and the spider drill for every age, and serve speed from 12 up.",
      },
    ],
  },
  faq: {
    title: "Tennis questions",
    items: [
      {
        q: "Is tennis built in, or on the universal profile?",
        a: "Built in. Tennis has its own words, rating card and court board in Academorix, the same for every academy that runs it.",
      },
      {
        q: "Do you run singles and doubles?",
        a: "Yes. Singles and doubles share one court board, and match results are kept for both.",
      },
      {
        q: "How are tables ranked?",
        a: "By wins, then head to head, then the ratio of sets won to sets lost, then games.",
      },
    ],
  },
  cta: {
    eyebrow: "Tennis",
    title: "Bring your tennis programme",
    body: "See Academorix with your own groups, courts and tournaments in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ basketball (LandSportBasketball) */

const BASKETBALL: SportPage = {
  slug: "basketball",
  name: "Basketball",
  pictogram: "sport-basketball",
  theme: { heroVariant: "keyArc", motif: "basketballCourt", tint: "team", motion: "bounce" },
  summary: "Rosters, games, a stat line per player and skill ratings.",
  tagline: "Stat lines, rosters and games",
  hero: {
    eyebrow: "Basketball",
    title: "Stop tallying shots on a clipboard",
    mark: "clipboard",
    body: "Rosters and line-ups, games decided by points, league tables, and a rating card built from shooting, ball handling, passing, defence and rebounding.",
    stage: {
      frame: "stage",
      src: "/shots/sports/basketball-hero.webp",
      width: 1600,
      height: 623,
      alt: "A half-court board with a shot map: filled dots are shots made, crosses are shots missed",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/basketball-hero-phone.webp",
      width: 1170,
      height: 1503,
      alt: "A half-court board with a shot map: filled dots are shots made, crosses are shots missed",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "The line-up and the shot map",
      body: "Pick five, keep a bench of up to seven, mark the register at the court side and rate after the game.",
      points: [
        { text: "Five on court and the bench on one board" },
        { text: "Point guard to centre on every profile" },
        { text: "Rate shooting, ball handling, passing, defence and rebounding" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/basketball-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: Register · U14 Boys, Thursday for a basketball session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/basketball-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: Register · U14 Boys, Thursday for a basketball session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Courts booked, rosters full",
      body: "Practices and games on one court calendar, with a capacity on every session.",
      points: [
        { text: "Practices and games on one court calendar" },
        { text: "A capacity on every session, so a court never overbooks" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/basketball-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for basketball, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/basketball-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for basketball, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Game day, sorted",
      body: "Where, when and who drives, with the result and the points after.",
      points: [
        { text: "Where and when, with the court number" },
        { text: "Reply going or not going in one tap" },
        { text: "The score the moment the coach saves it" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/basketball-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Adam R.’s phone: Game · League round 6, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "A card that grows",
      body: `Five ratings and a position, against what is expected at your age, with a stat line from the games you play. The overall is the average; ${tierLine(false)}`,
      points: [
        { text: "Families see the card only after the coach approves it" },
        { text: "The position kept on the profile" },
        { text: "Points, rebounds, assists and field goal percentage on the back" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/basketball-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Adam R., Basketball · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/basketball-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Adam R., Basketball · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Draw the play on your half court",
      body: "Full-court and half-court boards with the inbound plays and free throws built in, drawn in steps you can play back and share with the roster.",
      points: [
        { text: "Full court and half court on one board" },
        { text: "Baseline and sideline inbounds, jump ball and free throws drawn in steps" },
        { text: "Session plans from the drill library, block by block" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/basketball-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for basketball: Thursday session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/basketball-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for basketball: Thursday session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Suggestions the coach approves",
      body: "Test results can suggest a rating change. Nothing moves a card until the coach says yes.",
      points: [
        { text: "A vertical jump or lane agility best can suggest a card change" },
        { text: "The coach approves every suggestion, one writer" },
        { text: "Video analysis for basketball", ...comingStatusOf("video_analysis") },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/basketball-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for basketball waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/basketball-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for basketball waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Games and tables",
      title: "Games decided by points",
      body: "Overtime decides a level game, so there are no draws. A win earns 2 points and a loss 1. League tables rank by points, then head to head, then point difference, then points scored.",
      points: [
        { text: "Leagues, cups and tournaments across the academy" },
        { text: "Results entered once, on the phone, at the court side" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/basketball-feature.webp",
        width: 1600,
        height: 1072,
        alt: "U14 Boys league for basketball: U14 Boys league",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/basketball-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "U14 Boys league for basketball: U14 Boys league",
      },
    },
  ],
  lift: LIFT_BASKETBALL,
  words: {
    title: "Basketball words, everywhere",
    lede: "Every screen, message and receipt uses basketball’s own words. Rename any of them for your academy; how basketball is scored never changes.",
    example:
      "Thursday practice on Court 1: shooting first, then inbound plays and a scrimmage. Adam, bring your water bottle.",
    caption: "How a reminder reads for families",
    column: "In basketball",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "What coaches assess",
    facts: [
      {
        title: `${Spell(ratings("basketball"))} ratings`,
        body: `Shooting, ball handling, passing, defence and rebounding, each rated ${"from " + scale("basketball")} by the coach. Typed ratings are versioned, so this term’s record stays this term’s.`,
      },
      {
        title: "Position and shot map",
        body: "Point guard, shooting guard, small forward, power forward or centre, kept on the profile. Tag shots on the court to see paint, mid-range and three-point shooting.",
      },
      {
        title: "Fitness tests",
        body: "A 20 m sprint, lane agility and a vertical jump, for every age.",
      },
    ],
  },
  faq: {
    title: "Basketball questions",
    items: [
      {
        q: "Is basketball built in, or on the universal profile?",
        a: "Built in. Basketball has its own words, rating card, stat line and court boards in Academorix, the same for every academy that runs it.",
      },
      {
        q: "How is a game scored in the table?",
        a: "A win earns 2 points and a loss 1. Overtime decides a level game, so there are no draws.",
      },
      {
        q: "How are league tables ranked?",
        a: "By points, then head to head, then point difference, then points scored.",
      },
    ],
  },
  cta: {
    eyebrow: "Basketball",
    title: "Bring your basketball programme",
    body: "See Academorix with your own rosters, courts and league in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ karate (LandSportMartialArts) */

const KARATE: SportPage = {
  slug: "karate",
  name: "Karate and martial arts",
  pictogram: "sport-martial-arts",
  theme: { heroVariant: "matGrid", motif: "mat", tint: "combat", motion: "beltStripe" },
  summary: "Classes, belts and stripes, gradings and technique ratings, with karate built in.",
  tagline: "Belts, stripes and gradings",
  hero: {
    eyebrow: "Martial arts · karate built in",
    title: "Grading day without the paperwork",
    mark: "paperwork",
    body: "Classes in the dojo, belts and stripes, grading days with results on the record, and kihon, kata and kumite rated along the way. Karate is built in today.",
    stage: {
      frame: "stage",
      src: "/shots/sports/karate-hero.webp",
      width: 1600,
      height: 623,
      alt: "3 of 3 stripes",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/karate-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "3 of 3 stripes",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Know who is ready for their next belt",
      body: "Award stripes in class in a tap, rate kihon, kata and kumite against the age group, and share kata steps with your students.",
      points: [
        { text: "Stripes awarded in class, recorded in a tap" },
        { text: "Kihon, kata and kumite rated against the age group" },
        { text: "Kata steps shared with your students" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: the register for a karate session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/karate-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: the register for a karate session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Gradings without the paperwork",
      body: "Grading days take only the students with every stripe, grading fees go to families like any other fee, and every class has a capacity per dojo and time slot.",
      points: [
        { text: "Grading days that take only the students with every stripe" },
        { text: "Grading fees invoiced to families, like any other fee" },
        { text: "Class capacity per dojo and time slot" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for karate, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/karate-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for karate, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "See the next belt coming",
      body: "Current belt, stripes and the next grading date, results as passed or not yet, and class reminders for every child.",
      points: [
        { text: "Current belt, stripes and the next grading date" },
        { text: "Grading results: passed or not yet, and the new belt" },
        { text: "Class reminders for every child" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/karate-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Hana S.’s phone: Grading · Karate juniors, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "Your belt, your stripes, your grading",
      body: "The card shows the belt and its stripes first, then kihon, kata and kumite. Below the age the academy sets, the belt stays and the numbers go.",
      points: [
        { text: "Your belt and stripes as they are earned" },
        { text: "The kata your instructor shared, step by step" },
        { text: "Student of the month on your record" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Hana S., Karate · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/karate-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Hana S., Karate · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "A syllabus your instructors teach from",
      body: "Build a curriculum for each belt and age group, with kata as a sequence of steps, shared with students so they practise the same steps at home.",
      points: [
        { text: "Kata as a sequence: technique, stance, side, reps and a cue for each step" },
        { text: "Starter drills to copy, such as Heian Shodan, first half" },
        { text: "Shared with students, so they practise at home" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for karate: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/karate-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for karate: Session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Drafts the instructor approves",
      body: "The assistant can draft the next step of a kata. Nothing is kept until the instructor says yes.",
      points: [
        { text: "The next step of a kata drafted by the assistant", status: "beta" },
        {
          text: "Live bout scoring: yuko, waza-ari and ippon on the instructor’s phone",
        },
        { text: "Kumite can be switched off for students who do not spar yet" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for karate waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/karate-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for karate waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Belts and gradings",
      title: "From white belt to black, on the record",
      body: "Stripes are earned in class. A grading moves the belt. Every step is kept with its date, so a student’s history never changes when the timetable does.",
      points: [
        { text: "Eight belts, with 0 to 3 stripes inside each" },
        {
          text: "A pass moves the card to the next belt with no stripes; anything else leaves it as it is",
        },
        { text: "The examiner and the date stay with the result" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Coaching › Gradings for karate: Gradings",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/karate-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coaching › Gradings for karate: Gradings",
      },
    },
  ],
  lift: LIFT_KARATE,
  words: {
    title: "Gradings, classes and the dojo",
    lede: "Every screen, message and receipt uses karate’s own words. Rename any of them for your dojo; how grading works never changes.",
    example:
      "Saturday’s grading in the dojo: each class grades in turn, student of the month announced after.",
    caption: "How a grading reminder reads for karate",
    column: "In martial arts",
    rows: ["event", "training", "venue", "score", "squad", "position", "mvp"],
    training: "Training session",
  },
  measured: {
    title: "Belts, stripes and techniques",
    facts: [
      {
        title: "Belt and stripes",
        body: "Eight belts, white, yellow, orange, green, blue, purple, brown and black, with 0 to 3 stripes inside each.",
      },
      {
        title: "Three techniques",
        body: `Kihon for basics, kata for forms and kumite for sparring, each rated ${"from " + scale("karate")} against the student’s age group.`,
      },
      {
        title: "Fitness tests",
        body: "Sit and reach, vertical jump and a 20 m sprint show fitness over time. They never move the belt.",
      },
    ],
  },
  faq: {
    title: "Martial arts questions",
    items: [
      {
        q: "Do you support taekwondo, judo or jiu-jitsu?",
        a: "Karate is built in today. Other martial arts run on the universal profile now, with classes, registers and payments, and get the belt card when they are built in.",
      },
      {
        q: "Is grading history kept?",
        a: "Yes. Every belt and stripe is recorded with its date, the examiner and the result, and history never changes when the timetable does.",
      },
      {
        q: "Can we switch kumite off?",
        a: "Yes. Kumite can be switched off for students who do not spar yet; their card then shows kihon and kata.",
      },
    ],
  },
  cta: {
    eyebrow: "Karate and martial arts",
    title: "Bring your dojo",
    body: "See Academorix with your own classes, belts and grading days in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ volleyball (LandSportVolleyball) */

const VOLLEYBALL: SportPage = {
  slug: "volleyball",
  name: "Volleyball",
  pictogram: "sport-volleyball",
  theme: { heroVariant: "courtPerspective", motif: "grid", tint: "team", motion: "rally" },
  summary: "Squads and rotations, matches decided in sets and a rating card approved by the coach.",
  tagline: "Rating cards, rotations and sets",
  hero: {
    eyebrow: "Volleyball",
    title: "Stop redrawing the rotation on a whiteboard",
    mark: "whiteboard",
    body: "Squads and rotations, matches decided in sets, league tables with sets won and lost, and a rating card built from serve, reception, setting, attack, block and defence.",
    stage: {
      frame: "stage",
      src: "/shots/sports/volleyball-hero.webp",
      width: 1600,
      height: 623,
      alt: "A volleyball court board with six players in rotation and the libero on the bench",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/volleyball-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "A volleyball court board with six players in rotation and the libero on the bench",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "The line-up and the rotation",
      body: "Pick six and a libero, mark the register at the court side, and rate after the match.",
      points: [
        { text: "Six on court, with the libero on the board" },
        { text: "Setter, outside hitter, opposite, middle blocker or libero on every profile" },
        { text: "Rate serve, reception, setting, attack, block and defence" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/volleyball-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: the register for a volleyball session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/volleyball-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: the register for a volleyball session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Courts booked, squads full",
      body: "Training and matches on one court calendar, with a capacity on every session.",
      points: [
        { text: "Training and matches on one court calendar" },
        { text: "A capacity on every session, so a court never overbooks" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/volleyball-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for volleyball, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/volleyball-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for volleyball, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Match day, sorted",
      body: "Where, when and who drives, with the result and the set scores after.",
      points: [
        { text: "Where and when, with the court number" },
        { text: "Reply going or not going in one tap" },
        { text: "The score the moment the coach saves it" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/volleyball-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Layla H.’s phone: Match · League round 4, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "A card that grows",
      body: `Six ratings and a position, against what is expected at your age. The overall is the average; ${tierLine(false)}`,
      points: [
        { text: "Families see the card only after the coach approves it" },
        { text: "The position kept on the profile" },
        { text: "Turns over to show the season’s attendance and notes" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/volleyball-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Layla H., Volleyball · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/volleyball-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Layla H., Volleyball · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Draw the rotation on your court",
      body: "A court board with six positions and the libero bench, drawn in steps you can play back and share with the squad.",
      points: [
        { text: "Six positions and the libero on one board" },
        { text: "Serve receive, rotations and set plays drawn in steps" },
        { text: "Session plans from the drill library, block by block" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/volleyball-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for volleyball: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/volleyball-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for volleyball: Session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Suggestions the coach approves",
      body: "Test results can suggest a rating change. Nothing moves a card until the coach says yes.",
      points: [
        { text: "A vertical jump or sprint best can suggest a card change" },
        { text: "The coach approves every suggestion, one writer" },
        { text: "Video analysis for volleyball", ...comingStatusOf("video_analysis") },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/volleyball-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for volleyball waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/volleyball-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for volleyball waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Matches and tables",
      title: "Matches decided in sets",
      body: "A match is won in sets. A win earns 3 points and a loss none; there are no draws. League tables rank by points, then wins, then the ratio of sets won to sets lost.",
      points: [
        { text: "Leagues, cups and tournaments across the academy" },
        { text: "Results entered once, on the phone, at the court side" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/volleyball-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Competitions › Matches and tables for volleyball: Matches and tables",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/volleyball-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Competitions › Matches and tables for volleyball: Matches and tables",
      },
    },
  ],
  lift: LIFT_VOLLEYBALL,
  words: {
    title: "Volleyball words, everywhere",
    lede: "Every screen, message and receipt uses volleyball’s own words. Rename any of them for your academy; how volleyball is scored never changes.",
    example:
      "Thursday training on Court 2: serve and reception first, then a practice match to 3 sets. Layla, bring your knee pads.",
    caption: "How a reminder reads for families",
    column: "In volleyball",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "What coaches assess",
    facts: [
      {
        title: `${Spell(ratings("volleyball"))} ratings`,
        body: `Serve, reception, setting, attack, block and defence, each rated ${"from " + scale("volleyball")} by the coach. Typed ratings are versioned, so this term’s record stays this term’s.`,
      },
      {
        title: "Position",
        body: "Setter, outside hitter, opposite, middle blocker or libero, kept on the profile.",
      },
      {
        title: "Fitness tests",
        body: "A 20 m sprint, the 505 agility test and a vertical jump, for every age.",
      },
    ],
  },
  faq: {
    title: "Volleyball questions",
    items: [
      {
        q: "Is volleyball built in, or on the universal profile?",
        a: "Built in. Volleyball has its own words, rating card and court board in Academorix, the same for every academy that runs it.",
      },
      {
        q: "Do 3-2 wins earn different points?",
        a: `Not yet. Every win earns ${VB.competition.points.win} points and a loss none, however many sets it took.`,
      },
      {
        q: "How are league tables ranked?",
        a: "By points, then wins, then the ratio of sets won to sets lost.",
      },
    ],
  },
  cta: {
    eyebrow: "Volleyball",
    title: "Bring your volleyball programme",
    body: "See Academorix with your own squads, courts and league in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ handball (LandSportHandball) */

const HANDBALL: SportPage = {
  slug: "handball",
  name: "Handball",
  pictogram: "sport-handball",
  theme: { heroVariant: "keyArc", motif: "grid", tint: "team", motion: "ballArc" },
  summary:
    "Squads of seven, goals for and against, 7-metre throws and a rating card approved by the coach.",
  tagline: "Rating cards, squads and matches",
  hero: {
    eyebrow: "Handball",
    title: "Stop shouting positions across the court",
    mark: "court",
    body: "Squads of seven, goals for and against, 7-metre throws to settle a cup, and a rating card built from throwing, passing, ball handling, defending and speed.",
    stage: {
      frame: "stage",
      src: "/shots/sports/handball-hero.webp",
      width: 1600,
      height: 623,
      alt: "A handball court board: seven attackers around the 9 metre line",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/handball-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "A handball court board: seven attackers around the 9 metre line",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Line-ups by position",
      body: "Goalkeeper, wings, backs and pivot on one board, with the register marked at the court side.",
      points: [
        { text: "GK, LW, LB, CB, RB, RW and PV on one board" },
        { text: "The register marked at the court side" },
        { text: "Rate throwing, passing, ball handling, defending and speed" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/handball-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: the register for a handball session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/handball-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: the register for a handball session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Courts booked, squads full",
      body: "Training and matches on one court calendar, with a capacity on every session.",
      points: [
        { text: "Training and matches on one court calendar" },
        { text: "A capacity on every session, so a court never overbooks" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/handball-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for handball, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/handball-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for handball, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Match day, sorted",
      body: "Where, when and who drives, with the result and the scorers after.",
      points: [
        { text: "Where and when, with the court number" },
        { text: "Reply going or not going in one tap" },
        { text: "The score the moment the coach saves it" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/handball-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Idris B.’s phone: Match · League round 5, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "A card that grows",
      body: `Five ratings, a position and your throwing hand, against what is expected at your age. ${tierLine(true)}`,
      points: [
        { text: "Families see the card only after the coach approves it" },
        { text: "The position and throwing hand kept on the profile" },
        { text: "Turns over to show the season’s attendance and notes" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/handball-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Idris B., Handball · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/handball-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Idris B., Handball · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Draw the attack on your court",
      body: "A court board with seven positions, the 6 m and 9 m lines and the 7 m mark, drawn in steps you can play back and share with the squad.",
      points: [
        { text: "Seven positions on one board, goalkeeper included" },
        { text: "Attacks and defences drawn in steps" },
        { text: "Session plans from the drill library, block by block" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/handball-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for handball: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/handball-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for handball: Session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Suggestions the coach approves",
      body: "Test results can suggest a rating change. Nothing moves a card until the coach says yes.",
      points: [
        { text: "A sprint or jump best can suggest a card change" },
        { text: "The coach approves every suggestion, one writer" },
        { text: "Video analysis for handball", ...comingStatusOf("video_analysis") },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/handball-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for handball waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/handball-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for handball waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Matches and tables",
      title: "Goals, draws and 7-metre throws",
      body: "A win earns 2 points and a draw 1. League tables rank by points, then head-to-head, goal difference and goals scored. A cup match level at the end is settled by 7-metre throws.",
      points: [
        { text: "Leagues, cups and tournaments across the academy" },
        { text: "Results entered once, on the phone, at the court side" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/handball-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Competitions › Matches and tables for handball: Matches and tables",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/handball-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Competitions › Matches and tables for handball: Matches and tables",
      },
    },
  ],
  lift: LIFT_HANDBALL,
  words: {
    title: "Handball words, everywhere",
    lede: "Every screen, message and receipt uses handball’s own words. Rename any of them for your academy; how handball is scored never changes.",
    example:
      "Saturday match at 10:00 on Court 1 against Corniche Handball. Arrive by 09:30 for the warm-up. Idris starts at left back.",
    caption: "How a reminder reads for families",
    column: "In handball",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "What coaches assess",
    facts: [
      {
        title: `${Spell(ratings("handball"))} ratings`,
        body: `Throwing, passing, ball handling, defending and speed, each rated ${"from " + scale("handball")} by the coach and versioned, so this term’s record stays this term’s.`,
      },
      {
        title: "Position and hand",
        body: "GK, LW, LB, CB, RB, RW or PV, and the throwing hand, right or left, kept on the profile.",
      },
      {
        title: "Fitness tests",
        body: "A 20 m sprint, the 505 agility test and a vertical jump; from 12, the Yo-Yo intermittent recovery test too.",
      },
    ],
  },
  faq: {
    title: "Handball questions",
    items: [
      {
        q: "Is handball built in, or on the universal profile?",
        a: "Built in. Handball has its own words, rating card and court board in Academorix, the same for every academy that runs it.",
      },
      {
        q: "How are cup matches settled?",
        a: `A cup match level at the end is settled by 7-metre throws. In a league, a draw stands and earns ${HB.competition.points.draw ?? 0} point.`,
      },
      {
        q: "What is the rating card built from?",
        a: `Throwing, passing, ball handling, defending and speed, each rated ${"from " + scale("handball")} by the coach, with the position and the throwing hand on the profile.`,
      },
    ],
  },
  cta: {
    eyebrow: "Handball",
    title: "Bring your handball programme",
    body: "See Academorix with your own squads, courts and league in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ padel (LandSportNew) */

const PADEL: SportPage = {
  slug: "padel",
  name: "Padel",
  pictogram: "sport-padel",
  theme: {
    heroVariant: "courtPerspective",
    motif: "tennisCourt",
    tint: "individual",
    motion: "rally",
  },
  summary: "Practice groups, matches in pairs, a ladder to climb and a rating card with a side.",
  tagline: "Ladders, pairs and courts",
  hero: {
    eyebrow: "Padel",
    title: "A ladder nobody argues about",
    mark: "argues",
    body: "Practice groups by level, matches in pairs, a ladder players can climb, and a rating card built from serve, volley, bandeja, wall play and movement.",
    stage: {
      frame: "stage",
      src: "/shots/sports/padel-hero.webp",
      width: 1600,
      height: 623,
      alt: "A padel court board: a serve off the back glass",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/padel-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "A padel court board: a serve off the back glass",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Groups, pairs and a fair ladder",
      body: "Practice groups by level, private lessons in between, and ladder results entered after each match.",
      points: [
        { text: "Practice groups by level, private lessons in between" },
        { text: "Ladder results entered after each match" },
        { text: "Rate serve, volley, bandeja, wall play and movement" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: the register for a padel session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/padel-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: the register for a padel session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Courts booked, groups full",
      body: "Group practice and private lessons on one court calendar, with a capacity on every session and memberships billed on their own.",
      points: [
        { text: "Group practice and private lessons on one court calendar" },
        { text: "A capacity on every session, so a court never overbooks" },
        { text: "Memberships and term fees billed on their own" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for padel, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/padel-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for padel, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Which court, which coach, what next",
      body: "Practice times and court numbers with changes sent to you, ladder place and recent results, and fees and receipts in one place.",
      points: [
        { text: "Practice times and court numbers, with changes sent to you" },
        { text: "Ladder place and recent results" },
        { text: "Fees and receipts in one place" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/padel-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Fatima N.’s phone: Practice · Court 3, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "Your side, your rating, your next match",
      body: "Five ratings, your place on the ladder and the side you play. Below the age the academy sets, players see the tier and badges, with no numbers and no ladder place.",
      points: [
        { text: "Where you sit on the ladder, and who you can challenge" },
        { text: "Your strongest and weakest stroke" },
        { text: "Your side, right or left, on your card" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Fatima N., Padel · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/padel-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Fatima N., Padel · 2026/27, Silver, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Drills drawn on a padel court",
      body: "A field board on the padel court, glass and all: players, cones, the serve and the ball’s path, drawn in steps and shared with the group.",
      points: [
        { text: "Serve from the right side, serve from the left side, and the return" },
        { text: "Cones, disc markers and balls for every drill" },
        { text: "Session plans from the drill library, block by block" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for padel: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/padel-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for padel: Session plan",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Suggestions the coach approves",
      body: "Test results can suggest a rating change. Nothing moves a card until the coach says yes.",
      points: [
        { text: "A sprint or spider-drill best can suggest a card change" },
        { text: "Ladder places come from match results, never typed by hand" },
        { text: "Live scoring, pair against pair, on the coach’s phone" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for padel waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/padel-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for padel waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Session plan",
      title: "A session plan for pairs and sets",
      body: "Padel is played in pairs and decided in sets. Lay out each session on its court: the drills, who partners whom and the short sets to finish. The group sees the plan before they arrive.",
      points: [
        { text: "Drills, pairs and short sets with minutes and court numbers" },
        { text: "The coach changes the pairs round and everyone is told" },
        { text: "Every set score kept with the session" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Schedule › Session plan for padel: Session plan",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/padel-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Session plan for padel: Session plan",
      },
    },
  ],
  lift: LIFT_PADEL,
  words: {
    title: "Matches, practice and sides",
    lede: "Every screen, message and receipt uses padel’s own words. Rename any of them for your academy; how padel is scored never changes.",
    example:
      "Thursday’s practice on Court 3: the group plays short sets in pairs after the drills.",
    caption: "How a practice reminder reads for padel",
    column: "In padel",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "Strokes, movement and the side you play",
    facts: [
      {
        title: "Four strokes",
        body: `Serve, volley, bandeja and wall play, each rated ${"from " + scale("padel")} by the player’s coach.`,
      },
      {
        title: "Movement and side",
        body: `Movement rated ${"from " + scale("padel")}, and the side the player plays, right or left, kept on the profile.`,
      },
      {
        title: "Fitness tests",
        body: "A 20 m sprint and the spider drill, at every age. A new best can suggest a card change.",
      },
    ],
  },
  faq: {
    title: "Padel questions",
    items: [
      {
        q: "Is padel built in, or on the universal profile?",
        a: "Built in. Padel has its own words, ladder card and court board in Academorix, the same for every academy that runs it.",
      },
      {
        q: "How does the ladder decide places?",
        a: "Anyone may challenge a player a few places above. A challenger who wins takes the place; the academy sets how far a challenge reaches and how long players have to play.",
      },
      {
        q: "Can we run padel and tennis together?",
        a: "Yes. Padel and tennis are two sports in one academy, each with its own words, card and court board, on one family account and one set of fees.",
      },
    ],
  },
  cta: {
    eyebrow: "Padel",
    title: "Bring your padel programme",
    body: "See Academorix with your own groups, courts and ladder in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ athletics (LandSportAthletics) */

const ATHLETICS: SportPage = {
  slug: "athletics",
  name: "Athletics",
  pictogram: "sport-athletics",
  theme: { heroVariant: "trackCurve", motif: "track", tint: "individual", motion: "sprint" },
  summary: "Squads and meets, times and distances, and personal bests for every event.",
  tagline: "Best marks and events",
  hero: {
    eyebrow: "Athletics",
    title: "Stop copying times from a stopwatch into a spreadsheet",
    mark: "spreadsheet",
    body: "Squads and meets, times and distances, personal bests for every event, and heats with lanes drawn before the gun.",
    stage: {
      frame: "stage",
      src: "/shots/sports/athletics-hero.webp",
      width: 1600,
      height: 623,
      alt: "Heat 2 of a 100 m race: six lanes, each with an athlete and a best time",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/athletics-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "Heat 2 of a 100 m race: six lanes, each with an athlete and a best time",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Squads, events and marks",
      body: "Mark the register at the track side, record each time and distance as it happens, and see the personal best the moment it is beaten.",
      points: [
        { text: "Times and distances recorded on the phone, at the track side" },
        { text: "Event group on every profile: sprints, jumps, throws and more" },
        { text: "Personal bests for 100 m, 200 m, 400 m, long jump and high jump" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/athletics-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: Register · U14 Squad, Monday for a athletics session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/athletics-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: Register · U14 Squad, Monday for a athletics session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "Track booked, squads full",
      body: "Training and meets on one calendar for the track and the field, with a capacity on every session.",
      points: [
        { text: "Training and meets on one track and field calendar" },
        { text: "A capacity on every session, so a squad never overfills" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/athletics-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for athletics, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/athletics-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for athletics, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Meet day, sorted",
      body: "Where, when and which events, with the times and distances after.",
      points: [
        { text: "Where and when, with the events on the day" },
        { text: "Reply going or not going in one tap" },
        { text: "The result the moment the coach saves it" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/athletics-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Musa A.’s phone: Meet · Schools meet, day 1, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "Beat your own last mark",
      body: "Best times for 100 m, 200 m and 400 m, and your best long jump, with your event group beside them. Lower is better for times, so there is no tier: the card moves when a best does.",
      points: [
        { text: "Your best marks, to the hundredth" },
        { text: "Improvement since your last best" },
        { text: "Your next training session and meet" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/athletics-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Idris K., Personal bests, Sprints, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/athletics-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Idris K., Personal bests, Sprints, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Build the session as sets",
      body: "Write a track session as sets: distance, reps, pace and recovery for each block, shared with the squad so everyone runs the same session.",
      points: [
        { text: "Sets with distance, reps, target pace and recovery" },
        { text: "Starter sessions to copy, such as 6 × 200 m and hill reps" },
        { text: "Shared with the squad, so they know the session before they arrive" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/athletics-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for athletics: Tuesday track session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/athletics-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for athletics: Tuesday track session",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Suggestions the coach approves",
      body: "Results from a meet or a time trial arrive as suggestions. Nothing moves a card until the coach says yes.",
      points: [
        { text: "A meet result or a time trial can suggest a new best" },
        { text: "The coach approves every suggestion, one writer" },
        { text: "Video analysis for athletics", ...comingStatusOf("video_analysis") },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/athletics-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for athletics waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/athletics-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for athletics waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Meets and points",
      title: "Meets scored by placing",
      body: "Each event earns placing points, from 8 for first down to 1 for eighth, and the team total decides the meet. Ties go to the team with more first places.",
      points: [
        { text: "Meets and leagues across the academy" },
        { text: "Times and distances entered once, on the phone, at the track side" },
        { text: "Families see the result the moment the coach saves it" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/athletics-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Schools meet team points for athletics: Schools meet team points",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/athletics-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schools meet team points for athletics: Schools meet team points",
      },
    },
  ],
  lift: LIFT_ATHLETICS,
  words: {
    title: "Athletics words, everywhere",
    lede: "Every screen, message and receipt uses athletics’s own words. Rename any of them for your academy; how athletics is scored never changes.",
    example:
      "Saturday meet at the track: 100 m heat 2 at 08:40, long jump from 09:30. Musa, bring your spikes.",
    caption: "How a reminder reads for families",
    column: "In athletics",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "What coaches assess",
    facts: [
      {
        title: "Personal bests",
        body: "100 m, 200 m and 400 m as times, and long jump and high jump as distances. Lower is better for times, higher for distances.",
      },
      {
        title: "Event group",
        body: "Sprints, middle distance, distance, jumps, throws or combined, kept on the profile.",
      },
      {
        title: "Fitness tests",
        body: "A 20 m sprint, a vertical jump and the 505 agility test, for every age.",
      },
    ],
  },
  faq: {
    title: "Athletics questions",
    items: [
      {
        q: "Is athletics built in, or on the universal profile?",
        a: "Built in. Athletics has its own words, personal bests board and track and field marks in Academorix, the same for every academy that runs it.",
      },
      {
        q: "Are times and distances both recorded?",
        a: "Yes. Track events are recorded as times, where lower is better, and jumps and throws as distances, where higher is better.",
      },
      {
        q: "How are meets scored?",
        a: "Each event earns placing points, from 8 for first down to 1 for eighth, and the team total decides the meet.",
      },
    ],
  },
  cta: {
    eyebrow: "Athletics",
    title: "Bring your athletics programme",
    body: "See Academorix with your own squads, track and meets in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------------------ gymnastics (LandSportGymnastics) */

const GYMNASTICS: SportPage = {
  slug: "gymnastics",
  name: "Gymnastics",
  pictogram: "sport-gymnastics",
  theme: { heroVariant: "apparatus", motif: "floor", tint: "youth", motion: "levelFill" },
  summary: "Squads by level, apparatus rotations, skills signed off and a level card.",
  tagline: "Levels and apparatus",
  hero: {
    eyebrow: "Gymnastics",
    title: "Stop signing skills off on a paper checklist",
    mark: "checklist",
    body: "Squads by level, rotations across floor, vault, bars and beam, skills signed off by the coach, and a level card that moves when they say.",
    stage: {
      frame: "stage",
      src: "/shots/sports/gymnastics-hero.webp",
      width: 1600,
      height: 623,
      alt: "A gym floor plan with four stations, floor, vault, beam and bars, and arrows showing the rotation",
    },
    stagePhone: {
      frame: "stage",
      src: "/shots/sports/gymnastics-hero-phone.webp",
      width: 1170,
      height: 1353,
      alt: "A gym floor plan with four stations, floor, vault, beam and bars, and arrows showing the rotation",
    },
  },
  topics: [
    {
      anchor: "for-coaches",
      label: "For coaches",
      title: "Levels, rotations and skills",
      body: "Plan the rotation, mark the register at the mat side, and sign off a skill the moment it is landed.",
      points: [
        { text: "Rotations planned across floor, vault, bars and beam" },
        { text: "Discipline on every profile: artistic, rhythmic, trampoline or acrobatic" },
        { text: "Skills signed off on each apparatus, by the coach" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/gymnastics-for-coaches.webp",
        width: 1600,
        height: 1121,
        alt: "Schedule › Register: Register · Level 4, Wednesday for a gymnastics session, each player marked present, late or absent",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/gymnastics-for-coaches-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Schedule › Register: Register · Level 4, Wednesday for a gymnastics session, each player marked present, late or absent",
      },
    },
    {
      anchor: "for-the-academy",
      label: "For the academy",
      title: "The gym booked, squads full",
      body: "Training and competitions on one gym calendar, with a capacity on every session.",
      points: [
        { text: "Training and competitions on one gym calendar" },
        { text: "A capacity on every session, so the apparatus never queues" },
        { text: "Term fees and receipts in one ledger" },
      ],
      works: ["stripe", "resend", "unifonic"],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/gymnastics-for-the-academy.webp",
        width: 1600,
        height: 1121,
        alt: "Sessions this week for gymnastics, with the capacity and places taken on every session",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/gymnastics-for-the-academy-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Sessions this week for gymnastics, with the capacity and places taken on every session",
      },
    },
    {
      anchor: "for-families",
      label: "For families",
      title: "Competition day, sorted",
      body: "Where, when and what to wear, with the scores after.",
      points: [
        { text: "Where and when, with the warm-up time" },
        { text: "Reply going or not going in one tap" },
        { text: "The scores the moment the coach saves them" },
      ],
      shot: {
        frame: "phone",
        src: "/shots/sports/gymnastics-for-families.webp",
        width: 1080,
        height: 2331,
        alt: "Maya H.’s phone: Competition · Spring cup, with a one-tap reply",
      },
    },
    {
      anchor: "for-athletes",
      label: "For athletes",
      title: "Level up, skill by skill",
      body: "Your level from 1 to 10, and the skills you have passed on floor, vault, bars and beam. There is no tier: the card moves when your coach signs a skill off.",
      points: [
        { text: "The skills passed on each apparatus" },
        { text: "Your discipline kept on the profile" },
        { text: "Your next training session and competition" },
      ],
      dark: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/gymnastics-for-athletes.webp",
        width: 1600,
        height: 1170,
        alt: "Maya H., Level card, Level 4, Artistic, beside a suggestion waiting for the coach",
        theme: "dark",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/gymnastics-for-athletes-phone.webp",
        width: 1050,
        height: 1833,
        alt: "Maya H., Level card, Level 4, Artistic, beside a suggestion waiting for the coach",
        theme: "dark",
      },
    },
    {
      anchor: "coach-studio",
      label: "Coach Studio",
      title: "Teach every skill step by step",
      body: "A technique sequence for each skill, with a cue and a tempo on every step, shared with the squad so they practise the same steps at home.",
      points: [
        { text: "Skills as a sequence: position, cue and tempo for each step" },
        { text: "Starter sequences to copy, such as the cartwheel on beam" },
        { text: "Shared with the squad, so they practise at home" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/gymnastics-coach-studio.webp",
        width: 1600,
        height: 1121,
        alt: "Coach Studio for gymnastics: Cartwheel on beam",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/gymnastics-coach-studio-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Coach Studio for gymnastics: Cartwheel on beam",
      },
    },
    {
      anchor: "ai-and-analysis",
      label: "AI and analysis",
      title: "Skills the coach signs off",
      body: "A skill seen in training can arrive as a suggestion. Nothing moves a level card until the coach says yes.",
      points: [
        { text: "A skill seen on video can suggest a sign-off" },
        { text: "The coach approves every suggestion, one writer" },
        { text: "Video analysis for gymnastics", ...comingStatusOf("video_analysis") },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/gymnastics-ai-and-analysis.webp",
        width: 1600,
        height: 1121,
        alt: "Suggestions for gymnastics waiting for the coach's approval",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/gymnastics-ai-and-analysis-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Suggestions for gymnastics waiting for the coach's approval",
      },
    },
    {
      anchor: "feature",
      label: "Competitions",
      title: "Judged on difficulty and execution",
      body: "A routine is scored by a panel on difficulty and execution, apparatus by apparatus. Placings earn points, from 9 for first down to 1 for eighth, and ties go to the team with more firsts.",
      points: [
        { text: "Competitions across the academy, scored apparatus by apparatus" },
        { text: "Scores entered once, on the phone, at the mat side" },
        { text: "Families see the scores the moment the coach saves them" },
      ],
      flip: true,
      shot: {
        frame: "stage",
        src: "/shots/sports/gymnastics-feature.webp",
        width: 1600,
        height: 1072,
        alt: "Spring cup, Level 4 team scores for gymnastics: Spring cup, Level 4 team scores",
      },
      shotPhone: {
        frame: "stage",
        src: "/shots/sports/gymnastics-feature-phone.webp",
        width: 1170,
        height: 1203,
        alt: "Spring cup, Level 4 team scores for gymnastics: Spring cup, Level 4 team scores",
      },
    },
  ],
  lift: LIFT_GYMNASTICS,
  words: {
    title: "Gymnastics words, everywhere",
    lede: "Every screen, message and receipt uses gymnastics’s own words. Rename any of them for your academy; how gymnastics is scored never changes.",
    example:
      "Wednesday training in the gym: floor first, then beam, with the cartwheel sequence on the low beam. Maya, bring your grips.",
    caption: "How a reminder reads for families",
    column: "In gymnastics",
    rows: ["event", "training", "venue", "score", "mvp", "squad", "position"],
    training: "Training session",
  },
  measured: {
    title: "What coaches assess",
    facts: [
      {
        title: "Level and skills",
        body: "A level from 1 to 10, and the skills passed out of 8 on floor, 6 on vault, 7 on bars and 8 on beam. The coach signs each one off.",
      },
      {
        title: "Discipline",
        body: "Artistic, rhythmic, trampoline or acrobatic, kept on the profile.",
      },
      { title: "Fitness tests", body: "Sit and reach and a vertical jump, for every age." },
    ],
  },
  faq: {
    title: "Gymnastics questions",
    items: [
      {
        q: "Is gymnastics built in, or on the universal profile?",
        a: "Built in. Gymnastics has its own words, level card and apparatus plan in Academorix, the same for every academy that runs it.",
      },
      {
        q: "Who signs a skill off?",
        a: "The coach. A skill counts on the level card only once the coach signs it off.",
      },
      {
        q: "How are competitions scored?",
        a: "A panel scores each routine on difficulty and execution, apparatus by apparatus. Placings earn points, from 9 for first down to 1 for eighth.",
      },
    ],
  },
  cta: {
    eyebrow: "Gymnastics",
    title: "Bring your gymnastics programme",
    body: "See Academorix with your own squads, gym and competitions in a 30-minute demo.",
  },
};

/* ------------------------------------------------------------------- the index screens */

const SHOT_INDEX_HERO: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-hero.webp",
  width: 1600,
  height: 623,
  alt: "Sport surfaces: a pitch, a pool, a tennis court, a basketball court, a mat and a track",
};
const SHOT_INDEX_HERO_PHONE: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-hero-phone.webp",
  width: 1170,
  height: 1683,
  alt: "Sport surfaces: a pitch, a pool, a tennis court, a basketball court, a mat and a track",
};
const SHOT_INDEX_SPORTS: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-sports-you-run.webp",
  width: 1600,
  height: 1121,
  alt: "Settings › Sports: the sports the academy runs switched on, each with its own words, and the rest ready to switch on",
};
const SHOT_INDEX_SPORTS_PHONE: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-sports-you-run-phone.webp",
  width: 1170,
  height: 1203,
  alt: "Settings › Sports: the sports the academy runs switched on, each with its own words, and the rest ready to switch on",
};
const SHOT_INDEX_CARDS: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-cards.webp",
  width: 1600,
  height: 561,
  alt: "Four player cards side by side: a football rating card, a swimming card of best times, a karate belt card and a gymnastics level card",
  theme: "dark",
};
const SHOT_INDEX_CARDS_PHONE: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-cards-phone.webp",
  width: 1170,
  height: 1263,
  alt: "Four player cards side by side: a football rating card, a swimming card of best times, a karate belt card and a gymnastics level card",
  theme: "dark",
};
const SHOT_INDEX_YOUR_SPORT: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-your-sport.webp",
  width: 1600,
  height: 1121,
  alt: "Settings › Words on the universal profile: Match renamed Fixture, Training renamed Session, Pitch renamed Ground and Squad renamed Team",
};
const SHOT_INDEX_YOUR_SPORT_PHONE: ProductShot = {
  frame: "stage",
  src: "/shots/sports/index-your-sport-phone.webp",
  width: 1170,
  height: 1203,
  alt: "Settings › Words on the universal profile: Match renamed Fixture, Training renamed Session, Pitch renamed Ground and Squad renamed Team",
};
/** Every surface drawing is captured at the same size (the index card's picture). */
const SURFACE_SIZE = [1152, 453] as const;

const BY_KEY: Record<SportKey, SportPage | undefined> = {
  football: FOOTBALL,
  swimming: SWIMMING,
  tennis: TENNIS,
  basketball: BASKETBALL,
  karate: KARATE,
  volleyball: VOLLEYBALL,
  handball: HANDBALL,
  padel: PADEL,
  athletics: ATHLETICS,
  gymnastics: GYMNASTICS,
  generic: undefined,
};

/** A page for every registry sport, in registry order. */
const SPORT_PAGES: SportDoc[] = REGISTRY_SPORTS.map((k) => BY_KEY[k])
  .filter((m): m is SportPage => Boolean(m))
  .map(toDoc);

/* --------------------------------------------------------------------------- the index */

/** What each registry sport's surface drawing shows, for people who cannot see it. */
const SURFACE_ALT: Partial<Record<SportKey, string>> = {
  football: "Football pitch",
  swimming: "Swimming pool",
  tennis: "Tennis court",
  basketball: "Basketball court",
  karate: "Karate mat",
  volleyball: "Volleyball court",
  handball: "Handball court",
  padel: "Padel court",
  athletics: "Athletics track",
  gymnastics: "Gymnastics floor",
};

const surface = (k: SportKey, w: number, h: number): ProductShot => ({
  frame: "stage",
  src: `/shots/sports/surface-${k}.webp`,
  width: w,
  height: h,
  alt: SURFACE_ALT[k] ?? "Sport surface",
});

/** The index cards (LandSports v2), in the board's order: the line about the card and its chips. */
const DIRECTORY: { sport: SportKey; card: string; tags: string[] }[] = [
  {
    sport: "football",
    card: `Rating card: ${Spell(ratings("football")).toLowerCase()} ratings and a tier`,
    tags: ["Formations", "Line-ups", "League tables"],
  },
  {
    sport: "swimming",
    card: "Lane card: best 50 m time in each stroke",
    tags: ["Time trials", "League tables", "Drills"],
  },
  {
    sport: "tennis",
    card: `Rating card: ${Spell(ratings("tennis")).toLowerCase()} ratings and a tier`,
    tags: ["Tactics board", "Brackets", "Drills"],
  },
  {
    sport: "basketball",
    card: "Rating card with a stat line",
    tags: ["Tactics board", "Shot map", "League tables"],
  },
  {
    sport: "karate",
    card: "Belt card: belt, stripes and ratings",
    tags: ["Belt gradings", "Drills"],
  },
  {
    sport: "volleyball",
    card: "Rating card and a tier",
    tags: ["Tactics board", "Line-ups", "Brackets"],
  },
  {
    sport: "handball",
    card: "Rating card and a tier",
    tags: ["Tactics board", "Line-ups", "League tables"],
  },
  {
    sport: "padel",
    card: "Rating card and a tier",
    tags: ["Tactics board", "Brackets", "League tables"],
  },
  {
    sport: "athletics",
    card: "Best marks: times and distances",
    tags: ["Track and field marks", "Time trials", "Meets"],
  },
  {
    sport: "gymnastics",
    card: "Level card by discipline",
    tags: ["Skills sign-off", "Technique sequences"],
  },
];

const SPORTS_INDEX: PageDoc = {
  _type: "page",
  _id: "page.sports",
  slug: "sports",
  path: "/sports",
  title: "Sports",
  seo: {
    title: "Every sport, its own card",
    description: `${Spell(SPORT_COUNT)} sports built into Academorix, each with its own words, player card and coaching board. Any other sport runs on the universal profile.`,
  },
  sections: [
    {
      _type: "sportPageHero",
      _key: "hero",
      anchor: "overview",
      eyebrow: "Sports",
      title: "Stop renaming every screen for your sport",
      titleMark: "sport",
      body: `${Spell(SPORT_COUNT)} sports are built into Academorix, each with its own words, player card and coaching board. Any other sport runs on the universal profile, in the words you choose.`,
      ctas: [DEMO, { label: "Run any other sport", href: "#your-sport", variant: "secondary" }],
      stage: SHOT_INDEX_HERO,
      stagePhone: SHOT_INDEX_HERO_PHONE,
    },
    {
      _type: "sportTopic",
      _key: "your-sports",
      anchor: "your-sports",
      label: "Sports you run",
      title: "Switch on the sports you run",
      body: "Each sport comes with its own words, which you can rename, and its own player card. Turn on the ones your academy runs; the rest stay out of the way.",
      points: [
        { text: "Football, swimming and karate on, in the same academy" },
        { text: "Words, cards and boards change with the sport" },
        { text: "Set up a sport that is not here on the universal profile" },
      ],
      shot: SHOT_INDEX_SPORTS,
      shotPhone: SHOT_INDEX_SPORTS_PHONE,
    },
    {
      _type: "sportDirectory",
      _key: "built-in",
      anchor: "built-in",
      eyebrow: "Every sport, its own card",
      title: `${Spell(SPORT_COUNT)} sports, built in`,
      lede: "The words below are what coaches, families and athletes see: the event, the session, the venue and the group.",
      items: DIRECTORY.filter((d) => REGISTRY_SPORTS.includes(d.sport)).map((d) => ({
        sport: d.sport,
        card: d.card,
        linkLabel: `See ${sport(d.sport).name.toLowerCase()}`,
        tags: d.tags,
        shot: surface(d.sport, SURFACE_SIZE[0], SURFACE_SIZE[1]),
      })),
      other: {
        title: "Your sport",
        body: "The universal profile: a rating card and words you rename",
        tags: ["Classes", "Registers", "Payments"],
        link: { label: "Run any other sport", href: "#your-sport" },
      },
    },
    {
      _type: "sportCardRow",
      _key: "cards",
      anchor: "cards",
      tone: "night",
      eyebrow: "One card, shaped by each sport",
      title: "A card that fits the sport",
      lede: "Ratings for football, best times for swimming and athletics, belts for karate, levels for gymnastics. Each is rated against the age group, and the coach approves before a family sees it.",
      shot: SHOT_INDEX_CARDS,
      shotPhone: SHOT_INDEX_CARDS_PHONE,
      points: [
        "No numbers for the youngest: below the age the academy sets, everyone sees the tier and badges",
        "The coach approves every change before the card moves",
        "Families see only their own child’s card",
      ],
    },
    {
      _type: "sportTopic",
      _key: "your-sport",
      anchor: "your-sport",
      label: "Your sport",
      title: "Start on the universal profile",
      body: "A sport that is not built in still gets classes, registers, fees and safety, with a rating card and words you rename. When it is built in, your data moves across with it.",
      points: [
        { text: "Classes, registers, fees and safety work the same" },
        { text: "Rename the event, the session, the venue and the group" },
        { text: "Tell us about your sport and we build it in" },
      ],
      flip: true,
      shot: SHOT_INDEX_YOUR_SPORT,
      shotPhone: SHOT_INDEX_YOUR_SPORT_PHONE,
    },
    {
      _type: "sportSplit",
      _key: "many-sports",
      anchor: "many-sports",
      eyebrow: "Running more than one sport?",
      title: "Many sports, one front desk",
      body: "Run football, swimming and padel in one academy with one family account and one set of fees. Each sport keeps its own words, cards and boards.",
      chips: ["Football", "Swimming", "Padel", "One family account"],
      link: { label: "Academorix for multi-sport centres", href: "/solutions/multi-sport-centres" },
    },
    {
      _type: "cta",
      _key: "cta",
      eyebrow: "Sports",
      title: "See your sport on Academorix",
      body: "We set up a practice academy with your sports, words and squads, and walk you through a week.",
      primary: DEMO,
      secondary: TRIAL,
    },
  ],
};

export const DOCS: AnyDoc[] = [SPORTS_INDEX, ...SPORT_PAGES];
