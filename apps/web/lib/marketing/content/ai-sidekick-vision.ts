/**
 * English copy of the Vision demo in the Academorix AI sidekick section on the home page
 * (ACA-2386). Every string is an English key of the website dictionaries, read on the server in the
 * page's language (`components/land/sections/home/ai-sidekick/copy.ts`; ui.md 5e Frames, "Product
 * pictures speak the visitor's language"). `{name}` slots are filled by the demo with numbers in the
 * page's number format; shirt numbers stay as written (`#9`); a count takes a `Plural` (`counts`).
 */
import type { Plural } from "./ai-sidekick-owner";

export interface AiSidekickVisionCopy {
  /** The volt chip on the video and the panel's subtitle: Vision is by invitation. */
  invite: string;
  panel: {
    /** The sidekick's name in the panel head. */
    name: string;
    /** Accessible name of the panel. */
    label: string;
    greet: string;
    /** Accessible name of the scrolling conversation. */
    log: string;
    /** Accessible name of the suggested questions. */
    chips: string;
    placeholder: string;
  };
  /** The one suggested question; the demo asks it. */
  question: string;
  /** "What the sidekick did": the steps list's accessible name. */
  stepsLabel: string;
  steps: {
    read: { t: string; r: string };
    track: { t: string; r: string };
    /** What it found is the clips' count. */
    moments: { t: string };
    measure: { t: string; r: string };
  };
  /** Counted phrases ({n} is the number). */
  counts: { halves: Plural; players: Plural; clips: Plural; sprints: Plural };
  /** The answer, streamed word by word. */
  answer: string;
  action: {
    yesChip: string;
    title: string;
    meta: string;
    yes: string;
    notNow: string;
    foot: string;
    done: string;
    kept: string;
    toast: string;
  };
  video: {
    /** The canvas's accessible name. */
    label: string;
    /** The text alternative of the drawn match. */
    alt: string;
    tracking: string;
    heat: string;
    play: string;
    pause: string;
    /** An away player's label from the shirt number (B#4); a home player's is the number (#9). */
    away: string;
    speedUnit: string;
  };
  /** The clips' words in a match's sense ("Save (match)"), see `translate.ts` `context`. */
  clips: {
    context: string;
    title: string;
    match: string;
    empty: string;
    label: string;
    goal: string;
    sprint: string;
    save: string;
  };
  stats: {
    title: string;
    span: string;
    distance: string;
    sprints: string;
    topSpeed: string;
    km: string;
    kmh: string;
  };
}

export const AI_SIDEKICK_VISION: AiSidekickVisionCopy = {
  invite: "Vision · by invitation",
  panel: {
    name: "Sidekick",
    label: "Sidekick, Vision view",
    greet:
      "I read the match video your academy uploads: who ran where, and the moments worth keeping.",
    log: "Conversation",
    chips: "Suggested questions",
    placeholder: "Ask about a match",
  },
  question: "Find #9’s best moments",
  stepsLabel: "What the sidekick did",
  steps: {
    read: { t: "Reading match video", r: "{length}, {halves}" },
    track: { t: "Tracking {players}", r: "{focus} in focus" },
    moments: { t: "Finding key moments" },
    measure: { t: "Measuring #9", r: "{km} km, {sprints}" },
  },
  counts: {
    halves: { one: "{n} half", other: "{n} halves" },
    players: { one: "{n} player", other: "{n} players" },
    clips: { one: "{n} clip", other: "{n} clips" },
    sprints: { one: "{n} sprint", other: "{n} sprints" },
  },
  answer:
    "#9 covered {km} km with {sprints} and a top speed of {top} km/h. I cut {clips}: the goal at {goal}, the longest sprint and a save #9 forced.",
  action: {
    yesChip: "Needs your yes",
    title: "Send {clips} to Coach Amira",
    meta: "She reviews them before anyone else sees them",
    yes: "Send for review",
    notNow: "Not now",
    foot: "Nothing is shared until you approve.",
    done: "Sent to Coach Amira",
    kept: "Kept as a draft. Nothing was sent.",
    toast: "Sent to Coach Amira for review",
  },
  video: {
    label: "Match video, tactical camera",
    alt: "A drawn match seen from above: 22 players on a pitch. Boxes follow four players by shirt number only, with their speed; #9 is in focus. Once the match is read, #9’s sprint heatmap covers the pitch, and the timeline marks three clips.",
    tracking: "Tracking {players}",
    heat: "Sprint heatmap · #9",
    play: "Play video",
    pause: "Pause video",
    away: "B#{shirt}",
    speedUnit: "km/h",
  },
  clips: {
    context: "match",
    title: "Auto-cut clips",
    match: "U14 · Sat",
    empty: "Clips appear here once the match is read.",
    label: "Clips",
    goal: "Goal",
    sprint: "Sprint",
    save: "Save",
  },
  stats: {
    title: "#9 · Forward",
    span: "Full match",
    distance: "Distance",
    sprints: "Sprints",
    topSpeed: "Top speed",
    km: "km",
    kmh: "km/h",
  },
};
