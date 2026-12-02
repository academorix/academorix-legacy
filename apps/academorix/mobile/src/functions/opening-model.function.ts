import { openingState, type OpeningSchedule } from "@academorix/ui/opening";

import type { OpeningBeatTable, OpeningHaptic } from "../types/opening-beats.type";

/*
 * Everything the first-open opening decides, as plain functions (ACA-2835; the picture is
 * `components/onboarding/opening.tsx`, the beats are `opening-beats.ts`, the timeline is the
 * desktop's own, `@academorix/ui/opening`). No React and no native module here, so a node test
 * covers it; the per-frame functions carry the `worklet` directive so Reanimated runs the same code
 * on the UI thread.
 *
 * - Whether it plays: once per install, before the welcome slides (spec 057 V.32); never when this
 *   install already has the welcome flag (an update), never on a replay from Settings, and never
 *   when a link opened the app (an invite, a magic link, a branded welcome link).
 * - How: Reduce Motion shows the final frame (the mark, still) for `stillMs` with no haptic; with
 *   haptics off (the member's setting here; the system's on the device) the same motion is silent.
 * - When each impact fires: on the frame that crosses its beat, never late, never after a skip,
 *   backgrounding or the end.
 */

// --- whether it plays --------------------------------------------------------------------------

export type OpeningDecision = "play" | "skip-link" | "none";

export function decideOpening({
  openingSeen,
  welcomeSeen,
  replaying,
  linked,
}: {
  /** This install has shown (or skipped) the opening already. */
  openingSeen: boolean;
  /** This install has left the welcome before: an app updated over an older one never plays it. */
  welcomeSeen: boolean;
  /** The welcome replayed from Settings → Tours (signed in). */
  replaying: boolean;
  /** A link opened the app, or the welcome came with an academy hint from a link. */
  linked: boolean;
}): OpeningDecision {
  if (openingSeen || welcomeSeen || replaying) return "none";
  return linked ? "skip-link" : "play";
}

/*
 * Links that opened the app this run (`app/+native-intent.tsx` hands each incoming path here).
 * Session memory only: the next ordinary launch is not a link open. The dev client's own launcher
 * address and a bare "/" are not links a person followed.
 */
export function isLinkOpenPath(path: string): boolean {
  const p = path.trim();
  if (p === "" || p === "/") return false;
  return !p.includes("expo-development-client");
}

let linkOpened = false;
const linkListeners = new Set<() => void>();

export function noteIncomingLink(path: string): void {
  if (linkOpened || !isLinkOpenPath(path)) return;
  linkOpened = true;
  for (const l of linkListeners) l();
}

export const openedByLink = (): boolean => linkOpened;

export function subscribeLinkOpened(listener: () => void): () => void {
  linkListeners.add(listener);
  return () => {
    linkListeners.delete(listener);
  };
}

// --- the beats -----------------------------------------------------------------------------------

/** The table as the shared timeline (seconds), for `openingState`. */
export const scheduleOf = (table: OpeningBeatTable): OpeningSchedule => ({
  cuts: table.cuts.map((c) => c.at / 1000),
  gather: table.gather.at / 1000,
  landing: table.landing.at / 1000,
  end: table.handoff.at / 1000,
});

export type OpeningImpactKind = Exclude<OpeningHaptic, "none">;
export type OpeningImpact = { at: number; haptic: OpeningImpactKind };

/** Every beat the table gives a haptic, in time order. */
export function impactsOf(table: OpeningBeatTable): OpeningImpact[] {
  const out: OpeningImpact[] = [];
  for (const beat of [...table.cuts, table.gather, table.landing, table.handoff])
    if (beat.haptic !== "none") out.push({ at: beat.at, haptic: beat.haptic });
  return out.sort((a, b) => a.at - b.at);
}

export interface OpeningPlan {
  /** The final frame only (Reduce Motion): no movement, no haptic. */
  still: boolean;
  /** The impacts to fire; empty under Reduce Motion or with haptics off. */
  impacts: OpeningImpact[];
  /** When the opening hands over to welcome page 1, ms after its first frame. */
  endsAt: number;
}

export function openingPlan(
  table: OpeningBeatTable,
  { reducedMotion, haptics }: { reducedMotion: boolean; haptics: boolean },
): OpeningPlan {
  if (reducedMotion) return { still: true, impacts: [], endsAt: table.stillMs };
  return { still: false, impacts: haptics ? impactsOf(table) : [], endsAt: table.handoff.at };
}

/** An impact more than this late (a long frame, a return from the background) is dropped. */
export const BEAT_LATE_MS = 50;

/**
 * The beat a frame fires: the latest of `times` in (`prev`, `now`], unless it is more than
 * `BEAT_LATE_MS` old; -1 for none. At most one per frame, so a stalled frame never fires a burst.
 * The first frame passes `prev` -1, so the beat at 0 fires on it.
 */
export function beatCrossed(times: readonly number[], prev: number, now: number): number {
  "worklet";
  let hit = -1;
  for (let i = 0; i < times.length; i++) {
    const at = times[i];
    if (at !== undefined && at > prev && at <= now) hit = i;
  }
  if (hit < 0) return -1;
  const at = times[hit];
  return at !== undefined && now - at <= BEAT_LATE_MS ? hit : -1;
}

// --- running it (the JS side of the frame clock) -------------------------------------------------

export type OpeningEnd = "end" | "skip" | "link";

export interface OpeningRun {
  /** The frame clock crossed impact `index` of the plan. */
  beat(index: number): void;
  /** The frame clock reached the hand-off. */
  end(): void;
  /** Tap to skip: drops what is left and ends at once. */
  skip(): void;
  /** A link arrived while it played: ends at once, recorded as a link skip. */
  link(): void;
  /** The app went to the background: no impact fires after this; the motion runs on. */
  background(): void;
  /** Unmounted: drops everything, reports nothing. */
  stop(): void;
}

/**
 * The opening's run on the JS thread. `onDone` is called once, with how it ended and how long it
 * was on screen; after it (or a background, or a stop) no impact fires, even one the UI thread had
 * already sent on its way.
 */
export function createOpeningRun({
  plan,
  impact,
  onDone,
  now = () => Date.now(),
}: {
  plan: OpeningPlan;
  impact: (haptic: OpeningImpactKind) => void;
  onDone: (how: OpeningEnd, ms: number) => void;
  now?: () => number;
}): OpeningRun {
  const started = now();
  let over = false;
  let silent = plan.impacts.length === 0;
  const finish = (how: OpeningEnd) => {
    if (over) return;
    over = true;
    silent = true;
    onDone(how, Math.max(0, Math.round(now() - started)));
  };
  return {
    beat: (index) => {
      const i = plan.impacts[index];
      if (!over && !silent && i) impact(i.haptic);
    },
    end: () => finish("end"),
    skip: () => finish("skip"),
    link: () => finish("link"),
    background: () => {
      silent = true;
    },
    stop: () => {
      over = true;
      silent = true;
    },
  };
}

// --- analytics (catalogued, consent-gated by the analytics client) -----------------------------

export const welcomeSeenProps = (reducedMotion: boolean, ms: number) => ({
  surface: "mobile" as const,
  reduced_motion: reducedMotion,
  ms: Math.max(0, Math.round(ms)),
});

export const welcomeSkippedProps = (method: "skip" | "link", ms: number) => ({
  surface: "mobile" as const,
  method,
  ms: Math.max(0, Math.round(ms)),
});

// --- what is on screen (worklets) --------------------------------------------------------------

/**
 * The picture at `t` (ms from the first frame): `cut` is the sport shown (-1 none), `ring` how far
 * the ring has closed (-1 when no ring shows, else 0 → 1), `mark` how far the mark has come in
 * (0 → 1). Before the first frame (`t < 0`) it is the launch screen, the mark alone; under Reduce
 * Motion it stays there, which is also the final frame.
 */
export interface OpeningPicture {
  cut: number;
  ring: number;
  mark: number;
}

export function pictureAt(schedule: OpeningSchedule, t: number, still: boolean): OpeningPicture {
  "worklet";
  if (still || t < 0) return { cut: -1, ring: -1, mark: 1 };
  const s = openingState(schedule, t / 1000);
  if (s.phase === "cut") return { cut: s.index, ring: -1, mark: 0 };
  if (s.phase === "gather") return { cut: -1, ring: s.ring, mark: s.mark };
  return { cut: -1, ring: -1, mark: 1 };
}

/**
 * Where the `index`-th of `count` pictograms stands on the ring at progress `ring` (0 formed,
 * 1 closed): clockwise from the right, drawn the same in both reading directions (the mark and the
 * ring hold no text to mirror). It closes to the centre, shrinking to 0.4 and fading out.
 */
export function ringGlyphAt(
  index: number,
  count: number,
  ring: number,
  radius: number,
): { x: number; y: number; scale: number; opacity: number } {
  "worklet";
  if (ring < 0) return { x: 0, y: 0, scale: 1, opacity: 0 };
  const angle = (index / count) * Math.PI * 2;
  const out = (1 - ring) * radius;
  return {
    x: Math.cos(angle) * out,
    y: Math.sin(angle) * out,
    scale: 1 - 0.6 * ring,
    opacity: 1 - ring,
  };
}

/** The mark's opacity and scale at its progress (0.6 → 1, like the desktop opening). */
export function markStyleAt(mark: number): { opacity: number; scale: number } {
  "worklet";
  return { opacity: mark, scale: 0.6 + 0.4 * mark };
}
