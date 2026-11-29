import type { PendingApprovalAnswer } from "../contracts/approvals";

/**
 * Whether a governed write was held for approval instead of applied. Use it on the answer of
 * `issueCaseStep`, `approveRequest`, `saveStandardChange` and `requestPackPublication`:
 *
 *     const answer = await issue.mutateAsync(input);
 *     if (isPendingApproval(answer)) show(answer.approvalId); else showCase(answer);
 */
export function isPendingApproval(answer: unknown): answer is PendingApprovalAnswer {
  return (
    typeof answer === "object" &&
    answer !== null &&
    (answer as { outcome?: unknown }).outcome === "pending_approval" &&
    typeof (answer as { approvalId?: unknown }).approvalId === "string"
  );
}
