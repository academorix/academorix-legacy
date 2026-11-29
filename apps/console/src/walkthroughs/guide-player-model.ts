/*
 * The guide player's rules (plan ai-full-scope §15), pure so `scripts/__tests__/guide-player.test.mjs` runs
 * them. One player for the welcome tour, the section stories, coach marks and AI guides:
 *
 * - steps move with Back / Next / Later; arrow keys follow reading order (mirrored in RTL);
 * - a step on another route asks the host to go there first, then waits for its anchor;
 * - a step whose anchor never shows (a narrow screen, a permission the page hides it for) is
 *   shown as a centred bubble after a short wait, never skipped silently;
 * - a `wait_for_action` step goes on only after the person presses the anchor themself;
 * - motion: scrolling and the spotlight's movement are instant under reduced motion;
 * - every step change is announced to screen readers (the bubble's title and position).
 */

export type GuideStepKind = "navigate" | "spotlight" | "wait_for_action";

/** One step the player shows (AI guides, the welcome tour, stories and coach marks map to it). */
export interface PlayerStep {
  kind: GuideStepKind;
  /** The console path the step lives on (null: anywhere, e.g. the header). */
  path: string | null;
  /** The guide anchor to spotlight (`data-guide-id`), if any. */
  anchor?: string | null;
  title: string;
  body?: string;
}

export interface PlayerState {
  index: number;
  /** What the current step is waiting for before it shows. */
  phase: "route" | "anchor" | "shown";
  /** The anchor never showed: the bubble is centred and Next works even on a press step. */
  missing?: boolean;
  ended: null | "done" | "later";
}

export type PlayerEvent =
  | { type: "next" }
  | { type: "back" }
  | { type: "later" }
  | { type: "routeReady" }
  | { type: "anchorFound" }
  | { type: "anchorMissing" }
  | { type: "anchorPressed" };

/** How long the player waits for an anchor before showing the bubble without a spotlight. */
export const ANCHOR_WAIT_MS = 2500;

/** The phase a step starts in on `pathname`. */
export function entryPhase(step: PlayerStep | undefined, pathname: string): PlayerState["phase"] {
  if (!step) return "shown";
  if (step.path && !samePath(step.path, pathname)) return "route";
  if (step.kind === "navigate") return "shown";
  return step.anchor ? "anchor" : "shown";
}

const bare = (p: string) => (p.split(/[?#]/)[0] ?? p).replace(/\/+$/, "") || "/";
export const samePath = (a: string, b: string) => bare(a) === bare(b);

export function startPlayer(steps: readonly PlayerStep[], pathname: string, at = 0): PlayerState {
  const index = Math.min(Math.max(0, at), Math.max(0, steps.length - 1));
  return { index, phase: entryPhase(steps[index], pathname), ended: steps.length ? null : "done" };
}

/** The next state. `pathname` is where the person is now (a step may need to move them). */
export function playerReducer(
  steps: readonly PlayerStep[],
  s: PlayerState,
  e: PlayerEvent,
  pathname: string,
): PlayerState {
  if (s.ended) return s;
  const step = steps[s.index];
  const go = (index: number): PlayerState =>
    index >= steps.length
      ? { ...s, ended: "done" }
      : { index, phase: entryPhase(steps[index], pathname), ended: null };
  switch (e.type) {
    case "later":
      return { ...s, ended: "later" };
    case "back":
      return s.index > 0 ? go(s.index - 1) : s;
    case "next":
      // A step that waits for the person's press can't be skipped past with Next.
      if (step?.kind === "wait_for_action" && !s.missing) return s;
      return go(s.index + 1);
    case "routeReady":
      return s.phase === "route"
        ? { ...s, phase: step?.kind !== "navigate" && step?.anchor ? "anchor" : "shown" }
        : s;
    case "anchorFound":
      return s.phase === "anchor" ? { ...s, phase: "shown", missing: false } : s;
    case "anchorMissing":
      return s.phase === "anchor" ? { ...s, phase: "shown", missing: true } : s;
    case "anchorPressed":
      // The person pressed the control themself: the guide goes on.
      return step?.kind === "wait_for_action" && s.phase === "shown" ? go(s.index + 1) : s;
  }
}

/** Arrow keys follow reading order: in RTL, Left is "next". 0 = not a step key. */
export function arrowStep(key: string, dir: "ltr" | "rtl"): -1 | 0 | 1 {
  const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  return (dir === "rtl" ? -step : step) as -1 | 0 | 1;
}

export interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Where the bubble goes beside a spotlighted control: below it when there is room, else above;
 * aligned to the control's start edge (left in LTR, right in RTL) and kept inside the viewport
 * with a 16px gutter. Without a rect (no anchor) it is centred.
 */
export function bubblePlacement(
  rect: Rect | null,
  viewport: { width: number; height: number },
  bubble: { width: number; height: number },
  dir: "ltr" | "rtl",
): { top: number; left: number; side: "below" | "above" | "centre" } {
  const gutter = 16;
  if (!rect)
    return {
      top: Math.max(gutter, (viewport.height - bubble.height) / 2),
      left: Math.max(gutter, (viewport.width - bubble.width) / 2),
      side: "centre",
    };
  const below = rect.top + rect.height + 12;
  const side = below + bubble.height <= viewport.height - gutter ? "below" : "above";
  const top = side === "below" ? below : Math.max(gutter, rect.top - 12 - bubble.height);
  const start = dir === "rtl" ? rect.left + rect.width - bubble.width : rect.left;
  const left = Math.min(Math.max(gutter, start), viewport.width - bubble.width - gutter);
  return { top, left, side };
}

/** Scroll behaviour for bringing a control into view (instant under reduced motion). */
export const scrollBehaviour = (reducedMotion: boolean): ScrollBehavior =>
  reducedMotion ? "auto" : "smooth";

/** What a screen reader hears when a step shows: its title and where it is in the guide. */
export function stepAnnouncement(
  step: PlayerStep,
  index: number,
  total: number,
  progress: (n: number, total: number) => string,
): string {
  return [step.title, progress(index + 1, total), step.body ?? ""].filter(Boolean).join(". ");
}
