import type { RefundView } from "@academorix/api";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * The three steps of a refund as the family reads them, pure (no React Native) so the steps are
 * tested: requested (always done), approved (the academy's decision) and sent. F36: tests for the
 * refund steps.
 */

export type StepState = "done" | "current" | "upcoming" | "stopped";

export interface Step {
  id: "requested" | "approved" | "sent";
  state: StepState;
  at: string | null;
  /** Words under the step when the server has something to say (a manual payout). */
  noteKey?: AcademorixMessageKey;
  /** The label when it is not the step's own word (declined, failed). */
  stoppedKey?: AcademorixMessageKey;
}

/**
 * The three steps of a refund from what the family read returns: requested (always done), approved
 * (the academy's decision: `decidedAt`, or declined) and sent (`processed`; for a cash or transfer
 * refund the academy pays out by hand, so it is "sent" only once `payout.status` is `paid`).
 */
export function refundSteps(r: RefundView): Step[] {
  const declined = r.status === "rejected";
  const approved = !declined && (r.decidedAt !== null || r.status !== "pending_approval");
  const processed = r.status === "processed";
  const payoutWaiting = processed && r.payout?.status === "pending";
  return [
    { id: "requested", state: "done", at: r.requestedAt },
    declined
      ? {
          id: "approved",
          state: "stopped",
          at: r.decidedAt,
          stoppedKey: "mobile.labels.state.declined",
        }
      : { id: "approved", state: approved ? "done" : "current", at: approved ? r.decidedAt : null },
    declined
      ? { id: "sent", state: "upcoming", at: null }
      : r.status === "failed"
        ? { id: "sent", state: "stopped", at: null, stoppedKey: "mobile.labels.refund.failed" }
        : processed && !payoutWaiting
          ? { id: "sent", state: "done", at: r.payout?.paidOutAt ?? r.processedAt }
          : {
              id: "sent",
              state: payoutWaiting ? "current" : "upcoming",
              at: null,
              ...(payoutWaiting ? { noteKey: "mobile.refund.step.payout" as const } : {}),
            },
  ];
}

/**
 * Whether "VAT returned" may be shown (HIGH RISK, money): only once the refund really settled. That
 * is status `processed` AND (no manual payout, or its payout is `paid`) AND a credit note that
 * carries VAT. A failed, rejected, waiting or approved-but-unsent refund, or a cash / transfer /
 * terminal refund whose payout is still `pending`, returned nothing yet.
 */
export function showVatReturned(r: RefundView): boolean {
  if (r.status !== "processed") return false;
  if (r.payout && r.payout.status !== "paid") return false;
  const vat = r.creditNote?.tax;
  return !!vat && vat.amountMinor > 0;
}
