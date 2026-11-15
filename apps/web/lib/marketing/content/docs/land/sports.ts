/**
 * Documents of the "sports" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * - the sports index (`/sports`, boards LandSportsP1 and P2), replacing `page.sports`;
 * - a `sport` document for every sport in the registry (boards LandSportFootball, LandSport
 *   (swimming), LandSportMartialArts (karate), LandSportNew (padel), LandSportTemplate and
 *   LandSportsStrip for the rest). The seven earlier documents are replaced section for section
 *   (every earlier section is kept); volleyball, handball and padel are new.
 *
 * A sport's words, card, attributes, boards and competition formats are read from the sport
 * registry (`@academorix/domain`) by the components at render time. Every count written into the
 * words below (ratings, surfaces, positions, formats, belts, tier thresholds, the number of sports)
 * is read from the registry here, never typed.
 */
import {
  CARD_TIER_THRESHOLDS,
  REGISTRY_SPORTS,
  sport,
  type AttributeDef,
  type SportKey,
} from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";

import { DEMO_HREF } from "../../../site";
import type {
  AnyDoc,
  FaqSection,
  PageDoc,
  PersonaKey,
  ProductShot,
  Section,
  SportDoc,
  SportTheme,
} from "../../schema";

/* ------------------------------------------------------------------ counts from the registry */

const attrs = (k: SportKey): readonly AttributeDef[] => sport(k).attributeSet.attributes;
const ratingAttrs = (k: SportKey) => attrs(k).filter((a) => a.type === "rating");
/** Number of rated attributes on the sport's card. */
const ratings = (k: SportKey) => ratingAttrs(k).length;
/** "1 to 99": the rating scale of the sport's rated attributes. */
const scale = (k: SportKey) => {
  const r = ratingAttrs(k)[0];
  return `${r?.min ?? 1} to ${r?.max ?? 99}`;
};
const options = (k: SportKey, key: string) => attrs(k).find((a) => a.key === key)?.options ?? [];
const maxOf = (k: SportKey, key: string) => attrs(k).find((a) => a.key === key)?.max ?? 0;
/** The card's stat abbreviations, e.g. "PAC · SHO · PAS · DRI · DEF · PHY". */
const abbrs = (k: SportKey) =>
  sport(k)
    .card.stats.map((s) => s.abbr)
    .join(" · ");
const surfaces = (k: SportKey) => sport(k).studio.surfaces.length;
const setPieces = (k: SportKey) => sport(k).studio.setPieces.length;
const formats = (k: SportKey) => sport(k).competition.formats.length;
const tieBreaks = (k: SportKey) => sport(k).competition.tieBreakers.length;
const tests = (k: SportKey) => Math.max(...sport(k).performance.battery.map((b) => b.tests.length));
const n = (value: number) => String(value);
const T = CARD_TIER_THRESHOLDS;
const TIER_LINE = `The tier rises from Bronze to Silver at ${T.silver}, Gold at ${T.gold} and Elite at ${T.elite}.`;
const SPORT_COUNT = REGISTRY_SPORTS.length;

/* ------------------------------------------------------------------------ shared parts */

const SPORTS_LINK = { label: "Sports", href: "/sports" };
const CLUBS = { label: "Academorix for clubs", href: "/solutions/clubs" };
const ALL_SPORTS = { label: "All sports", href: "/sports" };

/** Pixel height of each sample card captured from LandSportTemplateP1 / P2 (768 wide, cropped to the card's content). */
const CARD_HEIGHT = {
  tennis: 659,
  basketball: 887,
  karate: 506,
  volleyball: 657,
  handball: 657,
  padel: 657,
  athletics: 803,
  gymnastics: 803,
} as const satisfies Partial<Record<SportKey, number>>;

/** A sample card captured from the template board (the light card as staff see it). */
const card = (slug: keyof typeof CARD_HEIGHT, alt: string): ProductShot => ({
  frame: "detail",
  src: `/shots/sports/card-${slug}.webp`,
  width: 768,
  height: CARD_HEIGHT[slug],
  alt,
});

interface Role {
  label?: string;
  headline: string;
  points: string[];
}

function rolesSection(
  k: SportKey,
  o: {
    eyebrow?: string;
    title: string;
    lede?: string;
    roles: Record<PersonaKey, Role>;
  },
): Section {
  return {
    _type: "sportRoles",
    _key: "roles",
    sport: k,
    eyebrow: o.eyebrow ?? "Four views of one academy",
    title: o.title,
    lede: o.lede,
    items: (Object.keys(o.roles) as PersonaKey[]).map((role) => ({ role, ...o.roles[role] })),
  };
}

function wordsSection(
  k: SportKey,
  o: { title: string; lede: string; example: string; caption: string; column: string },
): Section {
  return {
    _type: "sportTerminology",
    _key: "words",
    sport: k,
    eyebrow: "The sport's words",
    title: o.title,
    lede: o.lede,
    example: o.example,
    exampleCaption: o.caption,
    columnLabel: o.column,
    generalLabel: "In general",
    terms: {
      event: "Event",
      events: "Events",
      training: "Training session",
      venue: "Venue",
      score: "Score",
      mvp: "Best player award",
      squad: "Group",
      position: "Position",
    },
  };
}

function faqSection(name: string, items: FaqSection["items"]): Section {
  return {
    _type: "faq",
    _key: "faq",
    eyebrow: "Questions",
    title: `${name} questions`,
    items,
    structuredData: true,
  };
}

function ctaSection(title: string, body: string, secondary = ALL_SPORTS): Section {
  return {
    _type: "cta",
    _key: "cta",
    title,
    body,
    primary: { label: "Book a demo", href: DEMO_HREF },
    secondary,
  };
}

interface SportMeta {
  slug: SportKey;
  name: string;
  pictogram: PictogramName;
  theme: SportTheme;
  summary: string;
  tagline: string;
  sections: Section[];
}

function toDoc(m: SportMeta): SportDoc {
  const words = sport(m.slug).terminology;
  return {
    _type: "sport",
    _id: `sport-${m.slug}`,
    slug: m.slug,
    title: m.name,
    sport: m.slug,
    status: "registry",
    summary: m.summary,
    tagline: m.tagline,
    pictogram: m.pictogram,
    theme: m.theme,
    seo: {
      title: `${m.name} academy software`,
      description: `${m.summary} Academorix speaks ${m.name.toLowerCase()}: ${words.events.toLowerCase()}, ${words.venue.toLowerCase()} and ${words.squad.toLowerCase()}.`,
    },
    sections: m.sections,
  };
}

/* ------------------------------------------------------------------------------ football */

const FOOTBALL: SportMeta = {
  slug: "football",
  name: "Football",
  pictogram: "sport-football",
  theme: { heroVariant: "pitchDiagonal", motif: "pitch", tint: "team", motion: "ballArc" },
  summary: "Squads, positions, matches and a rating card every player wants to level up.",
  tagline: "Rating cards, squads and matches",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "football",
      parent: SPORTS_LINK,
      eyebrow: "Football",
      title: "Run the whole pitch",
      titleMark: "pitch",
      body: `Squads by age group, positions and preferred foot, match days with line-ups and results, and a ${ratings("football")}-rating card that moves when a player does.`,
      bullets: ["Squads and line-ups", "Replies before match day", abbrs("football")],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the rating card", href: "#card" }, CLUBS],
      shot: {
        frame: "stage",
        src: "/shots/sports/football-live-match.webp",
        width: 1464,
        height: 1593,
        alt: "A coach's live match panel for football: the score 2 to 1 in the second half, buttons for goals, shots, substitutions and cards, and the match log.",
        caption: "Goals, cards and substitutions logged from the touchline, even with no signal.",
      },
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(surfaces("football")),
          label: "pitch sizes on the coaching board, from 11-a-side to futsal",
        },
        {
          value: n(ratings("football")),
          label: `ratings on the player card, each from ${scale("football")}`,
        },
        {
          value: n(options("football", "position").length),
          label: "positions on the card: goalkeeper, defender, midfielder and forward",
        },
        { value: n(formats("football")), label: "competition formats: league, cup and tournament" },
      ],
    },
    rolesSection("football", {
      title: "How Academorix runs football",
      lede: "The same football programme, seen by the owner, the coach, the family and the athlete, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Every squad, every pitch, one view",
          points: [
            "U8 to U18 squads across branches, with capacity per age group",
            "Pitch bookings without double-booking between squads",
            "Term fees and match-kit invoices in one ledger",
          ],
        },
        coach: {
          headline: "Pick the squad from who is actually coming",
          points: [
            "Replies for Saturday's match before you name the line-up",
            "Positions and preferred foot on every player",
            "Rate PAC, SHO, PAS, DRI, DEF and PHY pitch-side, after the session",
          ],
        },
        parent: {
          headline: "Know the kick-off, the pitch and the kit",
          points: [
            "Match reminders with the pitch and the meeting time",
            "Reply going or not going in one tap",
            "See the rating card rise over the season",
          ],
        },
        athlete: {
          headline: "Your card, your position, your season",
          points: [
            "Your overall rating and tier, from Bronze to Elite",
            "The two ratings your coach wants you to work on",
            "Player of the match moments on your record",
          ],
        },
      },
    }),
    {
      _type: "sportGroups",
      _key: "squads",
      tone: "muted",
      flip: true,
      eyebrow: "Squads",
      title: "Squads by age group, players by position",
      body: "From U8 to U18, each squad has its own roster, coaches, sessions, register and fees. The roster groups players by position, with shirt numbers and attendance over the last 30 days.",
      points: [
        { text: "Small-sided and 11-a-side squads side by side, at every branch" },
        { text: "Injured shows as a status word, never a diagnosis" },
        { text: "Owners see capacity and the waiting list for each age group" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/football-roster.webp",
        width: 1600,
        height: 1516,
        alt: "A squad's roster in the console, grouped by position: shirt numbers, positions, attendance over 30 days and status words such as Active and Injured.",
        caption: "Every squad's roster grouped by position, with attendance at a glance.",
      },
    },
    {
      _type: "sportCompetition",
      _key: "match-day",
      anchor: "match-day",
      sport: "football",
      eyebrow: "Match day",
      title: "From the call-up to the league table",
      lede: "Invite the squad, see who is going, remind only the families who have not answered, then record the result. The table and the season's numbers follow on their own.",
      shots: [
        {
          frame: "stage",
          src: "/shots/sports/football-call-up.webp",
          width: 1600,
          height: 1756,
          alt: "A match in the console: U12 Girls away to Palm Coast Youth, Saturday 14 November at 10:00, meet at 09:15. Call-up of 14: 9 going, 3 awaiting, 2 not going, with a button to remind the 3 families.",
          caption:
            "The call-up: who is going, and a reminder only for families who have not answered.",
        },
        {
          frame: "stage",
          src: "/shots/sports/football-standings.webp",
          width: 1344,
          height: 1077,
          alt: "Standings for the Gulf Youth League U12: Desert Hawks first on 13 points, our U12 Girls second on 12, Palm Coast Youth third, Creekside Juniors fourth.",
          caption: "The table updates when the result is saved.",
        },
      ],
      aside: {
        title: "League, cup and tournament",
        body: `${sport("football").competition.points.win} points for a win and ${sport("football").competition.points.draw ?? 0} for a draw. Ties go to goal difference, goals scored, then head-to-head. The opponent is a club name; their players are never recorded.`,
      },
      items: [
        {
          title: "Replies before kick-off",
          body: "Families answer going or not going in one tap. Reminders go only to those who have not answered, once in 24 hours.",
          icon: "calendar",
        },
        {
          title: "Logged from the touchline",
          body: "Goals, shots, substitutions, cards and periods on a phone, kept offline until full time. An injury flag reaches the child's guardians and medical staff only.",
          icon: "flag",
        },
        {
          title: "Pick the squad from the call-up",
          body: "Choose who plays from the replies, and the others hear they are not in it this time.",
          icon: "persons",
          status: "coming",
        },
      ],
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "football",
      tone: "night",
      eyebrow: "The player card",
      title: "A rating card every player wants to level up",
      body: `${ratings("football")} ratings from ${scale("football")}, rated against what is expected of the player's age group, with position and preferred foot beside them.`,
      points: [
        `The overall is the average of the ${ratings("football")} ratings.`,
        TIER_LINE,
        "Each assessment keeps its version, so last season's card stays last season's.",
      ],
      ageRule:
        "Below the age the academy sets, everyone sees the tier and badges without numbers. Families see only their own child's card.",
      shot: {
        frame: "phone",
        theme: "dark",
        src: "/shots/sports/football-family-card.webp",
        width: 843,
        height: 1818,
        alt: "The family app opens a child's new player card from their coach: Gold, overall 77 against the U10 age group, with the reasons it changed one tap away.",
        caption: "Families see their own child's card, and why it changed.",
      },
    },
    {
      _type: "sportStudio",
      _key: "studio",
      eyebrow: "Coach Studio",
      title: "Draw it on the pitch you train on",
      body: "A field board on football's own surfaces: players, cones, passes and runs, drawn in steps you can play back and share with the squad.",
      points: [
        {
          text: `${surfaces("football")} surfaces: 11-a-side, half and third of a pitch, 9-a-side, 7-a-side, 5-a-side and futsal`,
        },
        { text: "Set pieces: corners, direct free kicks, penalties, long throw-ins and kick-offs" },
        {
          text: `Formations and line-ups, with up to ${sport("football").studio.maxBench ?? 0} on the bench`,
        },
        { text: "Session plans from the drill library, block by block" },
        { text: "A first draft of a drill from the assistant", status: "beta" },
        { text: "Season plan by week and phase", status: "coming" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/football-studio-board.webp",
        width: 1600,
        height: 1600,
        alt: "A Coach Studio board on a 9-a-side pitch: a 4 v 4 pressing drill in a 30 by 30 metre zone, with passes, runs and a dribble drawn as arrows",
        caption: "Drills drawn on a 9-a-side pitch, played back step by step.",
      },
    },
    wordsSection("football", {
      title: "Matches, pitches and squads",
      lede: "Every screen, message and receipt uses football's own words. Rename any of them for your academy; how football works never changes.",
      example:
        "Saturday's match on Pitch 2: the squad meets at 08:30, player of the match announced after.",
      caption: "How a match reminder reads for football",
      column: "In football",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "football",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Ratings, positions and fitness tests",
      cards: [
        {
          title: `${ratings("football")} ratings`,
          body: `Pace, shooting, passing, dribbling, defending and physical, each rated from ${scale("football")} by the player's coach.`,
          icon: "medal",
        },
        {
          title: "Position and foot",
          body: "Goalkeeper, defender, midfielder or forward, and left, right or both. Recorded once, updated when they change.",
          icon: "person",
        },
        {
          title: "Fitness tests by age",
          body: "20 m sprint, 5-0-5 agility and vertical jump from age 5; the Yo-Yo test joins from age 12. A new best can suggest a card change.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        `Coaches rate each attribute from ${scale("football")} on the phone after a session.`,
        "Test results arrive as suggestions: a sprint best can move pace, the 5-0-5 dribbling, the Yo-Yo test physical, by 5 at most.",
        "The coach approves a suggestion before the card changes. If the card moved in the meantime, the approval is refused and reviewed again.",
      ],
    },
    {
      _type: "sportFeatures",
      _key: "apps",
      eyebrow: "Apps for football",
      title: "Measured, then approved",
      lede: "Numbers from wearables and video reach a card only when the coach says yes.",
      items: [
        {
          title: "Footbar wearables",
          body: "With a guardian's consent, distance, sprints and top speed from each session. Football only. Numbers reach the card only as suggestions the coach approves.",
          icon: "pulse",
          status: "coming",
        },
        {
          title: "Video analysis",
          body: "Upload a recorded match. The coach confirms who is who by shirt number, never by face, then approves. Tuned for football first.",
          icon: "video",
          status: "beta",
        },
        {
          title: "Apps, priced once",
          body: "Wearables and video are apps in the Apps catalogue, switched on only for the sports they support.",
          icon: "layers",
        },
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      tone: "muted",
      eyebrow: "Football at your kind of academy",
      title: "Clubs and academies",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Squads, fixtures and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-football",
        },
        {
          eyebrow: "Sports academies",
          title: "One academy, every branch",
          body: "Pathways from the youngest squads to the oldest, across every branch.",
          href: "/solutions/sports-academies",
          linkLabel: "For sports academies",
          icon: "layers",
        },
      ],
    },
    faqSection("Football", [
      {
        q: "Can we run small-sided formats as well as 11-a-side?",
        a: "Yes. Squads and line-ups are not tied to one format: an U8 5-a-side squad and an U16 11-a-side squad live side by side, and the coaching board has a pitch for each.",
      },
      {
        q: "Do families see other children's ratings?",
        a: "No. A family sees only their own child's card. Coaches see the players in the squads they are assigned to.",
      },
      {
        q: "Can we use our own ratings?",
        a: `The ${ratings("football")} football ratings come from the sport registry, so every academy's cards compare fairly. You can switch off the ones you do not use, and rename words like Match or Squad for your academy.`,
      },
      {
        q: "Does Footbar work today?",
        a: "Not yet. The Footbar app is coming: with a guardian's consent it brings distance, sprints and top speed from each session, as suggestions the coach approves. It is for football only.",
      },
    ]),
    ctaSection(
      "Bring your football programme",
      "See Academorix with your own squads, pitches and timetable in a 30-minute demo.",
    ),
  ],
};

/* ------------------------------------------------------------------------------ swimming */

const SWIMMING: SportMeta = {
  slug: "swimming",
  name: "Swimming",
  pictogram: "sport-swimming",
  theme: { heroVariant: "laneRipple", motif: "lanes", tint: "aquatic", motion: "ripple" },
  summary: "Lanes, sets, best times and meets, with progress measured in hundredths.",
  tagline: "Lane cards, sets and galas",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "swimming",
      parent: SPORTS_LINK,
      eyebrow: "Swimming",
      title: "Every hundredth counts",
      titleMark: "hundredth",
      body: "Squads by ability, sets for each swim session, best times per stroke and the improvement shown to the hundredth. In the words swimmers use: meets, swim sessions, pools and strokes.",
      bullets: ["Lanes and sets", "Best times per stroke", "Meets"],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "Academorix for swim schools", href: "/solutions/swim-schools" }],
      shot: {
        frame: "stage",
        src: "/shots/sports/swimming-set-builder.webp",
        width: 1600,
        height: 2020,
        alt: "Coach Studio's set builder for swimming: Tuesday aerobic set for Swim Level 2 in a 25 m pool, with warm-up, cool-down, an AI draft main set of 8×100 free on 1:45, totals by zone and lanes",
        caption:
          "Sets written the way coaches say them, with totals per zone and time in the water.",
      },
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(sport("swimming").card.stats.length),
          label: "best times on the lane card, 50m in each stroke",
        },
        {
          value: n(options("swimming", "stroke").length),
          label: "main strokes on a swimmer's profile, IM included",
        },
        { value: n(formats("swimming")), label: "competition formats: gala and league" },
        { value: n(tests("swimming")), label: "timed swims in the test battery from age 12" },
      ],
    },
    rolesSection("swimming", {
      eyebrow: "For everyone at the pool",
      title: "Swimming, from the office to the poolside",
      lede: "The same swimming programme, seen by the owner, the coach, the family and the swimmer, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Fill every swim session",
          points: [
            "A capacity on every session, so a busy slot never overbooks",
            "A waiting list when a session is full",
            "Term fees and receipts in one ledger",
          ],
        },
        coach: {
          headline: "Sets and times from the poolside",
          points: [
            "Take the register with no signal at the pool; it syncs later",
            "Write sets with distance, send-off and zone",
            "Log 50m times per stroke; a faster time becomes the new best",
          ],
        },
        parent: {
          headline: "See the best time the moment it lands",
          points: [
            "Session reminders with the pool",
            "Best times and the time dropped since the last one",
            "Fees and receipts in one place",
          ],
        },
        athlete: {
          headline: "Race your own last time",
          points: [
            "Your best times for freestyle, backstroke, breaststroke and butterfly",
            "Improvement since your last best, to the hundredth",
            "Your next swim session and pool",
          ],
        },
      },
    }),
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "swimming",
      tone: "night",
      eyebrow: "The player card",
      title: "A lane card, not a rating",
      body: `A swimmer's card holds ${sport("swimming").card.stats.length} best times, 50m in each stroke, with the main stroke beside them. Lower is better, so there is no tier: the card moves when a best time does.`,
      points: [
        "Times arrive from galas and time trials as suggestions",
        "The swimmer's coach approves before the card changes",
      ],
      ageRule: "Below the age the academy sets, families see best-time badges without times.",
      shot: {
        frame: "stage",
        theme: "dark",
        src: "/shots/sports/swimming-lane-card.webp",
        width: 1600,
        height: 811,
        alt: "A swimmer's lane card with four 50m best times, beside a coach's draft changing the main stroke from freestyle to IM, waiting for approval",
        caption: "The approved card, and a coach's draft waiting beside it.",
      },
    },
    wordsSection("swimming", {
      title: "Meets, not matches",
      lede: "Every screen, message and receipt uses swimming's own words. Rename any of them for your academy.",
      example: "Tuesday's swim session in Pool A: the squad swims 4 × 50m on the minute.",
      caption: "How a session reminder reads for swimming",
      column: "In swimming",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "swimming",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Best times, levels and meets",
      cards: [
        {
          title: "Best times",
          body: "50m freestyle, backstroke, breaststroke and butterfly, in seconds and hundredths. A faster time becomes the new best; slower times stay as history.",
          icon: "clock",
        },
        {
          title: "Levels as classes",
          body: "Run Level 1, Level 2 and Level 3 as classes with their own roster, sessions, register and fees, and move a swimmer up from the next session.",
          icon: "persons",
        },
        {
          title: "Time trials and meets",
          body: "Time trials, league tables and a drill library come with the sport. Meet results arrive as suggestions for the coach.",
          icon: "flag",
        },
      ],
      howAssessed: [
        "Coaches enter times per stroke and distance, in seconds and hundredths.",
        "A faster time becomes the new best automatically; slower times are kept as history.",
        "The main stroke is recorded on the swimmer's profile.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      items: [
        {
          eyebrow: "Swim schools",
          title: "Every lane, every level, every best time",
          body: "How swim schools run their week on Academorix: lessons by level, makeup sessions and family accounts with several children.",
          href: "/solutions/swim-schools",
          linkLabel: "Academorix for swim schools",
          pictogram: "sport-swimming",
        },
      ],
    },
    faqSection("Swimming", [
      {
        q: "Can we record short-course and long-course times separately?",
        a: "Times are recorded against the event you set up. Short-course and long-course pools are separate venues, so their times stay apart.",
      },
      {
        q: "Does it work at a pool with no signal?",
        a: "Yes. The coach app takes the register and times offline and syncs when it is back online.",
      },
      {
        q: "Can swimmers move lanes mid-term?",
        a: "Yes. Lane changes apply from the next session; attendance history stays where it was recorded.",
      },
    ]),
    ctaSection(
      "See your swim school on Academorix",
      "We set up a practice academy with your levels, pools and squads, and show you a week from the poolside.",
      { label: "Talk to sales", href: "/contact" },
    ),
  ],
};

/* -------------------------------------------------------------------------------- tennis */

const TENNIS: SportMeta = {
  slug: "tennis",
  name: "Tennis",
  pictogram: "sport-tennis",
  theme: {
    heroVariant: "courtPerspective",
    motif: "tennisCourt",
    tint: "individual",
    motion: "rally",
  },
  summary: "Courts, groups, a club ladder and a stroke-by-stroke rating.",
  tagline: "Ladders, courts and lessons",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "tennis",
      parent: SPORTS_LINK,
      eyebrow: "Tennis",
      title: "Climb the ladder",
      titleMark: "ladder",
      body: "Court bookings for practice groups and private lessons, a ladder players can climb, and a rating card built from serve, forehand, backhand, volley and movement.",
      bullets: ["Courts and lessons", "Club ladder", "Stroke ratings"],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the ladder card", href: "#card" }, CLUBS],
      shot: card(
        "tennis",
        "The tennis ladder card: Silver tier, overall 71, right-handed, against the U14 age group, 3rd of 12 on the ladder, with serve, forehand, backhand, volley and movement ratings.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(ratings("tennis")),
          label: `ratings on the ladder card, each from ${scale("tennis")}`,
        },
        {
          value: n(setPieces("tennis")),
          label: "set pieces on the court board: the serve from each side and the return",
        },
        { value: n(formats("tennis")), label: "competition formats: tournament, cup and league" },
        {
          value: n(tieBreaks("tennis")),
          label: "steps to order a table: wins, head-to-head, sets, then games",
        },
      ],
    },
    rolesSection("tennis", {
      title: "How Academorix runs tennis",
      lede: "The same tennis programme, seen by the owner, the coach, the family and the player, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Courts booked, lessons paid",
          points: [
            "Group practice and private lessons on the same court calendar",
            "Coach time across courts and branches",
            "Lesson packs and memberships billed on their own",
          ],
        },
        coach: {
          headline: "Groups, privates and a fair ladder",
          points: [
            "Practice groups by level, private lessons in between",
            "Ladder results entered in seconds after a match",
            "Rate serve, forehand, backhand, volley and movement",
          ],
        },
        parent: {
          headline: "Which court, which coach, what next",
          points: [
            "Lesson times and court numbers, with changes sent to you",
            "Ladder place and recent results",
            "Lesson packs and remaining sessions",
          ],
        },
        athlete: {
          headline: "Your rank, your rating, your next match",
          points: [
            "Where you sit on the ladder and who you can challenge",
            "Your strongest and weakest stroke",
            "Recent form: wins and losses, in order",
          ],
        },
      },
    }),
    {
      _type: "sportGroups",
      _key: "groups",
      tone: "muted",
      flip: true,
      eyebrow: "Groups and courts",
      title: "Practice groups by level, lessons in between",
      body: "Each group has its own roster, coaches, practices, register and fees. Private lessons sit on the same court calendar, so a court is never booked twice.",
      points: [
        { text: "Groups by level, with a capacity on every practice" },
        { text: "The register on the coach's phone, even with no signal" },
        { text: "Ladder results move players within their group" },
      ],
      photo: { photo: "img-016" },
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "tennis",
      tone: "night",
      eyebrow: "The player card",
      title: "A ladder card, not just a rating",
      body: `${ratings("tennis")} ratings from ${scale("tennis")}, against what is expected of the player's age group, with the player's place on the ladder and playing hand.`,
      points: [
        "Rating from the five rated strokes and movement",
        "Ladder rank with the group size, updated from results",
        "Recent form as W and L: letters, never colour alone",
      ],
      ageRule:
        "Below the age the academy sets, players see the tier and badges without numbers. Families see only their own child's card.",
      shot: card(
        "tennis",
        "The tennis ladder card: Silver tier, overall 71, right-handed, against the U14 age group, 3rd of 12 on the ladder, with serve, forehand, backhand, volley and movement ratings.",
      ),
    },
    wordsSection("tennis", {
      title: "Matches, practice and courts",
      lede: "Every screen, message and receipt uses tennis's own words. Rename any of them for your academy; how tennis is scored never changes.",
      example: "Thursday's practice on Court 3: the group plays a ladder match after the drills.",
      caption: "How a practice reminder reads for tennis",
      column: "In tennis",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "tennis",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Strokes, movement and the ladder",
      cards: [
        {
          title: "Four strokes",
          body: `Serve, forehand, backhand and volley, each rated from ${scale("tennis")} by the player's coach.`,
          icon: "medal",
        },
        {
          title: "Movement and hand",
          body: `Movement rated from ${scale("tennis")}, and the playing hand, right or left, kept on the profile.`,
          icon: "person",
        },
        {
          title: "Fitness tests by age",
          body: "A 20 m sprint and the spider drill from age 5; serve speed joins from age 12. A new best can suggest a card change.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        `Coaches rate each stroke from ${scale("tennis")} during or after practice.`,
        "Ladder positions update from entered match results.",
        "Playing hand is kept on the profile.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Tennis at your kind of academy",
      title: "Clubs and multi-sport centres",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Groups, fixtures and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-tennis",
        },
        {
          eyebrow: "Multi-sport centres",
          title: "Many sports, one front desk",
          body: "Tennis next to padel or football, with one family account and one set of fees.",
          href: "/solutions/multi-sport-centres",
          linkLabel: "For multi-sport centres",
          icon: "layers",
        },
      ],
    },
    faqSection("Tennis", [
      {
        q: "Can players book private lessons themselves?",
        a: "Families request lessons from the app; the academy decides which coaches and courts are bookable.",
      },
      {
        q: "How does the ladder decide rank?",
        a: "Results move players up or down within their group. The rules are set by the academy, and every change is visible to the players involved.",
      },
      {
        q: "Do you support padel?",
        a: "Yes. Padel is built in, with its own words, ladder card and court board. See the padel page.",
      },
    ]),
    ctaSection(
      "Bring your tennis programme",
      "See Academorix with your own groups, courts and ladder in a 30-minute demo.",
    ),
  ],
};

/* ---------------------------------------------------------------------------- basketball */

const BASKETBALL: SportMeta = {
  slug: "basketball",
  name: "Basketball",
  pictogram: "sport-basketball",
  theme: { heroVariant: "keyArc", motif: "basketballCourt", tint: "team", motion: "bounce" },
  summary: "Rosters, games, a stat line per player and skill ratings.",
  tagline: "Stat lines, rosters and games",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "basketball",
      parent: SPORTS_LINK,
      eyebrow: "Basketball",
      title: "Own the stat line",
      titleMark: "stat line",
      body: "Rosters by age group, games with a box-score stat line, practice plans and skill ratings for shooting, handling, passing, defence and rebounding.",
      bullets: ["Rosters and games", "PTS · REB · AST · FG%", "Skill ratings"],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the stat line card", href: "#card" }, CLUBS],
      shot: card(
        "basketball",
        "The basketball card: Silver tier, overall 70, point guard, against the U14 age group over 9 games, with five skill ratings and a stat line of 11.4 points, 3.2 rebounds, 4.1 assists and 46% from the field.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(ratings("basketball")),
          label: `skill ratings on the card, each from ${scale("basketball")}`,
        },
        {
          value: n(options("basketball", "position").length),
          label: "positions on the card: PG, SG, SF, PF and C",
        },
        { value: n(surfaces("basketball")), label: "courts on the coaching board: full and half" },
        {
          value: n(formats("basketball")),
          label: "competition formats: league, cup and tournament",
        },
      ],
    },
    rolesSection("basketball", {
      title: "How Academorix runs basketball",
      lede: "The same basketball programme, seen by the owner, the coach, the family and the player, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Every roster, every court",
          points: [
            "Rosters across age groups and branches with court capacity",
            "League and tournament fees per roster",
            "Coach assignments by roster, with access to match",
          ],
        },
        coach: {
          headline: "From practice plan to box score",
          points: [
            "Practice plans from the drill library",
            "Game-day replies before you set the rotation",
            "Enter the stat line after the game in a minute",
          ],
        },
        parent: {
          headline: "Game day without the group chat",
          points: [
            "Tip-off time and court, with changes sent to you",
            "Your child's stat line after each game",
            "Tournament fees paid in the app",
          ],
        },
        athlete: {
          headline: "Your numbers, game after game",
          points: [
            "Points, rebounds, assists and field-goal percentage",
            "Your skill ratings and the one to work on",
            "MVP moments on your record",
          ],
        },
      },
    }),
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "basketball",
      tone: "night",
      eyebrow: "The player card",
      title: "A rating card with a stat line",
      body: `${ratings("basketball")} skill ratings from ${scale("basketball")}, against what is expected of the player's age group, with the season's averages under them.`,
      points: [
        `Overall from the ${ratings("basketball")} rated skills`,
        "Per-game averages from entered stat lines",
        "Position from the registry: PG, SG, SF, PF or C",
      ],
      ageRule:
        "Below the age the academy sets, players see the tier and badges without numbers. Families see only their own child's card.",
      shot: card(
        "basketball",
        "The basketball card: Silver tier, overall 70, point guard, against the U14 age group over 9 games, with five skill ratings and a stat line of 11.4 points, 3.2 rebounds, 4.1 assists and 46% from the field.",
      ),
    },
    wordsSection("basketball", {
      title: "Games, practice and rosters",
      lede: "Every screen, message and receipt uses basketball's own words. Rename any of them for your academy; how basketball is scored never changes.",
      example: "Friday's game on Court 1: the roster warms up at 18:15, MVP voted after.",
      caption: "How a game reminder reads for basketball",
      column: "In basketball",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "basketball",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Skills, stat lines and positions",
      cards: [
        {
          title: `${ratings("basketball")} skills`,
          body: `Shooting, handling, passing, defence and rebounding, each rated from ${scale("basketball")} by the player's coach.`,
          icon: "medal",
        },
        {
          title: "Stat lines",
          body: "Points, rebounds, assists and shots entered per game, averaged over the season.",
          icon: "chart",
        },
        {
          title: "Fitness tests",
          body: "A 20 m sprint, lane agility and vertical jump, at every age. A new best can suggest a card change.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        `Coaches rate skills from ${scale("basketball")} after practice.`,
        "Stat lines are entered per game and averaged over the season.",
        "Position is recorded on the player's profile.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Basketball at your kind of academy",
      title: "Clubs and academies",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Rosters, fixtures and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-basketball",
        },
        {
          eyebrow: "Sports academies",
          title: "One academy, every branch",
          body: "Pathways from the youngest rosters to the oldest, across every branch.",
          href: "/solutions/sports-academies",
          linkLabel: "For sports academies",
          icon: "layers",
        },
      ],
    },
    faqSection("Basketball", [
      {
        q: "Can we record stats for every game?",
        a: "Yes. Coaches enter points, rebounds, assists and shots per player after each game; averages update on their own.",
      },
      {
        q: "Can one player be on two rosters?",
        a: "Yes. A player can play up an age group; each roster keeps its own attendance and stats.",
      },
      {
        q: "Who sees the stats?",
        a: "The player's coaches, the player (age permitting) and their guardians. Families never see other children's details.",
      },
    ]),
    ctaSection(
      "Bring your basketball programme",
      "See Academorix with your own rosters, courts and timetable in a 30-minute demo.",
    ),
  ],
};

/* -------------------------------------------------------------------------------- karate */

const BELTS = options("karate", "belt");

const KARATE: SportMeta = {
  slug: "karate",
  name: "Martial arts",
  pictogram: "sport-martial-arts",
  theme: { heroVariant: "matGrid", motif: "mat", tint: "combat", motion: "beltStripe" },
  summary: "Classes, belts and stripes, gradings and technique ratings, with karate built in.",
  tagline: "Belts, stripes and gradings",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "karate",
      parent: SPORTS_LINK,
      eyebrow: "Martial arts · Karate built in",
      title: "Earn every stripe",
      titleMark: "stripe",
      body: "Classes in the dojo, belts and stripes, grading days with results on the record, and kihon, kata and kumite rated along the way. Karate is built in today.",
      bullets: ["Belts and stripes", "Grading days", "Kihon · Kata · Kumite"],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [
        { label: "See the belt card", href: "#card" },
        { label: "Other martial arts", href: "#other-martial-arts" },
      ],
      shot: card(
        "karate",
        "The karate belt card: Silver tier, orange belt, 2 of 3 stripes, kihon 72, kata 75, kumite switched off.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        { value: n(BELTS.length), label: "belts, from white to black" },
        {
          value: n(maxOf("karate", "stripes")),
          label: "stripes inside each belt; with all of them, a student is ready to grade",
        },
        { value: n(ratings("karate")), label: "technique ratings: kihon, kata and kumite" },
        { value: n(formats("karate")), label: "competition formats: tournament and cup" },
      ],
    },
    rolesSection("karate", {
      eyebrow: "Four views of one dojo",
      title: "How Academorix runs martial arts",
      lede: "The same karate programme, seen by the owner, the instructor, the family and the student, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Gradings without the paperwork",
          points: [
            "Grading days that take only the students with every stripe",
            "Grading fees invoiced to families, like any other fee",
            "Class capacity per dojo and time slot",
          ],
        },
        coach: {
          label: "Instructors",
          headline: "Know who is ready for their next belt",
          points: [
            "Stripes awarded in class, recorded in a tap",
            "Kihon, kata and kumite rated against the age group",
            "Kata steps shared with your students",
          ],
        },
        parent: {
          headline: "See the next belt coming",
          points: [
            "Current belt, stripes and the next grading date",
            "Grading results: passed or not yet, and the new belt",
            "Class reminders for every child",
          ],
        },
        athlete: {
          label: "Students",
          headline: "Your belt, your stripes, your grading",
          points: [
            "Your belt and stripes as they are earned",
            "The kata your instructor shared, step by step",
            "Student of the month on your record",
          ],
        },
      },
    }),
    {
      _type: "sportCompetition",
      _key: "gradings",
      anchor: "gradings",
      sport: "karate",
      eyebrow: "Belts and gradings",
      title: "From white belt to black, on the record",
      lede: "Stripes are earned in class. A grading moves the belt. Every step is kept with its date, so a student's history never changes when the timetable does.",
      belts: { stripes: "{count} stripes", top: "Top belt" },
      steps: [
        {
          title: "Stripes in class.",
          body: `An instructor awards stripes during class, 0 to ${maxOf("karate", "stripes")} inside a belt, each with its date.`,
        },
        {
          title: "Ready to grade.",
          body: "With every stripe, a student can be entered for the next grading. Anyone short of stripes shows how many are still needed.",
        },
        {
          title: "Grading day.",
          body: "Each student gets a result: passed, not yet or absent. A pass moves the card to the next belt with no stripes; anything else leaves the card as it is.",
        },
        {
          title: "On the record.",
          body: "The examiner and the date stay with the result, and a pass can issue the academy's own grading award on its own.",
        },
      ],
      shots: [
        {
          frame: "stage",
          src: "/shots/sports/karate-grading-result.webp",
          width: 1347,
          height: 477,
          alt: "A grading result in the console: Gradings, 12 December, a student moved from orange to green, Passed. A pass moves the card to the next belt with no stripes; not yet, or absent, leaves the card as it is.",
          caption: "A grading result, kept with its date.",
        },
      ],
    },
    {
      _type: "sportGroups",
      _key: "classes",
      tone: "muted",
      flip: true,
      eyebrow: "Classes",
      title: "Classes by age, and by belt",
      body: "A class works like any team: roster, sessions, register and fees. Group students by age group today, and give each class a belt range when it arrives.",
      points: [
        { text: "Juniors and seniors in the same dojo, each on their own timetable" },
        { text: "The register on the instructor's phone, even with no signal" },
        { text: "A waiting list when a class is full" },
        { text: "A belt range for each class", status: "coming" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-classes.webp",
        width: 1600,
        height: 1171,
        status: "coming",
        alt: "Setting up karate in the console: classes by age group, by grade, or by age and grade. Karate Juniors, U8 to U12, white to orange belt, Monday and Wednesday at 16:30, 18 students; Karate Seniors, U13 to U18, green to black, Tuesday and Thursday at 17:30, 11 students.",
        caption: "Classes by age, with a belt range for each.",
      },
      photo: { photo: "img-020" },
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "karate",
      tone: "night",
      eyebrow: "The player card",
      title: "A belt card, not a rating",
      body: `The card shows the belt and its stripes first, then kihon, kata and kumite, each rated from ${scale("karate")} against the student's age group.`,
      points: [
        "The belt comes from the grade, from white to black.",
        "Stripes count towards the next grading: with all of them, a student is ready.",
        "The tier follows the grade: Silver from a third of the way, Gold from two thirds, Elite at black belt.",
      ],
      ageRule:
        "Switch kumite off for students who do not spar yet. Below the age the academy sets, the belt stays and the numbers go.",
      shot: {
        frame: "stage",
        theme: "dark",
        src: "/shots/sports/karate-belt-card.webp",
        width: 1323,
        height: 1002,
        alt: "The belt card as staff see it: Silver tier, orange belt, 2 of 3 stripes, kihon 72, kata 75, kumite off. Below it, what a family sees by age: a 12-year-old sees the belt and ratings, a 7-year-old sees the belt with no ratings.",
        caption: "The academy chooses the age from which numbers show.",
      },
    },
    {
      _type: "sportStudio",
      _key: "studio",
      flip: true,
      eyebrow: "Syllabus and Coach Studio",
      title: "A syllabus your instructors teach from",
      body: "Build a curriculum for each belt and age group: units in order, each a list of drills from the library. Turn a unit into tonight's session plan in one tap.",
      points: [
        { text: "Kata as a sequence: technique, stance, side, reps and a cue for each step" },
        { text: "Starter drills to copy, such as Heian Shodan, first half, from orange belt" },
        { text: "Shared with students, so they practise the same steps at home" },
        { text: "The next step of a kata drafted by the assistant", status: "beta" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/karate-sequence.webp",
        width: 1407,
        height: 1581,
        status: "beta",
        alt: "Coach Studio's sequence editor for karate: Heian Shodan, first half, for Karate juniors from orange belt. Steps: down block in front stance, left; lunge punch, right; down block, right; and a rising block drafted by the assistant, waiting to be kept or discarded. Shared with athletes.",
        caption: "A kata written as steps, shared with the class.",
      },
    },
    {
      _type: "sportFeatures",
      _key: "tournaments",
      tone: "muted",
      eyebrow: "Tournaments",
      title: "Bouts, brackets and cups",
      lede: "Kumite and kata events run as tournaments and cups. Results are kept in karate's own form.",
      items: [
        {
          title: "Tournaments and cups",
          body: "Enter students for kumite or kata events. A level bout keeps its result as the judges gave it: won by decision.",
          icon: "medal",
        },
        {
          title: "Brackets and pools",
          body: `Brackets for the knockout rounds. Pools score ${sport("karate").competition.points.win} for a win and ${sport("karate").competition.points.draw ?? 0} for a draw, then wins and score difference.`,
          icon: "branches",
        },
        {
          title: "Live bout scoring",
          body: "Yuko, waza-ari and ippon on the instructor's phone, with the judges' decision entered when a bout ends level.",
          icon: "flag",
          status: "coming",
        },
      ],
    },
    wordsSection("karate", {
      title: "Gradings, classes and the dojo",
      lede: "Every screen, message and receipt uses karate's own words. Rename any of them for your dojo; how grading works never changes.",
      example:
        "Saturday's grading in the dojo: each class grades in turn, student of the month announced after.",
      caption: "How a grading reminder reads for karate",
      column: "In martial arts",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "karate",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Belts, stripes and techniques",
      cards: [
        {
          title: "Belt and stripes",
          body: `${BELTS.length} belts, ${BELTS.join(", ").toLowerCase()}, with 0 to ${maxOf("karate", "stripes")} stripes inside each.`,
          pictogram: "sport-martial-arts",
        },
        {
          title: `${ratings("karate")} techniques`,
          body: `Kihon for basics, kata for forms and kumite for sparring, each rated from ${scale("karate")} against the student's age group.`,
          icon: "medal",
        },
        {
          title: "Fitness tests",
          body: "Sit and reach, vertical jump and a 20 m sprint show fitness over time. They never move the belt.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        "Instructors award stripes in class; each is kept with its date.",
        "A belt changes only when a grading is passed, with the date and the examiner on the record.",
        `Kihon, kata and kumite are rated from ${scale("karate")}; switch off the ones your academy does not use.`,
      ],
    },
    {
      _type: "sportLinks",
      _key: "other-martial-arts",
      anchor: "other-martial-arts",
      items: [
        {
          eyebrow: "Other martial arts",
          title: "Taekwondo, judo or jiu-jitsu?",
          body: "Karate is built in. Other martial arts run on the universal profile today: classes, registers, fees and safety work the same, with a rating card and words you rename. The belt card comes when the sport is built in.",
          href: "/sports#any-sport",
          linkLabel: "Tell us about your sport",
          pictogram: "sport-martial-arts",
        },
      ],
    },
    faqSection("Martial arts", [
      {
        q: "Do you support taekwondo, judo or jiu-jitsu?",
        a: "Karate is built in today. Other martial arts run on the universal profile now, with classes, registers and payments, and get the belt card when they are built in.",
      },
      {
        q: "Can we use our own belt order?",
        a: "The belt order comes from the sport registry so progress stays comparable. You can rename words like Class and Grading for your dojo.",
      },
      {
        q: "Is grading history kept?",
        a: "Yes. Every belt and stripe is recorded with its date, and history never changes when the schedule does.",
      },
      {
        q: "Can a student grade without every stripe?",
        a: "A grading day takes the students with every stripe in their belt. Anyone short of stripes shows how many are still needed.",
      },
    ]),
    ctaSection(
      "Bring your dojo",
      "See Academorix with your own classes, belts and grading days in a 30-minute demo.",
    ),
  ],
};

/* ---------------------------------------------------------------------------- volleyball */

const VOLLEYBALL: SportMeta = {
  slug: "volleyball",
  name: "Volleyball",
  pictogram: "sport-volleyball",
  theme: { heroVariant: "courtPerspective", motif: "grid", tint: "team", motion: "rally" },
  summary: "Squads, positions from setter to libero, matches in sets and a six-rating card.",
  tagline: "Rating cards, rotations and sets",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "volleyball",
      parent: SPORTS_LINK,
      eyebrow: "Volleyball",
      title: "Win the rally",
      titleMark: "rally",
      body: `Squads by age group, positions from setter to libero, matches decided in sets, and a ${ratings("volleyball")}-rating card from serve to defence.`,
      bullets: ["Squads and line-ups", "Matches in sets", abbrs("volleyball")],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the rating card", href: "#card" }, CLUBS],
      shot: card(
        "volleyball",
        "The volleyball card: Silver tier, overall 70, setter, against the U14 age group, with serve, reception, setting, attack, block and defence ratings.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(ratings("volleyball")),
          label: `ratings on the card, each from ${scale("volleyball")}`,
        },
        {
          value: n(options("volleyball", "position").length),
          label: "positions: setter, outside hitter, opposite, middle blocker and libero",
        },
        {
          value: n(setPieces("volleyball")),
          label: "set pieces on the court board: serve, serve reception and free ball",
        },
        {
          value: n(formats("volleyball")),
          label: `competition formats, with ${sport("volleyball").competition.points.win} points for a win`,
        },
      ],
    },
    rolesSection("volleyball", {
      title: "How Academorix runs volleyball",
      lede: "The same volleyball programme, seen by the owner, the coach, the family and the athlete, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Every squad, every court",
          points: [
            "Squads across age groups and branches, with capacity per court",
            "League and tournament fees per squad",
            "Court time without double-booking between squads",
          ],
        },
        coach: {
          headline: "Rotations from who is coming",
          points: [
            "Replies for the match before you set the line-up",
            "Positions from setter to libero on every player",
            "Rate serve, reception, setting, attack, block and defence",
          ],
        },
        parent: {
          headline: "Match day without the group chat",
          points: [
            "Match reminders with the court and the meeting time",
            "Reply going or not going in one tap",
            "See the rating card rise over the season",
          ],
        },
        athlete: {
          headline: "Your card, your position, your season",
          points: [
            "Your overall rating and tier, from Bronze to Elite",
            "The ratings your coach wants you to work on",
            "MVP moments on your record",
          ],
        },
      },
    }),
    {
      _type: "sportGroups",
      _key: "squads",
      tone: "muted",
      flip: true,
      eyebrow: "Squads",
      title: "Squads by age group, players by position",
      body: "Each squad has its own roster, coaches, sessions, register and fees, with every player's position beside their name.",
      points: [
        { text: "Squads at every branch, each on its own timetable" },
        { text: "The register on the coach's phone, even with no signal" },
        { text: "A waiting list when a squad is full" },
      ],
      photo: { photo: "img-032" },
    },
    {
      _type: "sportCompetition",
      _key: "matches",
      anchor: "matches",
      sport: "volleyball",
      eyebrow: "Matches and tables",
      title: "Matches decided in sets",
      lede: `A match is won in sets. A win earns ${sport("volleyball").competition.points.win} points and a loss none; there are no draws. League tables rank by points, then wins, then the ratio of sets won to sets lost.`,
      points: [
        { text: "Leagues, cups and tournaments across the academy" },
        { text: "Results entered once, on the phone, at the court side" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      shots: [
        {
          frame: "stage",
          src: "/shots/sports/volleyball-league.webp",
          width: 1600,
          height: 601,
          alt: "A volleyball league table for U12 Girls after six matches: played, won, lost, sets won, sets lost and points for four squads, ours first on 15 points.",
          caption: "U12 Girls league, after six matches. SW and SL are sets won and lost.",
        },
      ],
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "volleyball",
      tone: "night",
      eyebrow: "The player card",
      title: "A rating card for every position",
      body: `${ratings("volleyball")} ratings from ${scale("volleyball")}, against what is expected of the player's age group, with the position beside them.`,
      points: [
        `The overall is the average of the ${ratings("volleyball")} ratings.`,
        TIER_LINE,
        "Each assessment keeps its version, so last season's card stays last season's.",
      ],
      ageRule:
        "Below the age the academy sets, everyone sees the tier and badges without numbers. Families see only their own child's card.",
      shot: card(
        "volleyball",
        "The volleyball card: Silver tier, overall 70, setter, against the U14 age group, with serve, reception, setting, attack, block and defence ratings.",
      ),
    },
    wordsSection("volleyball", {
      title: "Matches, courts and squads",
      lede: "Every screen, message and receipt uses volleyball's own words. Rename any of them for your academy; how volleyball is scored never changes.",
      example: "Saturday's match on Court 2: the squad meets at 09:00, MVP announced after.",
      caption: "How a match reminder reads for volleyball",
      column: "In volleyball",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "volleyball",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Ratings, positions and fitness tests",
      cards: [
        {
          title: `${ratings("volleyball")} ratings`,
          body: `Serve, reception, setting, attack, block and defence, each rated from ${scale("volleyball")} by the player's coach.`,
          icon: "medal",
        },
        {
          title: "Position",
          body: "Setter, outside hitter, opposite, middle blocker or libero. Recorded once, updated when it changes.",
          icon: "person",
        },
        {
          title: "Fitness tests",
          body: "A 20 m sprint, 5-0-5 agility and vertical jump, at every age. A new best can suggest a card change.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        `Coaches rate each attribute from ${scale("volleyball")} on the phone after a session.`,
        "Position is recorded on the player's profile.",
        "The coach approves a suggested change before the card moves.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Volleyball at your kind of academy",
      title: "Clubs and schools",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Squads, fixtures and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-volleyball",
        },
        {
          eyebrow: "Schools",
          title: "After-school sport, run properly",
          body: "Squads, registers and parent messages for a school's sport programme.",
          href: "/solutions/schools",
          linkLabel: "For schools",
          icon: "layers",
        },
      ],
    },
    faqSection("Volleyball", [
      {
        q: "Is volleyball built in, or on the universal profile?",
        a: "Built in. Volleyball has its own words, rating card and court board in Academorix, the same for every academy that runs it.",
      },
      {
        q: "How are matches scored?",
        a: `Matches are decided in sets. In a league, a win is worth ${sport("volleyball").competition.points.win} points; ties go to wins, then the ratio of sets and of points.`,
      },
      {
        q: "Do families see other children's ratings?",
        a: "No. A family sees only their own child's card. Coaches see the players in the squads they are assigned to.",
      },
    ]),
    ctaSection(
      "Bring your volleyball programme",
      "See Academorix with your own squads, courts and timetable in a 30-minute demo.",
    ),
  ],
};

/* ------------------------------------------------------------------------------ handball */

const HANDBALL: SportMeta = {
  slug: "handball",
  name: "Handball",
  pictogram: "sport-handball",
  theme: { heroVariant: "keyArc", motif: "grid", tint: "team", motion: "ballArc" },
  summary: "Squads of seven, positions from goalkeeper to pivot and a five-rating card.",
  tagline: "Rating cards, squads and matches",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "handball",
      parent: SPORTS_LINK,
      eyebrow: "Handball",
      title: "Run the fast break",
      titleMark: "fast break",
      body: `Squads of ${sport("handball").teamSize ?? 7}, positions from goalkeeper to pivot, matches in two halves with 7-metre throws, and a ${ratings("handball")}-rating card from throwing to speed.`,
      bullets: ["Squads and line-ups", "Two halves, 7-metre throws", abbrs("handball")],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the rating card", href: "#card" }, CLUBS],
      shot: card(
        "handball",
        "The handball card: Gold tier, overall 76, centre back, right hand, against the U16 age group, with throwing, passing, handling, defending and speed ratings.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(ratings("handball")),
          label: `ratings on the card, each from ${scale("handball")}`,
        },
        {
          value: n(options("handball", "position").length),
          label: "positions on the card, from goalkeeper to pivot",
        },
        {
          value: n(setPieces("handball")),
          label: "set pieces: throw-off, 9 m free throw, 7-metre throw and throw-in",
        },
        {
          value: n(formats("handball")),
          label: "competition formats: league, cup and tournament",
        },
      ],
    },
    rolesSection("handball", {
      title: "How Academorix runs handball",
      lede: "The same handball programme, seen by the owner, the coach, the family and the athlete, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Every squad, every court",
          points: [
            "Squads across age groups and branches, with capacity per court",
            "League and tournament fees per squad",
            "Court time without double-booking between squads",
          ],
        },
        coach: {
          headline: "Pick the seven from who is coming",
          points: [
            "Replies for the match before you name the line-up",
            "Positions and throwing hand on every player",
            "Rate throwing, passing, handling, defending and speed",
          ],
        },
        parent: {
          headline: "Know the throw-off, the court and the kit",
          points: [
            "Match reminders with the court and the meeting time",
            "Reply going or not going in one tap",
            "See the rating card rise over the season",
          ],
        },
        athlete: {
          headline: "Your card, your position, your season",
          points: [
            "Your overall rating and tier, from Bronze to Elite",
            "The ratings your coach wants you to work on",
            "Player of the match moments on your record",
          ],
        },
      },
    }),
    {
      _type: "sportCompetition",
      _key: "matches",
      anchor: "matches",
      sport: "handball",
      tone: "muted",
      eyebrow: "Matches and tables",
      title: "Goals, draws and 7-metre throws",
      lede: `A win earns ${sport("handball").competition.points.win} points and a draw ${sport("handball").competition.points.draw ?? 0}. League tables rank by points, then head-to-head, goal difference and goals scored. A cup match level at the end is settled by ${sport("handball").competition.knockoutDecider ?? "7-metre throws"}.`,
      points: [
        { text: "Leagues, cups and tournaments across the academy" },
        { text: "Results entered once, on the phone, at the court side" },
        { text: "Families see the score the moment the coach saves it" },
      ],
      shots: [
        {
          frame: "stage",
          src: "/shots/sports/handball-league.webp",
          width: 1600,
          height: 603,
          alt: "A handball league table for U12 Boys after six matches: played, won, drawn, lost, goals for, goals against and points for four squads, ours first on 10 points.",
          caption: "U12 Boys league, after six matches. GF and GA are goals for and against.",
        },
      ],
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "handball",
      tone: "night",
      eyebrow: "The player card",
      title: "A rating card from throwing to speed",
      body: `${ratings("handball")} ratings from ${scale("handball")}, against what is expected of the player's age group, with position and throwing hand beside them.`,
      points: [
        `The overall is the average of the ${ratings("handball")} ratings.`,
        TIER_LINE,
        "Each assessment keeps its version, so last season's card stays last season's.",
      ],
      ageRule:
        "Below the age the academy sets, everyone sees the tier and badges without numbers. Families see only their own child's card.",
      shot: card(
        "handball",
        "The handball card: Gold tier, overall 76, centre back, right hand, against the U16 age group, with throwing, passing, handling, defending and speed ratings.",
      ),
    },
    {
      _type: "sportStudio",
      _key: "studio",
      eyebrow: "Coach Studio",
      title: "Draw it on the court you train on",
      body: "A field board on the handball court: players, cones, passes and runs, drawn in steps and shared with the squad.",
      points: [
        { text: "Set pieces: throw-off, 9 m free throw, 7-metre throw and throw-in" },
        {
          text: `Line-ups with up to ${sport("handball").studio.maxBench ?? 0} on the bench`,
        },
        { text: "Session plans from the drill library, block by block" },
        { text: "A first draft of a drill from the assistant", status: "beta" },
      ],
    },
    wordsSection("handball", {
      title: "Matches, courts and squads",
      lede: "Every screen, message and receipt uses handball's own words. Rename any of them for your academy; how handball is scored never changes.",
      example:
        "Sunday's match on Court 1: the squad meets at 16:00, player of the match announced after.",
      caption: "How a match reminder reads for handball",
      column: "In handball",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "handball",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Ratings, positions and fitness tests",
      cards: [
        {
          title: `${ratings("handball")} ratings`,
          body: `Throwing, passing, ball handling, defending and speed, each rated from ${scale("handball")} by the player's coach.`,
          icon: "medal",
        },
        {
          title: "Position and hand",
          body: "Goalkeeper, wings, backs and pivot, and the throwing hand. Recorded once, updated when they change.",
          icon: "person",
        },
        {
          title: "Fitness tests by age",
          body: "20 m sprint, 5-0-5 agility and vertical jump from age 5; the Yo-Yo test joins from age 12. A new best can suggest a card change.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        `Coaches rate each attribute from ${scale("handball")} on the phone after a session.`,
        "Position and throwing hand are recorded once and updated when they change.",
        "The coach approves a suggested change before the card moves.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Handball at your kind of academy",
      title: "Clubs and academies",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Squads, fixtures and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-handball",
        },
        {
          eyebrow: "Sports academies",
          title: "One academy, every branch",
          body: "Pathways from the youngest squads to the oldest, across every branch.",
          href: "/solutions/sports-academies",
          linkLabel: "For sports academies",
          icon: "layers",
        },
      ],
    },
    faqSection("Handball", [
      {
        q: "Is handball built in, or on the universal profile?",
        a: "Built in. Handball has its own words, rating card and court board in Academorix, the same for every academy that runs it.",
      },
      {
        q: "How are league tables decided?",
        a: `${sport("handball").competition.points.win} points for a win and ${sport("handball").competition.points.draw ?? 0} for a draw. Ties go to head-to-head, goal difference, then goals scored.`,
      },
      {
        q: "Do families see other children's ratings?",
        a: "No. A family sees only their own child's card. Coaches see the players in the squads they are assigned to.",
      },
    ]),
    ctaSection(
      "Bring your handball programme",
      "See Academorix with your own squads, courts and timetable in a 30-minute demo.",
    ),
  ],
};

/* --------------------------------------------------------------------------------- padel */

const PADEL: SportMeta = {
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
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "padel",
      parent: SPORTS_LINK,
      eyebrow: "Padel",
      title: "Play off the walls",
      titleMark: "walls",
      body: "Practice groups by level, matches in pairs, a ladder players can climb, and a rating card built from serve, volley, bandeja, wall play and movement.",
      bullets: ["Groups and courts", "A ladder to climb", abbrs("padel")],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the ladder card", href: "#card" }, CLUBS],
      shot: card(
        "padel",
        "The padel ladder card: Silver tier, overall 69, right side, against the U16 age group, 2nd of 10 on the ladder, with serve, volley, bandeja, wall play and movement ratings.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        { value: n(ratings("padel")), label: `ratings on the card, each from ${scale("padel")}` },
        {
          value: n(options("padel", "side").length),
          label: "sides, right and left, kept on the player's profile",
        },
        { value: n(formats("padel")), label: "competition formats: tournament, cup and league" },
        {
          value: n(tieBreaks("padel")),
          label: "steps to order a table: wins, head-to-head, sets, then games",
        },
      ],
    },
    rolesSection("padel", {
      title: "How Academorix runs padel",
      lede: "The same padel programme, seen by the owner, the coach, the family and the player, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Courts booked, groups full",
          points: [
            "Group practice and private lessons on one court calendar",
            "A capacity on every session, so a court never overbooks",
            "Memberships and term fees billed on their own",
          ],
        },
        coach: {
          headline: "Groups, pairs and a fair ladder",
          points: [
            "Practice groups by level, private lessons in between",
            "Ladder results entered after each match",
            "Rate serve, volley, bandeja, wall play and movement",
          ],
        },
        parent: {
          headline: "Which court, which coach, what next",
          points: [
            "Practice times and court numbers, with changes sent to you",
            "Ladder place and recent results",
            "Fees and receipts in one place",
          ],
        },
        athlete: {
          headline: "Your side, your rating, your next match",
          points: [
            "Where you sit on the ladder, and who you can challenge",
            "Your strongest and weakest stroke",
            "Your side, right or left, on your card",
          ],
        },
      },
    }),
    {
      _type: "sportCompetition",
      _key: "ladders",
      anchor: "ladders",
      sport: "padel",
      tone: "muted",
      eyebrow: "Matches and ladders",
      title: "Matches in pairs, a ladder to climb",
      lede: "Padel is played in pairs and decided in sets. Run a ladder inside each group, and tournaments, cups and leagues across the academy.",
      items: [
        {
          title: "A ladder for each group",
          body: "Anyone may challenge a player a few places above. A challenger who wins takes the place; the academy sets how far a challenge reaches and how long players have to play.",
          icon: "chartLine",
        },
        {
          title: "Tournaments and cups",
          body: "Brackets for the knockout rounds, with every result kept as sets and games.",
          icon: "branches",
        },
        {
          title: "Leagues",
          body: `${sport("padel").competition.points.win} point for a win. Ties go to wins, then head-to-head, then the ratio of sets and of games.`,
          icon: "medal",
        },
        {
          title: "Live scoring",
          body: "Points, games and sets on the coach's phone, pair against pair, with each player's side as their position.",
          icon: "flag",
          status: "coming",
        },
      ],
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "padel",
      tone: "night",
      eyebrow: "The player card",
      title: "A ladder card, with a side",
      body: `${ratings("padel")} ratings from ${scale("padel")}, against what is expected of the player's age group, the player's place on the ladder, and the side they play.`,
      points: [
        "The overall is the average of serve, volley, bandeja, wall play and movement.",
        TIER_LINE,
        "The ladder place comes from match results, never typed by hand.",
      ],
      ageRule:
        "Below the age the academy sets, players see the tier and badges, with no numbers and no ladder place. Families see only their own child's card.",
      shot: {
        frame: "stage",
        theme: "dark",
        src: "/shots/sports/padel-ladder-card.webp",
        width: 1323,
        height: 1188,
        alt: "The padel ladder card as staff see it: Silver tier, overall 69, right side, serve 66, volley 72, bandeja 68, wall play 70, movement 71, ladder 2nd of 10. Below it, what a family sees by age: a 15-year-old sees ratings and the ladder place, an 8-year-old sees the tier only.",
        caption: "The academy chooses the age from which numbers show.",
      },
    },
    {
      _type: "sportStudio",
      _key: "studio",
      flip: true,
      eyebrow: "Coach Studio",
      title: "Drills drawn on a padel court",
      body: "A field board on the padel court, glass and all: players, cones, the serve and the ball's path, drawn in steps and shared with the group.",
      points: [
        { text: "Set pieces: serve from the right side, serve from the left side, and the return" },
        { text: "Cones, disc markers and balls for every drill" },
        { text: "Session plans from the drill library, block by block" },
        { text: "A first draft of a drill from the assistant", status: "beta" },
      ],
      shot: {
        frame: "stage",
        src: "/shots/sports/padel-court-board.webp",
        width: 1600,
        height: 1375,
        status: "beta",
        alt: "Coach Studio's field board on a padel court, 20 by 10 metres, for a junior padel group: player 1 serves from the right side across to two target cones, player 2 waits at the net, two opponents receive. The assistant's draft adds a return off the back glass, dashed, waiting to be kept or discarded.",
        caption: "The serve drawn on padel's own court, glass included.",
      },
    },
    wordsSection("padel", {
      title: "Matches, practice and sides",
      lede: "Every screen, message and receipt uses padel's own words. Rename any of them for your academy; how padel is scored never changes.",
      example:
        "Thursday's practice on Court 3: the group plays ladder matches in pairs after the drills.",
      caption: "How a practice reminder reads for padel",
      column: "In padel",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "padel",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Strokes, movement and the side you play",
      cards: [
        {
          title: "Four strokes",
          body: `Serve, volley, bandeja and wall play, each rated from ${scale("padel")} by the player's coach.`,
          icon: "medal",
        },
        {
          title: "Movement and side",
          body: `Movement rated from ${scale("padel")}, and the side the player plays, right or left, kept on the profile.`,
          icon: "person",
        },
        {
          title: "Fitness tests",
          body: "A 20 m sprint and the spider drill, at every age. A new best can suggest a card change.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        `Coaches rate each stroke from ${scale("padel")}, during or after practice.`,
        "Ladder places update from entered match results.",
        "The coach approves a suggested change before the card moves.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Padel beside your other sports",
      title: "One academy, every court",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Groups, fixtures and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-padel",
        },
        {
          eyebrow: "Multi-sport centres",
          title: "Many sports, one front desk",
          body: "Padel next to tennis or football, with one family account and one set of fees.",
          href: "/solutions/multi-sport-centres",
          linkLabel: "For multi-sport centres",
          icon: "layers",
        },
      ],
    },
    faqSection("Padel", [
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
      {
        q: "Does video analysis work for padel?",
        a: "Not today. Video analysis is in beta and tuned for football first. Padel coaches use the court board, ladder results and ratings.",
      },
    ]),
    ctaSection(
      "Bring your padel programme",
      "See Academorix with your own groups, courts and ladder in a 30-minute demo.",
    ),
  ],
};

/* ----------------------------------------------------------------------------- athletics */

const ATHLETICS: SportMeta = {
  slug: "athletics",
  name: "Athletics",
  pictogram: "sport-athletics",
  theme: { heroVariant: "trackCurve", motif: "track", tint: "individual", motion: "sprint" },
  summary: "Events, marks and best marks on a card per athlete.",
  tagline: "Best marks and events",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "athletics",
      parent: SPORTS_LINK,
      eyebrow: "Athletics",
      title: "Chase your best marks",
      titleMark: "best",
      body: "Sessions, registers, progress notes and payments, plus a board of best marks for each athlete: track times and jumps, on the same time-trial model swimming uses.",
      bullets: ["Sessions and groups", "Best marks per event", "Track times and jumps"],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the best-marks card", href: "#card" }, CLUBS],
      shot: card(
        "athletics",
        "The athletics best-marks card for a sprinter: 100m in 13.42 s, 200m in 28.10 s, no 400m time yet, and a long jump of 4.12 m.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        {
          value: n(attrs("athletics").filter((a) => a.type === "duration").length),
          label: "track events on the card: 100m, 200m and 400m",
        },
        {
          value: n(attrs("athletics").filter((a) => a.type === "number").length),
          label: "jumps recorded in metres: long jump and high jump",
        },
        {
          value: n(options("athletics", "eventGroup").length),
          label: "event groups, from sprints to combined",
        },
        { value: n(formats("athletics")), label: "competition formats: gala and league" },
      ],
    },
    rolesSection("athletics", {
      title: "How Academorix runs athletics",
      lede: "The same athletics programme, seen by the owner, the coach, the family and the athlete, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Track time, well used",
          points: [
            "Track and field sessions by group and age",
            "Competition entries and fees",
            "Coach cover across branches",
          ],
        },
        coach: {
          headline: "Groups, sessions and times",
          points: [
            "Sprint, distance and field groups on one schedule",
            "Registers offline at the track",
            "Times and distances recorded per event",
          ],
        },
        parent: {
          headline: "Every race, every best mark",
          points: [
            "Session and competition reminders",
            "Progress notes from the coach",
            "Best marks as they are set",
          ],
        },
        athlete: {
          headline: "Your events, your bests",
          points: [
            "Your best marks by event",
            "Your event group: sprints, distance, jumps, throws or combined",
            "Attendance streaks this term",
          ],
        },
      },
    }),
    {
      _type: "sportGroups",
      _key: "groups",
      tone: "muted",
      flip: true,
      eyebrow: "Event groups",
      title: "Sprints, distance and field, on one schedule",
      body: "Each group has its own roster, coaches, sessions, register and fees. Every athlete carries an event group, so a session plan reaches the right athletes.",
      points: [
        { text: "Event groups from sprints to combined events" },
        { text: "The register on the coach's phone at the track, even with no signal" },
        { text: "Meet entries and fees in one place" },
      ],
      photo: { photo: "img-028" },
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "athletics",
      tone: "night",
      eyebrow: "The player card",
      title: "A board of best marks",
      body: "An athlete's card holds best times on the track and best marks in the jumps, with the event group beside them. Lower is better for a time, so there is no tier.",
      points: [
        "Best times over 100m, 200m and 400m, and in the long jump",
        "Built on the time-trial model the registry already uses for swimming",
        "Event group on the card",
      ],
      ageRule:
        "Below the age the academy sets, families see best-mark badges without numbers. Families see only their own child's card.",
      shot: card(
        "athletics",
        "The athletics best-marks card for a sprinter: 100m in 13.42 s, 200m in 28.10 s, no 400m time yet, and a long jump of 4.12 m.",
      ),
    },
    wordsSection("athletics", {
      title: "Meets, tracks and marks",
      lede: "Every screen, message and receipt uses athletics's own words. Rename any of them for your academy.",
      example: "Wednesday's training at the track: the squad runs 3 × 150m before long jump.",
      caption: "How a training reminder reads for athletics",
      column: "In athletics",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "athletics",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Times, distances and event groups",
      cards: [
        {
          title: "Track times",
          body: "100m, 200m and 400m in seconds. A faster time becomes the new best; slower times stay as history.",
          icon: "clock",
        },
        {
          title: "Jumps",
          body: "Long jump and high jump in metres, beside the track times.",
          icon: "chart",
        },
        {
          title: "Fitness tests",
          body: "A 20 m sprint, vertical jump and 5-0-5 agility, at every age. They show fitness over time.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        "Times per track event, lower is better.",
        "Long jump and high jump recorded in metres.",
        "Best marks are versioned like every attribute set.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Athletics at your kind of academy",
      title: "Clubs and schools",
      items: [
        {
          eyebrow: "Clubs",
          title: "Matchday, sorted by Thursday",
          body: "Groups, meets and memberships for a club's whole week.",
          href: "/solutions/clubs",
          linkLabel: "Academorix for clubs",
          pictogram: "sport-athletics",
        },
        {
          eyebrow: "Schools",
          title: "After-school sport, run properly",
          body: "Groups, registers and parent messages for a school's sport programme.",
          href: "/solutions/schools",
          linkLabel: "For schools",
          icon: "layers",
        },
      ],
    },
    faqSection("Athletics", [
      {
        q: "Are field events included?",
        a: "Yes. Jumps are recorded in metres alongside track times. Share your event list in a demo.",
      },
      {
        q: "Can we record meet results?",
        a: "Yes. Meets record times and distances per event, with placings and points.",
      },
    ]),
    ctaSection(
      "Bring your athletics programme",
      "See Academorix with your own groups, tracks and timetable in a 30-minute demo.",
    ),
  ],
};

/* ---------------------------------------------------------------------------- gymnastics */

const GYMNASTICS: SportMeta = {
  slug: "gymnastics",
  name: "Gymnastics",
  pictogram: "sport-gymnastics",
  theme: { heroVariant: "apparatus", motif: "floor", tint: "youth", motion: "levelFill" },
  summary: "Levels and apparatus skills on a dedicated level card.",
  tagline: "Levels and apparatus",
  sections: [
    {
      _type: "sportHero",
      _key: "hero",
      sport: "gymnastics",
      parent: SPORTS_LINK,
      eyebrow: "Gymnastics",
      title: "Level up, skill by skill",
      titleMark: "Level",
      body: "Classes, registers, progress notes and payments, plus a level card that tracks each gymnast's level and the skills passed on floor, vault, bars and beam.",
      bullets: [
        "Classes and capacity",
        "Levels and apparatus skills",
        `${options("gymnastics", "discipline").length} disciplines`,
      ],
      ctas: [{ label: "Book a demo", href: DEMO_HREF, variant: "primary" }],
      links: [{ label: "See the level card", href: "#card" }, CLUBS],
      shot: card(
        "gymnastics",
        "The gymnastics level card: level 4, artistic, with skills passed towards level 5: floor 6 of 8, vault 4 of 6, bars 3 of 7, beam 5 of 8.",
      ),
    },
    {
      _type: "facts",
      _key: "facts",
      items: [
        { value: n(maxOf("gymnastics", "level")), label: "levels on the card, from 1 up" },
        {
          value: n(sport("gymnastics").card.stats.length),
          label: "apparatus with skills to pass: floor, vault, bars and beam",
        },
        {
          value: n(options("gymnastics", "discipline").length),
          label: "disciplines: artistic, rhythmic, trampoline and acrobatic",
        },
        { value: n(tests("gymnastics")), label: "fitness tests: sit and reach and vertical jump" },
      ],
    },
    rolesSection("gymnastics", {
      title: "How Academorix runs gymnastics",
      lede: "The same gymnastics programme, seen by the owner, the coach, the family and the gymnast, each with only what they are allowed to see.",
      roles: {
        owner: {
          headline: "Busy halls, fair waiting lists",
          points: [
            "Class capacity by level and time slot",
            "Waiting lists that fill a place when one frees",
            "Term fees and competition entries invoiced",
          ],
        },
        coach: {
          headline: "Skills signed off as they land",
          points: [
            "Class registers on the phone, even offline",
            "Skills passed per apparatus, signed off in the session",
            "Ratio checks per class and age group",
          ],
        },
        parent: {
          headline: "See the level, not just the class",
          points: [
            "Class times and changes sent to you",
            "Progress notes from the coach",
            "Level and skills passed on every apparatus",
          ],
        },
        athlete: {
          headline: "Your next skill, your next level",
          points: [
            "Skills you have landed and what is next",
            "Your level and skills on every apparatus",
            "Attendance streaks this term",
          ],
        },
      },
    }),
    {
      _type: "sportGroups",
      _key: "classes",
      tone: "muted",
      flip: true,
      eyebrow: "Classes",
      title: "Classes by level, coaches on every apparatus",
      body: "Each class has its own roster, coaches, sessions, register and fees. Skills are signed off in the session, towards the next level.",
      points: [
        { text: "Class capacity by level and time slot" },
        { text: "Waiting lists that fill a place when one frees" },
        { text: "Ratio checks per class and age group" },
      ],
      photo: { photo: "img-024" },
    },
    {
      _type: "playerCard",
      _key: "card",
      anchor: "card",
      sport: "gymnastics",
      tone: "night",
      eyebrow: "The player card",
      title: "A level card, by discipline",
      body: "A gymnast's card holds the level, front and centre, and the skills passed on each apparatus towards the next one.",
      points: [
        `Level 1 to ${maxOf("gymnastics", "level")}, front and centre`,
        "Floor, vault, bars and beam shown as skills passed of total",
        "Discipline on the card: artistic, rhythmic, trampoline or acrobatic",
      ],
      ageRule:
        "The level moves only when the coach records it. Families see only their own child's card.",
      shot: card(
        "gymnastics",
        "The gymnastics level card: level 4, artistic, with skills passed towards level 5: floor 6 of 8, vault 4 of 6, bars 3 of 7, beam 5 of 8.",
      ),
    },
    wordsSection("gymnastics", {
      title: "Competitions, training and the gym",
      lede: "Every screen, message and receipt uses gymnastics's own words. Rename any of them for your gym.",
      example: "Monday's training in the gym: each squad rotates floor, vault, bars and beam.",
      caption: "How a training reminder reads for gymnastics",
      column: "In gymnastics",
    }),
    {
      _type: "sportAttributes",
      _key: "attributes",
      sport: "gymnastics",
      tone: "muted",
      eyebrow: "What is measured",
      title: "Levels, skills and disciplines",
      cards: [
        {
          title: "Level",
          body: `Level 1 to ${maxOf("gymnastics", "level")}, moved by the coach when the gymnast is ready.`,
          icon: "medal",
        },
        {
          title: "Skills per apparatus",
          body: "Skills passed on floor, vault, bars and beam, each out of the level's total.",
          icon: "chart",
        },
        {
          title: "Fitness tests",
          body: "Sit and reach and vertical jump, at every age. They show fitness over time.",
          icon: "checklist",
        },
      ],
      howAssessed: [
        "Coaches sign off skills per apparatus towards the next level.",
        "The level moves when the coach records it, never on its own.",
        "Levels are versioned like every attribute set.",
      ],
    },
    {
      _type: "sportLinks",
      _key: "solutions",
      eyebrow: "Gymnastics at your kind of academy",
      title: "Gyms and activity centres",
      items: [
        {
          eyebrow: "Gyms and activity centres",
          title: "Classes full, waiting lists fair",
          body: "Classes by level, waiting lists and family accounts with several children.",
          href: "/solutions/gyms-and-activity-centres",
          linkLabel: "For gyms and activity centres",
          pictogram: "sport-gymnastics",
        },
        {
          eyebrow: "Multi-sport centres",
          title: "Many sports, one front desk",
          body: "Gymnastics next to swimming or football, with one family account and one set of fees.",
          href: "/solutions/multi-sport-centres",
          linkLabel: "For multi-sport centres",
          icon: "layers",
        },
      ],
    },
    faqSection("Gymnastics", [
      {
        q: "Can we use our own levels?",
        a: `The level card runs from 1 to ${maxOf("gymnastics", "level")} so progress stays comparable. You can rename words like Squad and Competition for your gym.`,
      },
      {
        q: "Does it cover rhythmic and trampoline?",
        a: "Yes. Every gymnast has a discipline, artistic, rhythmic, trampoline or acrobatic, and the same level card.",
      },
    ]),
    ctaSection(
      "Bring your gymnastics programme",
      "See Academorix with your own classes, levels and timetable in a 30-minute demo.",
    ),
  ],
};

/* ------------------------------------------------------------------------- the sport docs */

const BY_KEY: Partial<Record<SportKey, SportMeta>> = {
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
};

/** A page for every registry sport, in registry order. */
const SPORT_PAGES: SportDoc[] = REGISTRY_SPORTS.map((k) => BY_KEY[k])
  .filter((m): m is SportMeta => Boolean(m))
  .map(toDoc);

/* --------------------------------------------------------------------------- the index */

/** One line about each sport's card on the index tiles. */
const DIRECTORY_CARD: Partial<Record<SportKey, string>> = {
  football: `Rating card: ${ratings("football")} ratings and a tier`,
  swimming: "Lane card: best 50m time in each stroke",
  tennis: `Ladder card: ${ratings("tennis")} ratings and a ladder place`,
  basketball: "Rating card with a stat line",
  karate: "Belt card: belt, stripes and ratings",
  gymnastics: "Level card by discipline",
  athletics: "Best marks: times and distances",
  volleyball: "Rating card and a tier",
  handball: "Rating card and a tier",
  padel: "Ladder card: ratings, a ladder place and a side",
};

const SPORTS_INDEX: PageDoc = {
  _type: "page",
  _id: "page.sports",
  slug: "sports",
  path: "/sports",
  title: "Sports",
  seo: {
    title: "Every sport, its own card",
    description: `${SPORT_COUNT} sports built into Academorix, each with its own words, player card and coaching board. Any other sport runs on the universal profile.`,
  },
  sections: [
    {
      _type: "sportsHero",
      _key: "hero",
      eyebrow: "Sports",
      title: "Speaks your sport",
      titleMark: "your",
      body: `${SPORT_COUNT} sports are built into Academorix, each with its own words, player card and coaching board. Any other sport runs on the universal profile, in the words you choose.`,
      link: { label: "Your sport isn't listed?", href: "#any-sport" },
      shot: {
        frame: "browser",
        theme: "dark",
        url: "app.academorix.com",
        src: "/shots/sports/index-sports-you-run.webp",
        width: 1600,
        height: 487,
        alt: "Sports and words in the console: the academy runs football, swimming and karate, with seven more sports ready to switch on, each with its own words",
        caption:
          "Switch on the sports you run. Each comes with its own words, which you can rename.",
      },
    },
    {
      _type: "sportDirectory",
      _key: "list",
      anchor: "sports",
      eyebrow: "Every sport, its own card",
      title: `${SPORT_COUNT} sports, built in`,
      lede: "The words below are what coaches, families and athletes see: the event, the session, the venue and the group.",
      items: REGISTRY_SPORTS.map((k) => ({
        sport: k,
        card: DIRECTORY_CARD[k] ?? "Rating card and a tier",
        linkLabel: `See ${(BY_KEY[k]?.name ?? sport(k).name).toLowerCase()}`,
      })),
      capabilities: [
        { key: "FORMATIONS", label: "Formations" },
        { key: "LINEUP_BUILDER", label: "Line-ups" },
        { key: "LEAGUE_TABLE", label: "League tables" },
        { key: "BRACKET_TOURNAMENT", label: "Brackets" },
        { key: "DRILL_LIBRARY", label: "Drills" },
        { key: "BELT_PROGRESSION", label: "Belt gradings" },
        { key: "TIME_TRIALS", label: "Time trials" },
        { key: "TACTICAL_BOARD", label: "Tactics board" },
        { key: "ATHLETICS_TRACK", label: "Track and field marks" },
      ],
      other: {
        title: "Your sport",
        body: "Any other sport runs on the universal profile: a rating card, an open field board, and words you rename to fit.",
        link: { label: "Tell us about your sport", href: "/contact" },
      },
    },
    {
      _type: "cardGallery",
      _key: "cards",
      anchor: "cards",
      tone: "night",
      eyebrow: "Player cards",
      title: "One card, shaped by each sport",
      lede: `Football gets ${ratings("football")} ratings, swimming the best time in each stroke, tennis a ladder place, karate a belt and its stripes. The brand stays; the sport changes what is measured.`,
      sports: [...REGISTRY_SPORTS],
      shot: {
        frame: "browser",
        theme: "dark",
        url: "app.academorix.com",
        src: "/shots/sports/index-four-cards.webp",
        width: 1600,
        height: 407,
        alt: "Four approved player cards: football with six ratings and a Gold tier, swimming with four best times, tennis with five ratings and a ladder place, karate with an orange belt and two of three stripes",
        caption: "Families see only their own child's card.",
      },
      points: [
        {
          title: "Rated against the age group",
          body: "A rating of 76 means against what is expected of an under 12, so a younger player is never measured against adults.",
        },
        {
          title: "No numbers for the youngest",
          body: "Below an age the academy chooses, everyone sees the tier and badges only: coaches, families and the athlete alike.",
        },
        {
          title: "The coach approves",
          body: "Measured times and wearable data arrive as suggestions. A card changes only when the athlete's coach approves it.",
        },
      ],
      cardAlt: "The {sport} card as staff see it",
    },
    {
      _type: "sportStudioModes",
      _key: "studio",
      eyebrow: "Coach Studio",
      title: "One editor, three kinds of board",
      lede: "Each sport opens the editor that fits how it is coached.",
      items: [
        {
          mode: "field",
          title: "A field board",
          body: `For team and court sports: the sport's own pitch or court, players, arrows, set pieces and line-ups. Football has ${surfaces("football")} surfaces, from 11-a-side to futsal.`,
          pictogram: "sport-football",
        },
        {
          mode: "sets",
          title: "A set builder",
          body: "For swimming and athletics: reps, distance, stroke, send-off and zone, with totals per zone and time in the water.",
          pictogram: "sport-swimming",
        },
        {
          mode: "sequence",
          title: "A sequence",
          body: "For karate and gymnastics: steps with technique, stance, side, reps and a coaching cue, shared with athletes.",
          pictogram: "sport-martial-arts",
        },
      ],
    },
    {
      _type: "sportRegistry",
      _key: "registry",
      anchor: "any-sport",
      tone: "muted",
      eyebrow: "One registry, no forks",
      title: "The same sport for every academy",
      body: "How a sport scores, what its card measures and which boards it uses are written once in Academorix, the same for every academy. You choose the sports you run and rename the words; you never rebuild a sport. That is how cards compare fairly and every improvement reaches every academy.",
      points: [
        "Attribute sets are versioned, so last season's records keep the version they were recorded under",
        "A sport with active enrolments cannot be switched off by accident",
      ],
      aside: {
        eyebrow: "Your sport isn't listed",
        title: "Start on the universal profile",
        points: [
          "Sessions, registers, fees and safety work exactly the same",
          "Rename Event, Session, Venue and Group to your sport's words",
          "A rating card and an open field board until your sport is built in",
        ],
        link: { label: "Tell us about your sport", href: "/contact" },
      },
    },
    {
      _type: "cta",
      _key: "cta",
      title: "Running more than one sport?",
      body: "Every sport you run sits in one academy, one family account and one set of fees. See it with your own sports in a demo.",
      primary: { label: "Book a demo", href: DEMO_HREF },
      secondary: { label: "Talk to sales", href: "/contact" },
    },
  ],
};

export const DOCS: AnyDoc[] = [SPORTS_INDEX, ...SPORT_PAGES];
