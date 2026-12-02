/**
 * The Academorix AI sidekick on the home page, coach demo (ACA-2386): the words of the U12 brief.
 * English here, Arabic in `./ar/ai-sidekick-coach.constant.ts` (same shape). The figures, names and times
 * are the demo's fixtures (`src/components/land/sections/home/ai-sidekick/fixtures-coach.ts`); the
 * sport words (pitch, match) come from `siteTerminology`. `{tokens}` are filled by the demo.
 */
export interface AiSidekickCoachCopy {
  /** The whole demo frame, for assistive tech. */
  frameLabel: string;
  console: {
    /** "Mirdif branch" ({branch} is the fixture's branch name). */
    scope: string;
    search: string;
    signedIn: string;
    navLabel: string;
    nav: { today: string; squads: string; sessions: string; players: string; messages: string };
    title: string;
    /** "Wed 25 Nov · 3 sessions" */
    meta: string;
    /** An age group: "U12". */
    squad: string;
    /** A session's name: "U12 Pressing" ({squad}, {focus}). */
    sessionName: string;
    /** Session names by focus; {event} is the sport's word for a match. */
    focus: { technical: string; pressing: string; matchPrep: string };
    /** "Pitch 2 · 18 athletes" */
    sessionMeta: string;
    status: { done: string; next: string; later: string };
    /** "Plan · U12 at 17:00" */
    planTitle: string;
    planLength: string;
    planItems: { warmup: string; rondo: string; game: string };
    addDrill: string;
    /** A plan item's length: "10′". */
    minutes: string;
  };
  panel: {
    label: string;
    name: string;
    /** "Coach view · U10, U12, U14" */
    sub: string;
    /** Between the age groups in `sub`: ", ". */
    listJoin: string;
    greet: string;
    logLabel: string;
    chipsLabel: string;
    /** The chip and the question typed: "Brief me for U12 at 17:00". */
    chip: string;
    placeholder: string;
    stepsLabel: string;
  };
  steps: { roster: Step; attendance: Step; fitness: Step; focus: Step };
  /** The streamed answer. */
  say: string;
  attendance: {
    title: string;
    chartLabel: string;
    delta: string;
    whoCanPlay: string;
    athletes: string;
    injured: string;
    others: string;
    cleared: string;
    medicalNote: string;
  };
  drill: { kicker: string; name: string; meta: string; pictureLabel: string };
  action: {
    needsYes: string;
    title: string;
    meta: string;
    add: string;
    notNow: string;
    foot: string;
    done: string;
    dismissed: string;
    toast: string;
  };
}

interface Step {
  /** What the sidekick is doing ("Reading the U12 roster"). */
  t: string;
  /** What it found ("18 athletes"). */
  r: string;
}

export const aiSidekickCoach: AiSidekickCoachCopy = {
  frameLabel: "The coach's console with the sidekick: a brief for today's U12 session",
  console: {
    scope: "{branch} branch",
    search: "Search",
    signedIn: "Signed in as coach",
    navLabel: "Console sections",
    nav: {
      today: "Today",
      squads: "Squads",
      sessions: "Sessions",
      players: "Players",
      messages: "Messages",
    },
    title: "Today",
    meta: "{date} · {count} sessions",
    squad: "U{age}",
    sessionName: "{squad} {focus}",
    focus: { technical: "Technical", pressing: "Pressing", matchPrep: "{event} prep" },
    sessionMeta: "{venue} · {count} athletes",
    status: { done: "Done", next: "Next", later: "Later" },
    planTitle: "Plan · {squad} at {time}",
    planLength: "{count} min",
    planItems: {
      warmup: "Warm-up and mobility",
      rondo: "Rondo 5v2",
      game: "Game, 8v8",
    },
    addDrill: "Add a drill",
    minutes: "{count}′",
  },
  panel: {
    label: "Sidekick, coach view",
    name: "Sidekick",
    sub: "Coach view · {squads}",
    listJoin: ", ",
    greet:
      "I can read your squads, attendance and session plans. Medical details stay with medical staff.",
    logLabel: "Conversation",
    chipsLabel: "Suggested questions",
    chip: "Brief me for {squad} at {time}",
    placeholder: "Ask about a session or a player",
    stepsLabel: "What the sidekick did",
  },
  steps: {
    roster: { t: "Reading the {squad} roster", r: "{count} athletes" },
    attendance: { t: "Checking attendance, {weeks} weeks", r: "{from} → {to}" },
    fitness: { t: "Checking who can play", r: "{count} not cleared" },
    focus: { t: "Matching this week’s focus", r: "Pressing triggers" },
  },
  say: "{squad} trains at {time} on {venue}. Attendance is up to {to} from {from} {weeks} weeks ago. {injured} athletes can’t play today; the other {cleared} are cleared.",
  attendance: {
    title: "Attendance · last {weeks} weeks",
    chartLabel: "Attendance over the last {weeks} weeks, from {from} to {to}",
    delta: "Up {points} points",
    whoCanPlay: "Who can play today",
    athletes: "{count} athletes",
    injured: "Injured",
    others: "{count} others",
    cleared: "Cleared",
    medicalNote: "Reasons stay with medical staff.",
  },
  drill: {
    kicker: "Suggested drill",
    name: "4v4 + 2 pressing box",
    meta: "{count} min · pressing triggers",
    pictureLabel: "Drill diagram: two teams of four and two neutral players in a box",
  },
  action: {
    needsYes: "Needs your yes",
    title: "Add to session plan",
    meta: "{drill} · {count} min, after the rondo",
    add: "Add",
    notNow: "Not now",
    foot: "The plan changes only when you add it.",
    done: "Added to {squad} at {time}",
    dismissed: "Kept as a suggestion. The plan is unchanged.",
    toast: "Added to the {squad} plan",
  },
};

/**
 * The Arabic twin, re-exported here so the demo reads both languages from this module: the
 * `ar/` parts of the content folder are the snapshot, which only this folder may import.
 */
export { aiSidekickCoachAr } from "./ar/ai-sidekick-coach.constant";
