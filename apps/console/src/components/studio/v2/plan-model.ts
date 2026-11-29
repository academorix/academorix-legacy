/**
 * The session plan on the approved canvas (StudioSessionPlan) as plain data: the proportional
 * timeline bar, whether the plan fits its session, the "Now / After fit" rows, clock times for
 * each block, and the plan's own undo history. Type-only imports from the domain plus
 * `fitToSession` passed in, so `scripts/__tests__/studio-hub.test.mjs` runs it directly.
 */
import type { PlanBlock, PlanPhase } from "@academorix/domain";

export interface TimelineSegment {
  id: string;
  phase: PlanPhase;
  title: string;
  minutes: number;
  /** Minutes from the plan's start. */
  start: number;
  /** Share of the bar (0..1): of the session when the plan fits in it, else of the plan. */
  share: number;
}

export type PlanFit =
  | { kind: "noSession"; total: number }
  | { kind: "fits"; total: number; session: number }
  | { kind: "over"; total: number; session: number; by: number }
  | { kind: "short"; total: number; session: number; by: number };

/** The timeline bar: one segment per block with minutes, scaled to the longer of plan or session. */
export function planTimeline(
  blocks: readonly Pick<PlanBlock, "id" | "phase" | "title" | "durationMin">[],
  sessionMinutes: number | null,
): { segments: TimelineSegment[]; fit: PlanFit } {
  const total = blocks.reduce((n, b) => n + Math.max(0, b.durationMin), 0);
  const scale = Math.max(1, total, sessionMinutes ?? 0);
  let at = 0;
  const segments = blocks
    .filter((b) => b.durationMin > 0)
    .map((b) => {
      const s: TimelineSegment = {
        id: b.id,
        phase: b.phase,
        title: b.title,
        minutes: b.durationMin,
        start: at,
        share: b.durationMin / scale,
      };
      at += b.durationMin;
      return s;
    });
  const fit: PlanFit =
    sessionMinutes === null
      ? { kind: "noSession", total }
      : total === sessionMinutes
        ? { kind: "fits", total, session: sessionMinutes }
        : total > sessionMinutes
          ? { kind: "over", total, session: sessionMinutes, by: total - sessionMinutes }
          : { kind: "short", total, session: sessionMinutes, by: sessionMinutes - total };
  return { segments, fit };
}

/** Each block's minutes now and after "Fit to N min" (the over-time table). */
export function fitRows<T extends Pick<PlanBlock, "id" | "durationMin">>(
  blocks: readonly T[],
  fitted: readonly T[],
): { id: string; now: number; after: number }[] {
  const after = new Map(fitted.map((b) => [b.id, b.durationMin]));
  return blocks.map((b) => ({
    id: b.id,
    now: b.durationMin,
    after: after.get(b.id) ?? b.durationMin,
  }));
}

/** "16:30" for a minute offset from the session's start (UTC-safe: the caller formats the zone). */
export function clockAt(startsAt: string, minutesFromStart: number): string {
  return new Date(new Date(startsAt).getTime() + minutesFromStart * 60_000).toISOString();
}

/** The plan's own undo history: snapshots, newest last; `index` is the one shown. */
export interface History<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
}

const HISTORY_CAP = 50;

export const historyOf = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** Records a change; an identical snapshot is not a step. */
export function pushHistory<T>(h: History<T>, next: T, same: (a: T, b: T) => boolean): History<T> {
  if (same(h.present, next)) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_CAP), present: next, future: [] };
}

/**
 * Changes the snapshot shown without a new step: typing on in the same field after a step was
 * recorded for it (one word or one title is one Undo, never one per key).
 */
export function amendHistory<T>(h: History<T>, next: T, same: (a: T, b: T) => boolean): History<T> {
  if (same(h.present, next)) return h;
  if (!h.past.length) return pushHistory(h, next, same);
  return { ...h, present: next, future: [] };
}

/** Whether a change to `field` at `at` (ms) continues the typing run that `last` started. */
export function continuesTyping(
  last: { field: string; at: number } | null,
  field: string,
  at: number,
  pauseMs = 1000,
): boolean {
  return !!last && last.field === field && at - last.at < pauseMs;
}

export function undoHistory<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return {
    past: h.past.slice(0, -1),
    present: h.past[h.past.length - 1]!,
    future: [h.present, ...h.future],
  };
}

export function redoHistory<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) };
}
