import type { TrialBoard, TrialCandidateView, TrialStage } from "@academorix/api";

import { planTrialMove, type TrialMove } from "./move-rules";

/*
 * The trials list: which stage moves a person can make on one trialist, and what the server
 * lets this role do. Pure, so the list, the row menu and the tests agree. Nothing here widens
 * what the server allows: the moves come from `planTrialMove` (the candidate's `can` flags).
 */

/** The stages a trialist is moved to from the list; Invited is never a target. */
export const MOVE_TARGETS: readonly TrialStage[] = ["attended", "offer", "waitlist", "decline"];

export interface TrialMoveOption {
  to: TrialStage;
  move: TrialMove;
}

/** Every target stage with its plan: `kind: "blocked"` carries the server's reason. */
export function trialMoveOptions(
  c: TrialCandidateView,
  ctx: { started: boolean; teamScoped: boolean },
): TrialMoveOption[] {
  return MOVE_TARGETS.map((to) => ({ to, move: planTrialMove(c, to, ctx) })).filter(
    (o) => o.move.kind !== "none",
  );
}

/** The moves that can run now (not blocked, not a no-op). */
export function runnableMoves(
  c: TrialCandidateView,
  ctx: { started: boolean; teamScoped: boolean },
): TrialMoveOption[] {
  return trialMoveOptions(c, ctx).filter(
    (o) => o.move.kind === "attend" || o.move.kind === "decide",
  );
}

/** How this person meets trials, as the server's flags say it. */
export type TrialAccess = "frontDesk" | "coach" | "viewOnly";

export function trialAccess(can: TrialBoard["can"], teamScoped: boolean): TrialAccess {
  if (can.invite) return "frontDesk";
  return teamScoped ? "coach" : "viewOnly";
}
