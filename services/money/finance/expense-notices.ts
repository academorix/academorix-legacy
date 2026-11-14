import { expenseIntent, staffIntents, type Iso, type NotificationIntent } from "@academorix/domain";

/*
 * Expense claims tell the people who act next (notification gap NL5). Pure, so who hears what is
 * tested without a database; `api.ts` resolves the recipients and hands the intents over after
 * the write committed (best effort).
 *
 *   submitted  the reviewers: holders of `expenses.approve` whose grant covers the claim's branch,
 *              or of `expenses.approve_large` when the claim is over the academy's approval
 *              threshold. Never the submitter or the person reimbursed (four eyes: they can't
 *              decide it). `staff.expense_submitted`, kind only: in-app + push + the staff-notice
 *              email (staff tasks email by default).
 *   approved / rejected
 *              the person who submitted it (`staff.expense_decided`, in-app + push).
 *   paid       the person who submitted it and the staff member reimbursed, when that is someone
 *              else (`staff.expense_paid`, in-app + push).
 * Never the person who acted. Ids only: no amount, description, vendor, payee name, receipt or
 * rejection note (the claim opens in the console behind `expenses.view`).
 */

export interface ExpenseFacts {
  id: string;
  submittedBy: string;
  payeeUserId: string | null;
}

export function expenseSubmittedIntents(input: {
  expense: ExpenseFacts;
  reviewerUserIds: readonly string[];
  at: Iso;
}): NotificationIntent[] {
  const out = new Set([input.expense.submittedBy, input.expense.payeeUserId].filter(Boolean));
  return staffIntents({
    kind: "expense_submitted",
    recordId: input.expense.id,
    data: { expenseId: input.expense.id },
    recipientUserIds: [...new Set(input.reviewerUserIds)].filter((u) => u && !out.has(u)),
    at: input.at,
  });
}

export function expenseOutcomeIntents(input: {
  expense: ExpenseFacts;
  change: "approved" | "rejected" | "paid";
  actorUserId: string;
  at: Iso;
}): NotificationIntent[] {
  const to =
    input.change === "paid"
      ? [input.expense.submittedBy, input.expense.payeeUserId]
      : [input.expense.submittedBy];
  return [...new Set(to)]
    .filter((u): u is string => !!u && u !== input.actorUserId)
    .map((recipientUserId) =>
      expenseIntent({
        recipientUserId,
        expenseId: input.expense.id,
        change: input.change,
        at: input.at,
      }),
    );
}

/** Which permission a reviewer needs for a claim of this size (the four-eyes threshold rule). */
export const reviewPermission = (
  totalMinor: number,
  approvalThresholdMinor: number | null | undefined,
): "expenses.approve" | "expenses.approve_large" =>
  approvalThresholdMinor != null && totalMinor > approvalThresholdMinor
    ? "expenses.approve_large"
    : "expenses.approve";
