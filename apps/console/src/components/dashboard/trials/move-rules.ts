import {
  trialStage,
  type TrialBoard,
  type TrialCandidateView,
  type TrialDecision,
  type TrialStage,
} from "@academorix/api";

import type { CachedList } from "@/components/platform/optimistic";

/*
 * What dragging a trialist card to another column means, and whether the viewer may do it.
 * The board only ever calls the two existing writes — `recordTrialAttendance` (Invited or a
 * no-show → Attended) and `decideTrialCandidate` (Attended or an outcome → Offer / Waitlist /
 * Declined) — and mirrors their fixture rules through the candidate's `can` flags, so a move
 * the server would refuse is refused here first with the same reason. Nothing moves a card
 * back to Invited: inviting is a workspace action and attendance is part of the record.
 */

export type TrialMove =
  | { kind: "none" }
  | { kind: "attend" }
  | { kind: "decide"; decision: TrialDecision }
  | { kind: "blocked"; why: string; code: BlockedCode };

/** Stable id of a refusal — the catalog key (`console.enrollment.trials.blocked.<code>`). */
export type BlockedCode =
  | "converted"
  | "invitedFrontDesk"
  | "invitedOnRecord"
  | "outcomeRecorded"
  | "coachOnly"
  | "notStarted"
  | "noShowFirst"
  | "attendFirst"
  | "notHappened"
  | "roleCantDecide";

export function planTrialMove(
  c: TrialCandidateView,
  to: TrialStage,
  ctx: { started: boolean; teamScoped: boolean },
): TrialMove {
  const from = trialStage(c);
  if (from === to) return { kind: "none" };
  if (c.registrationId)
    return {
      kind: "blocked",
      code: "converted",
      why: "Already converted — the registration request is filed.",
    };
  if (to === "invited")
    return {
      kind: "blocked",
      code: ctx.teamScoped ? "invitedFrontDesk" : "invitedOnRecord",
      why: ctx.teamScoped
        ? "Inviting stays with the front desk — a trialist can't go back to Invited."
        : "Attendance is on record — a trialist can't go back to Invited.",
    };
  if (to === "attended") {
    if (c.decision)
      return {
        kind: "blocked",
        code: "outcomeRecorded",
        why: "The outcome is recorded — move the card between Offer, Waitlist and Declined.",
      };
    if (!c.can.attend)
      return {
        kind: "blocked",
        code: ctx.started ? "coachOnly" : "notStarted",
        why: ctx.started
          ? "Only the team's coach or the front desk can record this trial."
          : "Attendance can be recorded once the session starts.",
      };
    return { kind: "attend" };
  }
  // Offer / Waitlist / Declined — an outcome, which follows attendance.
  if (c.status !== "attended")
    return {
      kind: "blocked",
      code: c.status === "no_show" ? "noShowFirst" : ctx.started ? "attendFirst" : "notHappened",
      why:
        c.status === "no_show"
          ? "Recorded as a no-show — move the card to Attended first."
          : ctx.started
            ? "Record attendance first — outcomes follow a trial."
            : "The trial hasn't happened yet — outcomes follow attendance.",
    };
  if (!c.can.decide)
    return { kind: "blocked", code: "roleCantDecide", why: "Your role can't decide this trial." };
  return { kind: "decide", decision: to };
}

/** The candidate as it will look once the move lands (the optimistic board state). */
export function applyTrialMove(c: TrialCandidateView, move: TrialMove): TrialCandidateView {
  if (move.kind === "attend") return { ...c, status: "attended" };
  if (move.kind === "decide") return { ...c, decision: move.decision };
  return c;
}

/**
 * Where the cached trial board keeps its cards, for `useOptimisticCachePatch` (ACA-167): a drop
 * patches the one card at once and the rollback restores that card only.
 */
export const TRIAL_BOARD_CARDS: CachedList<TrialBoard, TrialCandidateView> = {
  items: (b) => b.candidates,
  withItems: (b, candidates) => ({ ...b, candidates: [...candidates] }),
  idOf: (c) => c.id,
};
