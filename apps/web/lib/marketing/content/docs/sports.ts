/**
 * `sport` documents — one per coded sport in the registry, plus roadmap sports that run on
 * the universal profile today. Sport words, attributes and card labels come from
 * `@academorix/domain` at render time; these documents hold only the marketing copy and the
 * page theme.
 */
import { REGISTRY_SPORTS, sport } from "@academorix/domain";
import type { PictogramName } from "@academorix/brand/pictograms";

import { DEMO_HREF } from "../../site";
import type { PersonaKey, SportDoc, SportTheme } from "../schema";

interface SportCopy {
  slug: string;
  name: string;
  pictogram: PictogramName;
  status: SportDoc["status"];
  theme: SportTheme;
  summary: string;
  tagline: string;
  heroTitle: string;
  heroMark: string;
  heroBody: string;
  bullets: string[];
  roles: Record<PersonaKey, { headline: string; points: string[] }>;
  cardPoints: string[];
  example: string;
  howAssessed: string[];
  faq: { q: string; a: string }[];
}

const COPY: SportCopy[] = [
  {
    slug: "football",
    tagline: "Rating cards, squads & matches",
    name: "Football",
    pictogram: "sport-football",
    status: "registry",
    theme: { heroVariant: "pitchDiagonal", motif: "pitch", tint: "team", motion: "ballArc" },
    summary: "Squads, positions, matches and a rating card every player wants to level up.",
    heroTitle: "Run the whole pitch",
    heroMark: "pitch",
    heroBody:
      "Squads by age group, positions and preferred foot, match days with line-ups and results, and a six-stat rating card that moves when a player does.",
    bullets: ["Squads and line-ups", "Match-day RSVP", "PAC · SHO · PAS · DRI · DEF · PHY"],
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
        headline: "Pick the squad from who's actually coming",
        points: [
          "Replies for Saturday's match before you name the line-up",
          "Positions and preferred foot on every player",
          "Rate PAC, SHO, PAS, DRI, DEF and PHY after the session, pitch-side",
        ],
      },
      parent: {
        headline: "Know the kick-off, the pitch and the kit",
        points: [
          "Match reminders with pitch number and meeting time",
          "Reply going or not going in one tap",
          "See the rating card rise over the season",
        ],
      },
      athlete: {
        headline: "Your card, your position, your season",
        points: [
          "Your overall rating and tier, from Bronze to Elite",
          "The two stats your coach wants you to work on",
          "Player of the match moments on your record",
        ],
      },
    },
    cardPoints: [
      "Overall is the average of the six rated attributes",
      "Tier rises Bronze → Silver → Gold → Elite as the rating grows",
      "Each assessment is versioned, so last season's card stays last season's",
    ],
    example:
      "Saturday's Match on Pitch 2 — the Squad meets at 08:30, Player of the match announced after.",
    howAssessed: [
      "Coaches rate each attribute 1–99 on the phone after a session",
      "Position and preferred foot are recorded once and updated when they change",
      "The head coach reviews before the card updates for families",
    ],
    faq: [
      {
        q: "Can we run small-sided formats as well as 11-a-side?",
        a: "Yes. Squads and line-ups aren't tied to one format — a U8 5-a-side squad and a U16 11-a-side squad live side by side.",
      },
      {
        q: "Do families see other children's ratings?",
        a: "No. A family sees only their own child's card. Coaches see the players in the squads they're assigned to.",
      },
      {
        q: "Can we use our own attribute names?",
        a: "The six football attributes come from the sport registry so every academy's cards compare fairly. You can relabel terms like Match or Squad for your academy.",
      },
    ],
  },
  {
    slug: "swimming",
    tagline: "Lane cards, sets & galas",
    name: "Swimming",
    pictogram: "sport-swimming",
    status: "registry",
    theme: { heroVariant: "laneRipple", motif: "lanes", tint: "aquatic", motion: "ripple" },
    summary: "Lanes, sets, personal bests and meets — progress measured in hundredths.",
    heroTitle: "Every hundredth counts",
    heroMark: "hundredth",
    heroBody:
      "Lane allocation by ability, sets for each swim session, personal bests per stroke and distance, and meet entries — with the improvement shown to the hundredth.",
    bullets: ["Lanes and sets", "PBs per stroke × distance", "Meets and entries"],
    roles: {
      owner: {
        headline: "Fill every lane, not just the pool",
        points: [
          "Lane capacity per session, so a busy slot never overbooks",
          "Pool hire and coach cost against session fees",
          "Waiting lists that move swimmers up when a lane frees",
        ],
      },
      coach: {
        headline: "Sets, lanes and times from the poolside",
        points: [
          "Swimmers grouped into lanes by ability, moved with a drag",
          "Take the register with no signal at the pool — it syncs later",
          "Log 50m times per stroke; a new PB is flagged instantly",
        ],
      },
      parent: {
        headline: "See the PB the moment it happens",
        points: [
          "Session reminders with the pool and lane",
          "Personal bests with the time dropped since last time",
          "Meet entries and fees in one place",
        ],
      },
      athlete: {
        headline: "Race your own last time",
        points: [
          "Your PBs for freestyle, backstroke, breaststroke and butterfly",
          "Improvement since your last PB, to the hundredth",
          "Your lane and set for the next session",
        ],
      },
    },
    cardPoints: [
      "Times come from the registry's duration attributes, lower is better",
      "The headline is the event with the biggest recent improvement",
      "Splits and points scores sit alongside the PBs",
    ],
    example: "Tuesday's Swim session in Pool A — the Squad swims 4 × 50m on the minute.",
    howAssessed: [
      "Coaches enter times per stroke and distance, in seconds and hundredths",
      "A faster time becomes the new PB automatically; slower times are kept as history",
      "The main stroke is recorded on the swimmer's profile",
    ],
    faq: [
      {
        q: "Can we record short-course and long-course times separately?",
        a: "Times are recorded against the event you set up. Short-course and long-course pools are separate venues, so their times stay apart.",
      },
      {
        q: "Does it work at a pool with no signal?",
        a: "Yes. The coach app takes the register and times offline and syncs when it's back online.",
      },
      {
        q: "Can swimmers move lanes mid-term?",
        a: "Yes. Lane changes apply from the next session; attendance history stays where it was recorded.",
      },
    ],
  },
  {
    slug: "tennis",
    tagline: "Ladders, courts & lessons",
    name: "Tennis",
    pictogram: "sport-tennis",
    status: "registry",
    theme: {
      heroVariant: "courtPerspective",
      motif: "tennisCourt",
      tint: "individual",
      motion: "rally",
    },
    summary: "Courts, groups, a club ladder and a stroke-by-stroke rating.",
    heroTitle: "Climb the ladder",
    heroMark: "ladder",
    heroBody:
      "Court bookings for practice groups and private lessons, a ladder players can climb, and a rating card built from serve, forehand, backhand, volley and movement.",
    bullets: ["Courts and lessons", "Club ladder", "Stroke ratings"],
    roles: {
      owner: {
        headline: "Courts booked, lessons paid",
        points: [
          "Group practice and private lessons on the same court calendar",
          "Coach utilisation across courts and branches",
          "Lesson packs and memberships billed automatically",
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
          "Lesson times and court numbers, with changes pushed to you",
          "Ladder position and recent results",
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
    cardPoints: [
      "Rating from the five rated strokes and movement",
      "Ladder rank with the group size, updated from results",
      "Recent form as W and L — letters, never colour alone",
    ],
    example: "Thursday's Practice on Court 3 — the Group plays a ladder Match after the drills.",
    howAssessed: [
      "Coaches rate each stroke 1–99 during or after practice",
      "Ladder positions update from entered match results",
      "Playing hand is kept on the profile",
    ],
    faq: [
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
        a: "Padel runs on the universal profile today — sessions, courts, attendance and payments all work. A dedicated padel card is a candidate for the registry.",
      },
    ],
  },
  {
    slug: "basketball",
    tagline: "Stat lines, rosters & games",
    name: "Basketball",
    pictogram: "sport-basketball",
    status: "registry",
    theme: { heroVariant: "keyArc", motif: "basketballCourt", tint: "team", motion: "bounce" },
    summary: "Rosters, games, a stat line per player and skill ratings.",
    heroTitle: "Own the stat line",
    heroMark: "stat line",
    heroBody:
      "Rosters by age group, games with a box-score stat line, practice plans and skill ratings for shooting, handling, passing, defense and rebounding.",
    bullets: ["Rosters and games", "PTS · REB · AST · FG%", "Skill ratings"],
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
          "Game-day RSVPs before you set the rotation",
          "Enter the stat line after the game in a minute",
        ],
      },
      parent: {
        headline: "Game day without the group chat",
        points: [
          "Tip-off time and court, with changes pushed",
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
    cardPoints: [
      "Overall from the five rated skills",
      "Per-game averages from entered stat lines",
      "Position from the registry: PG, SG, SF, PF or C",
    ],
    example: "Friday's Game on Court 1 — the Roster warms up at 18:15, MVP voted after.",
    howAssessed: [
      "Coaches rate skills 1–99 after practice",
      "Stat lines are entered per game and averaged over the season",
      "Position is recorded on the player's profile",
    ],
    faq: [
      {
        q: "Can we record stats for every game?",
        a: "Yes. Coaches enter points, rebounds, assists and shots per player after each game; averages update automatically.",
      },
      {
        q: "Can one player be on two rosters?",
        a: "Yes. A player can play up an age group; each roster keeps its own attendance and stats.",
      },
      {
        q: "Who sees the stats?",
        a: "The player's coaches, the player (age permitting) and their guardians. Families never see other children's details.",
      },
    ],
  },
  {
    slug: "karate",
    tagline: "Belts, stripes & gradings",
    name: "Martial arts",
    pictogram: "sport-martial-arts",
    status: "registry",
    theme: { heroVariant: "matGrid", motif: "mat", tint: "combat", motion: "beltStripe" },
    summary: "Classes, belts and stripes, gradings and technique ratings — karate first.",
    heroTitle: "Earn every stripe",
    heroMark: "stripe",
    heroBody:
      "Classes in the dojo, belt and stripe progression, grading days with results on the record, and kihon, kata and kumite rated along the way. Karate is coded today; other martial arts share the same belt model.",
    bullets: ["Belts and stripes", "Grading days", "Kihon · Kata · Kumite"],
    roles: {
      owner: {
        headline: "Gradings that run themselves",
        points: [
          "Grading days with eligible students listed automatically",
          "Grading fees invoiced to families",
          "Class capacity per dojo and time slot",
        ],
      },
      coach: {
        headline: "Know who's ready for their next belt",
        points: [
          "Techniques passed per student, towards the next grade",
          "Stripes awarded in class, recorded in a tap",
          "Rate kihon, kata and kumite",
        ],
      },
      parent: {
        headline: "See the next belt coming",
        points: [
          "Current belt, stripes and techniques still to pass",
          "Grading dates and fees ahead of time",
          "Class reminders for every child",
        ],
      },
      athlete: {
        headline: "Your belt, your techniques, your grading",
        points: [
          "Your belt and stripes as they're earned",
          "Techniques passed and still to learn",
          "Student of the month on your record",
        ],
      },
    },
    cardPoints: [
      "Belt from the registry's grade attribute, White to Black",
      "Stripes and techniques passed towards the next grading",
      "Technique ratings for kihon, kata and kumite",
    ],
    example:
      "Saturday's Grading in the Dojo — each Class grades in turn, Student of the month announced after.",
    howAssessed: [
      "Instructors mark techniques as passed during class",
      "Stripes and belts are awarded on the record, with the date and grader",
      "Kihon, kata and kumite are rated 1–99",
    ],
    faq: [
      {
        q: "Do you support taekwondo, judo or jiu-jitsu?",
        a: "Karate is coded in the sport registry today. Other martial arts can run on the universal profile now — classes, attendance and payments — and share the same belt model as they're added.",
      },
      {
        q: "Can we use our own belt order?",
        a: "The belt order comes from the sport registry so progress stays comparable. You can relabel terms like Class and Grading for your dojo.",
      },
      {
        q: "Is grading history kept?",
        a: "Yes. Every belt and stripe is recorded with its date, and history never changes when the schedule does.",
      },
    ],
  },
  {
    slug: "gymnastics",
    tagline: "Levels & apparatus · planned",
    name: "Gymnastics",
    pictogram: "sport-gymnastics",
    status: "roadmap",
    theme: { heroVariant: "apparatus", motif: "floor", tint: "youth", motion: "levelFill" },
    summary: "Levels and apparatus skills — runs on the universal profile today.",
    heroTitle: "Level up, skill by skill",
    heroMark: "Level",
    heroBody:
      "Gymnastics runs on Academorix today with the universal profile — classes, attendance, progress notes and payments. A dedicated level card with apparatus skills is on the roadmap.",
    bullets: ["Classes and capacity", "Levels and apparatus (planned)", "Universal profile today"],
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
          "Progress notes per gymnast today; apparatus skills when the card lands",
          "Ratio checks per class and age group",
        ],
      },
      parent: {
        headline: "See the level, not just the class",
        points: [
          "Class times and changes pushed to you",
          "Progress notes from the coach",
          "Level badges when the dedicated card arrives",
        ],
      },
      athlete: {
        headline: "Your next skill, your next level",
        points: [
          "Skills you've landed and what's next",
          "Your level on every apparatus (planned)",
          "Attendance streaks this term",
        ],
      },
    },
    cardPoints: [
      "Preview of the planned level card: level and skills per apparatus",
      "Until it ships, gymnasts use the universal card: skill, effort and teamwork",
      "Floor, vault, bars and beam shown as skills passed of total",
    ],
    example: "Monday's Session in the Venue — each Group rotates floor, vault, bars and beam.",
    howAssessed: [
      "Today: coaches rate skill, effort and teamwork on the universal profile",
      "Planned: skills signed off per apparatus towards the next level",
      "Levels will be versioned like every attribute set",
    ],
    faq: [
      {
        q: "Can we start before the gymnastics card ships?",
        a: "Yes. Classes, attendance, progress notes, safeguarding and payments all work on the universal profile today.",
      },
      {
        q: "When will the level card arrive?",
        a: "It's on the roadmap. Tell us about your levels and apparatus in a demo and we'll share timing.",
      },
    ],
  },
  {
    slug: "athletics",
    tagline: "PB boards & events · planned",
    name: "Athletics",
    pictogram: "sport-athletics",
    status: "roadmap",
    theme: { heroVariant: "trackCurve", motif: "track", tint: "individual", motion: "sprint" },
    summary: "Events, PBs and season bests — runs on the universal profile today.",
    heroTitle: "Chase the PB board",
    heroMark: "PB",
    heroBody:
      "Athletics runs on Academorix today with the universal profile — sessions, attendance, progress notes and payments. A PB board per event is on the roadmap, built on the same time-trial model swimming uses.",
    bullets: ["Sessions and groups", "PB board per event (planned)", "Universal profile today"],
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
          "Times and distances per event when the PB board lands",
        ],
      },
      parent: {
        headline: "Every race, every PB",
        points: [
          "Session and competition reminders",
          "Progress notes from the coach",
          "Personal and season bests (planned)",
        ],
      },
      athlete: {
        headline: "Your events, your bests",
        points: [
          "Your personal bests by event (planned)",
          "Season bests alongside all-time PBs",
          "Attendance streaks this term",
        ],
      },
    },
    cardPoints: [
      "Preview of the planned PB board: personal and season bests per event",
      "Built on the time-trial model the registry already uses for swimming",
      "Until it ships, athletes use the universal card",
    ],
    example: "Wednesday's Session at the Venue — the Group runs 3 × 150m before long jump.",
    howAssessed: [
      "Today: coaches rate skill, effort and teamwork on the universal profile",
      "Planned: times and distances per event, lower-is-better for track",
      "PBs and season bests calculated automatically",
    ],
    faq: [
      {
        q: "Can we start before the athletics PB board ships?",
        a: "Yes. Sessions, attendance, progress notes and payments all work on the universal profile today.",
      },
      {
        q: "Will field events be included?",
        a: "The planned board covers track times and field distances. Share your event list in a demo.",
      },
    ],
  },
];

function toDoc(c: SportCopy): SportDoc {
  const registry = c.status === "registry";
  const words = sport(registry ? c.slug : null).terminology;
  return {
    _type: "sport",
    _id: `sport-${c.slug}`,
    slug: c.slug,
    title: c.name,
    sport: c.slug,
    status: c.status,
    summary: c.summary,
    tagline: c.tagline,
    pictogram: c.pictogram,
    theme: c.theme,
    seo: {
      title: `${c.name} academy software`,
      description: `${c.summary} ${
        registry
          ? `Academorix speaks ${c.name.toLowerCase()}: ${words.events.toLowerCase()}, ${words.venue.toLowerCase()} and ${words.squad.toLowerCase()}.`
          : "Start today on the universal profile."
      }`,
    },
    sections: [
      {
        _type: "sportHero",
        _key: "hero",
        sport: c.slug,
        eyebrow: registry ? `${c.name} · in the sport registry` : `${c.name} · on the roadmap`,
        title: c.heroTitle,
        titleMark: c.heroMark,
        body: c.heroBody,
        bullets: c.bullets,
        ctas: [
          { label: "Book a demo", href: DEMO_HREF, variant: "primary" },
          { label: "See the card", href: "#card", variant: "tertiary" },
        ],
      },
      {
        _type: "sportRoles",
        _key: "roles",
        sport: c.slug,
        eyebrow: "Four views of one academy",
        title: `How Academorix runs ${c.name.toLowerCase()}`,
        lede: `The same ${c.name.toLowerCase()} programme, seen by the owner, the coach, the family and the athlete — each with only what they're allowed to see.`,
        items: (Object.keys(c.roles) as PersonaKey[]).map((role) => ({ role, ...c.roles[role] })),
      },
      {
        _type: "playerCard",
        _key: "card",
        anchor: "card",
        sport: c.slug,
        tone: "night",
        eyebrow: registry ? "Live card" : "Card preview · planned",
        title: registry
          ? `The ${c.name.toLowerCase()} card`
          : `The planned ${c.name.toLowerCase()} card`,
        lede: registry
          ? "Built from the sport's own attributes in the registry. Illustrative athlete, first name only."
          : "A preview of the dedicated card on the roadmap. Illustrative athlete, first name only.",
        points: c.cardPoints,
      },
      {
        _type: "sportTerminology",
        _key: "words",
        sport: c.slug,
        eyebrow: "Speaks your sport",
        title: registry ? `${c.name} words, everywhere` : "The universal words, today",
        lede: registry
          ? "Every screen — coach, family, athlete and console — uses the sport's own terms from the registry. Academies can relabel a term; behaviour never changes."
          : `Until ${c.name.toLowerCase()} is coded, it uses the universal profile's words. Your academy can relabel any of them.`,
        example: c.example,
      },
      {
        _type: "sportAttributes",
        _key: "attributes",
        sport: c.slug,
        tone: "muted",
        eyebrow: "Assessment",
        title: registry ? "What coaches assess" : "What coaches assess today",
        lede: "Typed attributes, defined in code and versioned — so this term's record stays this term's.",
        howAssessed: c.howAssessed,
      },
      {
        _type: "faq",
        _key: "faq",
        eyebrow: "Questions",
        title: `${c.name} questions`,
        items: c.faq,
        structuredData: true,
      },
      {
        _type: "cta",
        _key: "cta",
        title: `Bring your ${c.name.toLowerCase()} programme`,
        body: `See Academorix with your own ${registry ? `${words.squad.toLowerCase()}s` : "groups"}, venues and timetable in a 30-minute demo.`,
        primary: { label: "Book a demo", href: DEMO_HREF },
        secondary: { label: "All sports", href: "/sports" },
      },
    ],
  };
}

/** Registry sports first (registry order), then roadmap sports. */
export const SPORT_DOCS: SportDoc[] = [
  ...REGISTRY_SPORTS.map((k) => COPY.find((c) => c.slug === k)).filter((c): c is SportCopy =>
    Boolean(c),
  ),
  // A sport can be in the registry while its copy still says "planned" (gymnastics, athletics).
  ...COPY.filter(
    (c) => c.status === "roadmap" && !(REGISTRY_SPORTS as readonly string[]).includes(c.slug),
  ),
].map(toDoc);
