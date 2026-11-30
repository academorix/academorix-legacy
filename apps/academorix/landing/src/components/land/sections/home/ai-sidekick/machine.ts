/**
 * The play order of the Academorix AI sidekick section (ACA-2386), as a pure reducer: no timers, no
 * DOM. The shell (`./sidekick-client.tsx`) feeds it events and runs the one timer `timerFor` names
 * (or the tab's progress line for the hold after an answer). Unit tests:
 * `scripts/__tests__/ai-sidekick-machine.test.mjs`.
 *
 * - **Order:** the intro (the AI mark wakes, then "Pick who you are" holds), then Owner, Coach,
 *   Family, Vision, and back to Owner. Each role plays its demo; when the demo says it is done, the
 *   tab's progress line fills (`hold`) and the next role starts.
 * - **Enter:** nothing happens before the section first comes into view (`idle`). Each time it comes
 *   back, the view it shows starts again from the top (a new round).
 * - **Pick / Replay / Skip:** a role card or a tab starts that role (the person chose it, so it plays
 *   even while the pointer or focus is on the section); Replay starts the current role again; Skip
 *   tells the demo to jump to its finished answer.
 * - **Reduced motion:** the intro shows the tip at once and nothing advances on its own; picks,
 *   tabs and Replay still work (`timerFor` gives no timer, so no hold ever ends by itself).
 */
import { SIDEKICK_ROLES, type SidekickRole } from "./types";

/** What the stage shows: the intro, or one role's demo. */
export type SidekickView = "intro" | SidekickRole;

/**
 * - `idle`: before the first entry (the mark is armed, not awake yet).
 * - `wake`: the intro's mark wakes (a play-clock wait).
 * - `tip`: the intro's tip and role cards hold before Owner starts (an advance-clock wait).
 * - `play`: a role's demo plays its script.
 * - `hold`: the demo is done; the tab's progress line fills before the next role.
 */
export type SidekickPhase = "idle" | "wake" | "tip" | "play" | "hold";

export interface SidekickState {
  view: SidekickView;
  phase: SidekickPhase;
  /** Each role's round: it goes up every time that role (re)starts, and is the demo's `round`. */
  rounds: Readonly<Record<SidekickRole, number>>;
  /** Goes up every time the intro (re)starts: the wake animation restarts with it. */
  introRound: number;
  /** "Skip to the answer" was pressed in this round. */
  skip: boolean;
  /** The person chose this role (card, tab, Replay): it plays even while the section is held. */
  chosen: boolean;
  /** The section has come into view at least once. */
  started: boolean;
}

export type SidekickEvent =
  /** The section came into view (every entry). */
  | { type: "enter"; reduced: boolean }
  /** The mark finished waking. */
  | { type: "woke" }
  /** The intro's hold ended. */
  | { type: "introDone" }
  /** A role card or a tab was chosen. */
  | { type: "pick"; role: SidekickRole }
  /** A demo reported its script finished (`round` guards a late report from an earlier round). */
  | { type: "done"; role: SidekickRole; round: number }
  /** The hold after an answer ended (the tab's progress line is full). */
  | { type: "advance" }
  | { type: "skip" }
  | { type: "replay" };

/** How long the mark takes to wake before the tip shows (ms). */
export const WAKE_MS = 760;
/** How long the intro holds on "Pick who you are" before Owner starts (ms). */
export const INTRO_HOLD_MS = 3400;
/** How long a finished answer holds, with the tab's progress line, before the next role (ms). */
export const ADVANCE_MS = 4000;

/**
 * Which clock a wait runs on. `play`: in view and the tab visible. `advance`: also not held (the
 * pointer or keyboard focus on the section), the in-view kit's `running`.
 */
export type SidekickClock = "play" | "advance";

export interface SidekickTimer {
  event: "woke" | "introDone" | "advance";
  ms: number;
  clock: SidekickClock;
}

const ZERO_ROUNDS: Record<SidekickRole, number> = { owner: 0, coach: 0, family: 0, vision: 0 };

export const INITIAL_SIDEKICK: SidekickState = {
  view: "intro",
  phase: "idle",
  rounds: ZERO_ROUNDS,
  introRound: 0,
  skip: false,
  chosen: false,
  started: false,
};

/** The role after `role` in play order; after Vision it is Owner again. */
export function nextRole(role: SidekickRole): SidekickRole {
  const i = SIDEKICK_ROLES.indexOf(role);
  return SIDEKICK_ROLES[(i + 1) % SIDEKICK_ROLES.length];
}

/** Start `role` from the top: a new round, no skip. */
function start(s: SidekickState, role: SidekickRole, chosen: boolean): SidekickState {
  return {
    ...s,
    view: role,
    phase: "play",
    rounds: { ...s.rounds, [role]: s.rounds[role] + 1 },
    skip: false,
    chosen,
  };
}

export function sidekickReducer(s: SidekickState, e: SidekickEvent): SidekickState {
  switch (e.type) {
    case "enter": {
      if (s.view === "intro") {
        return {
          ...s,
          started: true,
          phase: e.reduced ? "tip" : "wake",
          introRound: s.introRound + 1,
          skip: false,
          chosen: false,
        };
      }
      // back in view on a role: under reduced motion it keeps its finished answer as it is
      if (e.reduced) return s.started ? s : { ...s, started: true };
      return { ...start(s, s.view, false), started: true };
    }
    case "woke":
      return s.phase === "wake" ? { ...s, phase: "tip" } : s;
    case "introDone":
      return s.view === "intro" && s.phase === "tip" ? start(s, "owner", false) : s;
    case "pick":
      // the tab already showing does nothing (Replay restarts it)
      if (s.view === e.role) return s;
      return { ...start(s, e.role, true), started: true };
    case "done":
      if (s.view !== e.role || s.rounds[e.role] !== e.round || s.phase !== "play") return s;
      return { ...s, phase: "hold" };
    case "advance":
      if (s.view === "intro" || s.phase !== "hold") return s;
      return start(s, nextRole(s.view), false);
    case "skip":
      return s.view !== "intro" && s.phase === "play" && !s.skip ? { ...s, skip: true } : s;
    case "replay":
      return s.view === "intro" ? s : start(s, s.view, true);
    default:
      return s;
  }
}

/**
 * The wait the state is in, if any: which event ends it, after how long, on which clock. Under
 * reduced motion nothing advances on its own (a wake left half-way ends at once).
 */
export function timerFor(s: SidekickState, reduced: boolean): SidekickTimer | null {
  if (s.phase === "wake") return { event: "woke", ms: reduced ? 0 : WAKE_MS, clock: "play" };
  if (reduced) return null;
  if (s.phase === "tip" && s.view === "intro")
    return { event: "introDone", ms: INTRO_HOLD_MS, clock: "advance" };
  if (s.phase === "hold") return { event: "advance", ms: ADVANCE_MS, clock: "advance" };
  return null;
}

/** "Skip to the answer" can be pressed: a demo is playing its script and motion is allowed. */
export function canSkip(s: SidekickState, reduced: boolean): boolean {
  return !reduced && s.view !== "intro" && s.phase === "play" && !s.skip;
}

/** Replay can be pressed: a role is showing. */
export function canReplay(s: SidekickState): boolean {
  return s.view !== "intro";
}

/** The intro's tip is shown (it waits for the mark to wake; the server and reduced motion show it). */
export function tipShown(s: SidekickState, reduced: boolean): boolean {
  if (reduced) return true;
  return s.phase !== "idle" && s.phase !== "wake";
}

/**
 * Whether a role's demo may move now: it is the one showing, the section is in view with the tab
 * visible and motion allowed, and either nothing holds the section or the person chose the role.
 */
export function demoPlaying(
  s: SidekickState,
  role: SidekickRole,
  env: { inView: boolean; hidden: boolean; held: boolean; reduced: boolean },
): boolean {
  if (s.view !== role || s.phase !== "play") return false;
  if (!env.inView || env.hidden || env.reduced) return false;
  return !env.held || s.chosen;
}
