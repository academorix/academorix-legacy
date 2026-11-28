/**
 * The Academorix AI sidekick on the home page, coach demo (ACA-2386): the words of the U12 brief.
 *
 * Every string is an English key of the website dictionaries, read on the server in the page's
 * language (`components/land/sections/home/ai-sidekick/copy.ts`; ui.md 5e Frames, "Product pictures
 * speak the visitor's language"). The figures, names and times are the demo's fixtures
 * (`components/land/sections/home/ai-sidekick/fixtures-coach.ts`); the sport words (pitch, match)
 * come from `siteTerminology` (`terms`, filled by `copy.ts`). `{tokens}` are filled by the demo; a
 * count takes a `Plural` (`counts`), whose extra forms a language gives in its dictionary.
 */
import type { Plural } from "./ai-sidekick-owner";

export interface AiSidekickCoachCopy {
  /** The whole demo frame, for assistive tech. */
  frameLabel: string;
  /** The console's words read in its sense first ("Today (console)"), see `translate.ts` `context`. */
  console: {
    context: string;
    /** "Mirdif branch" ({branch} is the fixture's branch name). */
    scope: string;
    search: string;
    searchKey: string;
    signedIn: string;
    navLabel: string;
    nav: { today: string; squads: string; sessions: string; players: string; messages: string };
    title: string;
    /** "Wed 25 Nov · 3 sessions" ({sessions} is a count). */
    meta: string;
    /** An age group: "U12". */
    squad: string;
    /** A session's name: "U12 Pressing" ({squad}, {focus}). */
    sessionName: string;
    /** Session names by focus; {event} is the sport's word for a match. */
    focus: { technical: string; pressing: string; matchPrep: string };
    /** "Pitch 2": the sport's venue word and its number. */
    venue: string;
    /** "Pitch 2 · 18 athletes" ({athletes} is a count). */
    sessionMeta: string;
    /** A session's status, in a session's sense ("Next (session)"). */
    status: { context: string; done: string; next: string; later: string };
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
  /** Counted phrases ({n} is the number). */
  counts: {
    sessions: Plural;
    athletes: Plural;
    weeks: Plural;
    points: Plural;
    others: Plural;
    notCleared: Plural;
  };
  /** The streamed answer. */
  say: string;
  attendance: {
    title: string;
    chartLabel: string;
    whoCanPlay: string;
    injured: string;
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
  /** What it found; without it the demo shows a count ("18 athletes", "2 not cleared"). */
  r?: string;
}

export const AI_SIDEKICK_COACH: AiSidekickCoachCopy = {
  frameLabel: "The coach's console with the sidekick: a brief for today's U12 session",
  console: {
    context: "console",
    scope: "{branch} branch",
    search: "Search",
    searchKey: "⌘K",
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
    meta: "{date} · {sessions}",
    squad: "U{age}",
    sessionName: "{squad} {focus}",
    focus: { technical: "Technical", pressing: "Pressing", matchPrep: "{event} prep" },
    venue: "{venue} {n}",
    sessionMeta: "{venue} · {athletes}",
    status: { context: "session", done: "Done", next: "Next", later: "Later" },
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
    roster: { t: "Reading the {squad} roster" },
    attendance: { t: "Checking attendance, {weeks}", r: "{from} → {to}" },
    fitness: { t: "Checking who can play" },
    focus: { t: "Matching this week’s focus", r: "Pressing triggers" },
  },
  counts: {
    sessions: { one: "{n} session", other: "{n} sessions" },
    athletes: { one: "{n} athlete", other: "{n} athletes" },
    weeks: { one: "{n} week", other: "{n} weeks" },
    points: { one: "Up {n} point", other: "Up {n} points" },
    others: { one: "{n} other", other: "{n} others" },
    notCleared: { one: "{n} not cleared", other: "{n} not cleared" },
  },
  say: "{squad} trains at {time} on {venue}. Attendance is up to {to} from {from} {weeks} ago. {injured} can’t play today; the other {cleared} are cleared.",
  attendance: {
    title: "Attendance · last {weeks}",
    chartLabel: "Attendance over the last {weeks}, from {from} to {to}",
    whoCanPlay: "Who can play today",
    injured: "Injured",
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
