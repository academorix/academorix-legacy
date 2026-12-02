import { specialTerms } from "../../capabilities/functions/checks.function";
import type { HandleRecord } from "../../chat/functions/handles.function";

/*
 * The adult athlete's phase 4 tools (agent/tools/athlete.ts), the pure part: their own goals for
 * the model (kind and progress, never the free-text title), the rules of a check-in and what a
 * check-in confirmation is bound to. No Encore. Athletes under 18 get none of this (minors.ts).
 */

type AddHandle = (r: HandleRecord) => string;

/** The fields of development's goal view read here (GoalViewWire). */
export interface OwnGoalLike {
  id: string;
  type: string;
  status: string;
  dueDate: string;
  targetLabel: string;
  checkIns: number;
  progress: { pct: number; pace: string; daysLeft: number };
}

export function ownGoalFacts(
  goals: { current: OwnGoalLike[]; past: { status: string }[] },
  add: AddHandle,
) {
  const active = goals.current.filter((g) => g.status === "active").slice(0, 10);
  return {
    goals: active.map((g) => ({
      handle: add({ kind: "goal", id: g.id, label: g.type, at: g.dueDate }),
      kind: g.type,
      target: specialTerms(g.targetLabel).length ? null : g.targetLabel,
      dueDate: g.dueDate,
      progressPercent: Math.round(g.progress.pct),
      pace: g.progress.pace,
      daysLeft: g.progress.daysLeft,
      checkIns: g.checkIns,
    })),
    proposed: goals.current.filter((g) => g.status === "proposed").length,
    achieved: goals.past.filter((g) => g.status === "achieved").length,
  };
}

export const CHECKIN_NOTE_MAX = 200;
export const CHECKIN_REFUSED =
  "That check-in note can't be saved: keep it short, plain text, with no health details.";

/** A check-in note, cleaned: one line, at most 200 characters, no special words; "" for none. */
export function cleanCheckInNote(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[\p{Cc}\p{Cf}<>]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if ([...s].length > CHECKIN_NOTE_MAX || specialTerms(s).length) return null;
  return s;
}

/** What a goal check-in confirmation is bound to (the write re-checks exactly this). */
export const checkInSubject = (
  goalId: string,
  date: string,
  value: number | null,
  note: string,
): Record<string, unknown> => ({ goalId, date, value, note });

/** The next session to prepare for: the soonest one that is not cancelled. */
export function nextSession<T extends { event: { startsAt: string; status: string } }>(
  items: readonly T[],
  now: Date,
): T | null {
  return (
    [...items]
      .filter(
        (x) => x.event.status !== "cancelled" && Date.parse(x.event.startsAt) >= now.getTime(),
      )
      .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))[0] ?? null
  );
}
