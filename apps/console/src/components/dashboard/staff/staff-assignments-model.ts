import type { TransferStatus } from "@academorix/domain";

import { transferCost, type TransferCost, type TransferMove } from "../athletes/transfer-cost";

/*
 * Staff assignments and transfers in words (R1-54). Pure, so it is tested without React.
 * - The state of a transfer as one sentence: which message key and its values, per state.
 * - Which moves a transfer offers by state (the server still decides who may make one; the read
 *   carries only `can.assign` and `can.requestTransfer`).
 * - What a move costs: a branch transfer is told to the staff member, so approving or completing
 *   one is `people`; requesting, and rejecting or cancelling before approval, are `reversible`.
 */

export type StaffTransferSentenceKey =
  | "console.staff.assignments.state.requested"
  | "console.staff.assignments.state.approved"
  | "console.staff.assignments.state.completed"
  | "console.staff.assignments.state.rejected"
  | "console.staff.assignments.state.cancelled";

export interface TransferSentence {
  key: StaffTransferSentenceKey;
  values: { from: string; to: string; date: string };
}

export function transferSentence(
  t: { status: TransferStatus; fromBranchName: string; toBranchName: string },
  date: string,
): TransferSentence {
  return {
    key: `console.staff.assignments.state.${t.status}`,
    values: { from: t.fromBranchName, to: t.toBranchName, date },
  };
}

export type StaffTransferDecision = "approve" | "reject" | "cancel";

/** The decisions a transfer in this state can take; closed states take none. */
export function transferDecisions(status: TransferStatus): readonly StaffTransferDecision[] {
  if (status === "requested") return ["approve", "reject", "cancel"];
  if (status === "approved") return ["cancel"];
  return [];
}

/** What deciding costs; the staff member hears about an approved move and its undoing. */
export function staffDecisionCost(
  decision: StaffTransferDecision,
  status: TransferStatus,
): TransferCost {
  const move: TransferMove = decision;
  return transferCost(move, status === "approved" ? "approved" : "requested");
}

/** Requesting and approving at once reaches the staff member, so it is `people`. */
export const staffRequestCost = (approveNow: boolean): TransferCost =>
  transferCost(approveNow ? "request-approve" : "request");

/** The open (requested or approved) transfer of a staff member, if any. */
export const openStaffTransfer = <T extends { status: TransferStatus }>(
  transfers: readonly T[],
): T | null => transfers.find((t) => t.status === "requested" || t.status === "approved") ?? null;

/**
 * The decisions the approvals inbox offers for one transfer: the state's moves, narrowed by the
 * server's own answer (`canDecide` for approve / reject, `canCancel` for cancel).
 */
export function inboxDecisions(t: {
  status: TransferStatus;
  canDecide: boolean;
  canCancel: boolean;
}): readonly StaffTransferDecision[] {
  return transferDecisions(t.status).filter((d) => (d === "cancel" ? t.canCancel : t.canDecide));
}
