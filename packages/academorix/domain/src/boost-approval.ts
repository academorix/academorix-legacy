import type { BoostState } from "./boost";

/*
 * Who may approve a boost (ACA-1521 round 2, CTO ruling 29 Nov: approval follows the approved board).
 * Pure, so the server's rule and its tests read the same words; the console never runs it (it shows
 * the server's answers: `canApprove`, `approveNeedsStepUp`, `secondApproverRequired`).
 *
 *   approver       holds `marketing.approve`; anyone else is refused before anything is read
 *   another member a member who neither made nor sent the boost approves it as before (two people)
 *   own boost      the member who made or sent it ("You submit it, so you approve it"): only after a
 *                  step-up, a second factor proved in the last few minutes (lib/step-up.ts, the existing
 *                  mechanism), and the approval is audited with that step-up's reference
 *   the setting    "Require a second approver for boosts" (`marketing.boost.requireSecondApprover`,
 *                  academy scope, off by default): while it is on, an own boost is refused even with a
 *                  step-up, so two different people are always needed (the rule before round 2)
 *
 * The server reads the setting itself (a read that fails counts as on) and the step-up from the
 * session; neither ever comes from a request.
 */

/** How the academy approves boosts now. */
export type BoostApprovalMode = "self_with_step_up" | "second_approver";

export const boostApprovalMode = (secondApproverRequired: boolean): BoostApprovalMode =>
  secondApproverRequired ? "second_approver" : "self_with_step_up";

/** Why an approval is refused. */
export type BoostApprovalRefusal =
  /** No `marketing.approve`. */
  | "not_permitted"
  /** The boost isn't waiting for approval. */
  | "not_waiting"
  /** The academy requires a second approver and this member made or sent the boost. */
  | "another_member"
  /** This member made or sent the boost and hasn't confirmed it's them just now. */
  | "step_up";

export type BoostApprovalAnswer =
  | {
      ok: true;
      /** The approver made or sent the boost (approved after a step-up). */ own: boolean;
    }
  | { ok: false; refusal: BoostApprovalRefusal };

export interface BoostApprovalAsk {
  state: BoostState;
  /** The approving member (`usr_…`). */
  approver: string;
  createdBy: string;
  submittedBy: string | null;
  /** The approver holds `marketing.approve` (the server's permission check). */
  mayApprove: boolean;
  /** The academy's setting, read by the server (a failed read is true). */
  secondApproverRequired: boolean;
  /** The approver proved a second factor in the last few minutes (lib/step-up.ts). */
  freshStepUp: boolean;
}

/** Did this member make or send the boost? */
export const ownBoost = (
  approver: string,
  createdBy: string,
  submittedBy: string | null,
): boolean => approver === createdBy || (submittedBy !== null && approver === submittedBy);

/** The server's rule for one approval. */
export function judgeBoostApproval(ask: BoostApprovalAsk): BoostApprovalAnswer {
  if (!ask.mayApprove) return { ok: false, refusal: "not_permitted" };
  if (ask.state !== "submitted") return { ok: false, refusal: "not_waiting" };
  if (!ownBoost(ask.approver, ask.createdBy, ask.submittedBy)) return { ok: true, own: false };
  if (ask.secondApproverRequired) return { ok: false, refusal: "another_member" };
  if (!ask.freshStepUp) return { ok: false, refusal: "step_up" };
  return { ok: true, own: true };
}

/** What a boost's detail tells this member: may they approve, and must they confirm it's them first. */
export function boostApprovalView(ask: Omit<BoostApprovalAsk, "freshStepUp">): {
  canApprove: boolean;
  approveNeedsStepUp: boolean;
} {
  // A step-up always counts as proved here: the view asks "may they, once confirmed", and the server
  // asks again at the approval itself.
  const answer = judgeBoostApproval({ ...ask, freshStepUp: true });
  return {
    canApprove: answer.ok,
    approveNeedsStepUp: answer.ok && answer.own,
  };
}
