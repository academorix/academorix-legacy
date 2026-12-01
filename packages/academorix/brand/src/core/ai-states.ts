/**
 * The Academorix AI states (apps/academorix/help/src/internal/standards/ui.md, "Academorix AI", points 6–8): the one list both
 * apps draw their AI status chips, the AI draft label and the thinking bars from, so a state looks
 * and reads the same on the console and on mobile. Pure data: each app maps `icon` to its own icon
 * set and `tone` to its own status chip, and reads its words from the catalog (`ai.status.*`).
 *
 *  1. Every state has words and an icon, so colour is never the only signal.
 *  2. Only "working" moves (the mark's bars sprint), and never under reduced motion.
 *  3. The tones are the status chip tones; their colour pairs are gated by
 *     packages/figentra/theming/__tests__/status-contrast.test.ts (`aiStatusPair`).
 */

export const AI_STATES = ["working", "done", "needsApproval", "paused", "notAllowed"] as const;
export type AiState = (typeof AI_STATES)[number];

/** The status chip tone of a state (the same names as the console's `StatusTone`). */
export type AiStateTone = "default" | "success" | "warning" | "danger";

/** The icon a state shows beside its words: the AI mark while working, else a plain symbol. */
export type AiStateIcon = "mark" | "check" | "approval" | "pause" | "lock";

export interface AiStateSpec {
  tone: AiStateTone;
  icon: AiStateIcon;
  /** The catalog key of the words (`ai.status.<state>`). */
  labelKey: `ai.status.${AiState}`;
  /** Whether the state moves at all (only "working": the mark's bars sprint). */
  moves: boolean;
}

export const AI_STATE_SPEC: Readonly<Record<AiState, AiStateSpec>> = {
  /** "Working · 6s": AI is running a request; the seconds count up. */
  working: { tone: "default", icon: "mark", labelKey: "ai.status.working", moves: true },
  /** "Done": the answer or draft is ready. */
  done: { tone: "success", icon: "check", labelKey: "ai.status.done", moves: false },
  /** "Needs your approval": a write waits for the person's press on the server's preview. */
  needsApproval: {
    tone: "warning",
    icon: "approval",
    labelKey: "ai.status.needsApproval",
    moves: false,
  },
  /** "Paused · 150 credits used" (Amber): the allowance is used up until the reset or a top-up. */
  paused: { tone: "warning", icon: "pause", labelKey: "ai.status.paused", moves: false },
  /** "Not allowed for this child" (muted, a lock): no current guardian "yes" for AI, or the minors rule. */
  notAllowed: { tone: "default", icon: "lock", labelKey: "ai.status.notAllowed", moves: false },
};

export type AiMotion = "sprint" | "still";

/** How a state's mark moves: only "working" sprints, and nothing moves under reduced motion. */
export function aiStateMotion(state: AiState, reducedMotion: boolean): AiMotion {
  return AI_STATE_SPEC[state].moves && !reducedMotion ? "sprint" : "still";
}

/** The thinking bars: they sprint while AI works, and are still under reduced motion. */
export function aiThinkingMotion(reducedMotion: boolean): AiMotion {
  return reducedMotion ? "still" : "sprint";
}

/**
 * The AiAction edge (point 3): one slanted sweep on first appearance and on hover / focus, then
 * still; after the person has used it, still for good (rest after use); still under reduced motion.
 */
export function aiEdgeMotion(o: {
  used: boolean;
  reducedMotion: boolean;
  /** A sweep was asked for (first appearance, hover, focus) and has not ended yet. */
  sweepPending: boolean;
}): "sweep" | "still" {
  return o.sweepPending && !o.used && !o.reducedMotion ? "sweep" : "still";
}

/** Whole seconds since a request started, for "Working · 6s" (never negative). */
export function aiWorkingSeconds(startedAtMs: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
}
