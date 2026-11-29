/**
 * Live session tracker — a delivery-style timeline per athlete per session:
 * Arrived → Checked in → Session running → Ended → Picked up. Stages only move
 * forward; a stage may be skipped (a late arrival is checked in directly) but
 * never repeated or undone.
 */
import type { Id, Iso } from "../core/ids";

export type SessionStage = "arrived" | "checked_in" | "running" | "ended" | "picked_up";

export const SESSION_STAGES: readonly SessionStage[] = [
  "arrived",
  "checked_in",
  "running",
  "ended",
  "picked_up",
];

export const SESSION_STAGE_LABELS: Record<SessionStage, string> = {
  arrived: "Arrived",
  checked_in: "Checked in",
  running: "Session running",
  ended: "Session ended",
  picked_up: "Picked up",
};

export interface SessionStageMark {
  stage: SessionStage;
  at: Iso;
  by: Id<"user">;
  /** e.g. "Grandpa (code)" for picked_up. */
  note: string | null;
}

export interface SessionTimeline {
  eventId: Id<"event">;
  athleteId: Id<"athlete">;
  marks: readonly SessionStageMark[];
}

export function currentStage(t: Pick<SessionTimeline, "marks">): SessionStage | null {
  let best = -1;
  for (const m of t.marks) best = Math.max(best, SESSION_STAGES.indexOf(m.stage));
  return best < 0 ? null : SESSION_STAGES[best]!;
}

/** Why `stage` can't be recorded now, or null. */
export function checkStageAdvance(
  t: Pick<SessionTimeline, "marks">,
  stage: SessionStage,
): string | null {
  const cur = currentStage(t);
  const from = cur === null ? -1 : SESSION_STAGES.indexOf(cur);
  const to = SESSION_STAGES.indexOf(stage);
  if (to <= from) return `Already past "${SESSION_STAGE_LABELS[stage]}"`;
  if (stage === "picked_up" && from < SESSION_STAGES.indexOf("arrived"))
    return "The athlete hasn't arrived — nothing to pick up";
  return null;
}

export function advanceTimeline(t: SessionTimeline, mark: SessionStageMark): SessionTimeline {
  const why = checkStageAdvance(t, mark.stage);
  if (why) throw new Error(why);
  return { ...t, marks: [...t.marks, mark] };
}

export interface TimelineStep {
  stage: SessionStage;
  label: string;
  state: "done" | "current" | "upcoming" | "skipped";
  at: Iso | null;
  note: string | null;
}

/** The tracker as a list of steps, in order, for rendering. */
export function timelineSteps(t: Pick<SessionTimeline, "marks">): TimelineStep[] {
  const cur = currentStage(t);
  const curIdx = cur === null ? -1 : SESSION_STAGES.indexOf(cur);
  return SESSION_STAGES.map((stage, i) => {
    const mark = t.marks.find((m) => m.stage === stage) ?? null;
    const state: TimelineStep["state"] =
      i === curIdx ? "current" : mark ? "done" : i < curIdx ? "skipped" : "upcoming";
    return {
      stage,
      label: SESSION_STAGE_LABELS[stage],
      state,
      at: mark?.at ?? null,
      note: mark?.note ?? null,
    };
  });
}
