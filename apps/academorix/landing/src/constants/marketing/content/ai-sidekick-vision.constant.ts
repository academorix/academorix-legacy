/**
 * English copy of the Vision demo in the Academorix AI sidekick section on the home page
 * (ACA-2386; the Arabic is `./ar/ai-sidekick-vision.constant.ts`). `{name}` slots are filled by the demo
 * with numbers in the page's number format; shirt numbers stay as written (`#9`).
 */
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
    moments: { t: string; r: string };
    measure: { t: string; r: string };
  };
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
    /** The away side's prefix before a shirt number (B#4). */
    away: string;
    speedUnit: string;
  };
  clips: {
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
    read: { t: "Reading match video", r: "{length}, {halves} halves" },
    track: { t: "Tracking {players} players", r: "{focus} in focus" },
    moments: { t: "Finding key moments", r: "{clips} clips" },
    measure: { t: "Measuring #9", r: "{km} km, {sprints} sprints" },
  },
  answer:
    "#9 covered {km} km with {sprints} sprints and a top speed of {top} km/h. I cut {clips} clips: the goal at {goal}, the longest sprint and a save #9 forced.",
  action: {
    yesChip: "Needs your yes",
    title: "Send {clips} clips to Coach Amira",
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
    tracking: "Tracking {players} players",
    heat: "Sprint heatmap · #9",
    play: "Play video",
    pause: "Pause video",
    away: "B",
    speedUnit: "km/h",
  },
  clips: {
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

/**
 * The Arabic twin, re-exported here so the demo reads both languages from this module: the
 * `ar/` parts of the content folder are the snapshot, which only this folder may import.
 */
export { AI_SIDEKICK_VISION_AR } from "./ar/ai-sidekick-vision.constant";
