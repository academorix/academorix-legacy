import type { MoveSpec } from "../../../../../service-kit/account-merge";

/*
 * ACA-2777: what ai moves from a merged account B to the kept account A (account-merge.ts runs it;
 * services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against ai's migrations). Pure.
 *
 *   MOVED  the person's usage (`ai_usage`, `ai_video_usage`) and open credit holds, so a member's
 *          monthly cap counts one person once; the member cap an academy set (A's wins).
 *   KEPT   who changed the academy's AI settings or set a cap (`updated_by`): history.
 */
export const AI_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "ai_usage", column: "user_id" },
  { table: "ai_video_usage", column: "user_id" },
  { table: "ai_credit_holds", column: "user_id" },
  { table: "ai_member_caps", column: "user_id", unique: [] },
];
