/*
 * What a transfer costs (R1-54). A transfer moves a person between teams or branches, and for an
 * athlete the family sees the move. The cost picks the confirmation (ui.md "Confirming"):
 * - requesting one that waits for approval: `reversible` (it can be cancelled), nothing to confirm;
 * - approving, completing, or requesting and approving at once: `people`, the family is told
 *   which team their child is in, confirmed with the audience named;
 * - rejecting or cancelling: `people` when it had been approved (the family already knew),
 *   `reversible` while it was only requested (a new request puts it back).
 * Pure functions, so they are tested without React.
 */

export type TransferCost = "reversible" | "people";
export type TransferMove =
  | "request"
  | "request-approve"
  | "approve"
  | "reject"
  | "cancel"
  | "complete";
export type TransferStage = "requested" | "approved";

export function transferCost(move: TransferMove, stage: TransferStage = "requested"): TransferCost {
  switch (move) {
    case "request":
      return "reversible";
    case "request-approve":
    case "approve":
    case "complete":
      return "people";
    case "reject":
    case "cancel":
      return stage === "approved" ? "people" : "reversible";
  }
}

/** Who a move reaches: the family of an athlete, the person themselves for staff. */
export const transferAudience = (guardianCount: number): number => Math.max(1, guardianCount);
