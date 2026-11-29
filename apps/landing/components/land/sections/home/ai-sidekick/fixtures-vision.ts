/**
 * Fake data for the Vision demo of the Academorix AI sidekick section (ACA-2386). A drawn match,
 * not a video: 22 dots on a pitch, four of them tracked by shirt number only (no names, no faces),
 * three auto-cut moments and #9's numbers. Everything here is invented.
 */

/** The match clock, in match seconds: 90 minutes; the demo's playback starts at 11:50. */
export const MATCH_SECONDS = 5400;
export const PLAYBACK_START = 710;

/** Pitch size in metres (the drawing keeps this aspect). */
export const PITCH = { length: 105, width: 68 } as const;

/** A team's shape: shirt number, then x and y as shares of the pitch (home attacks to the end). */
export const FORMATION: readonly (readonly [number, number, number])[] = [
  [1, 0.05, 0.5],
  [2, 0.24, 0.14],
  [5, 0.22, 0.38],
  [4, 0.22, 0.62],
  [3, 0.24, 0.86],
  [6, 0.42, 0.5],
  [8, 0.47, 0.3],
  [10, 0.5, 0.7],
  [7, 0.68, 0.18],
  [9, 0.72, 0.5],
  [11, 0.68, 0.82],
];

export type Team = "home" | "away";

/** The four players the tracking boxes follow; #9 is the one in focus (and the heatmap's). */
export const TRACKED: readonly { team: Team; shirt: number; focus?: boolean }[] = [
  { team: "home", shirt: 9, focus: true },
  { team: "home", shirt: 7 },
  { team: "away", shirt: 4 },
  { team: "away", shirt: 1 },
];

export type ClipKind = "goal" | "sprint" | "save";

/** The three moments the sidekick cuts, at their match second. */
export const CLIPS: readonly { kind: ClipKind; at: number }[] = [
  { kind: "goal", at: 751 },
  { kind: "sprint", at: 1084 },
  { kind: "save", at: 1665 },
];

/** #9 over the full match. */
export const FOCUS_STATS = {
  /** metres */
  distance: 4200,
  sprints: 14,
  /** km/h */
  topSpeed: 27.3,
} as const;

/** What "Reading match video" reports, and how many players the tracker follows on screen. */
export const MATCH_FACTS = { halves: 2, players: 22, inFocus: TRACKED.length } as const;
