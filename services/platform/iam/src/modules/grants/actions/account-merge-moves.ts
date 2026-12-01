import type { MoveSpec } from "../../../../../service-kit/account-merge";

/*
 * ACA-2777: what iam moves from a merged account B to the kept account A (account-merge.ts runs it;
 * services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against iam's migrations). Pure.
 *
 *   MOVED  every grant B holds, live or revoked (`grants.subject_user_id`: A now holds B's roles in
 *          each academy, at the same scopes and dates; the grant ids stay, so their audit history
 *          reads on), and B's place in a team's coach sync state (so the next team sync diffs against
 *          A). Both accounts' grant versions are bumped after (account-merge.ts): a cached grant list
 *          of either is never used again.
 *   KEPT   who granted, revoked, invited or accepted something (`created_by`, `revoked_by`,
 *          `invited_by`, `accepted_by`), and owner-transfer history: history, naming B.
 */
export const IAM_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "grants", column: "subject_user_id" },
  { table: "team_coach_sync", column: "user_ids", holds: "public_array" },
];
