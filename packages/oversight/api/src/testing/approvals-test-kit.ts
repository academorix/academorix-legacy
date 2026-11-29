import { isPendingApproval, type PendingApprovalAnswer } from "../index";

/**
 * The answer of a governed write when nothing governs it: the record as it now stands. A test of
 * a flow that is not held for approval wraps the call in this, so a surprise `pending_approval`
 * fails loudly instead of as a missing field.
 */
export function applied<T>(answer: T | PendingApprovalAnswer): T {
  if (isPendingApproval(answer)) throw new Error("expected the write to apply, it was held");
  return answer;
}
