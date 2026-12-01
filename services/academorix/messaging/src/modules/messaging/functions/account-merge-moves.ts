import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what messaging moves from a merged account B to the kept account A (account-merge.ts
 * runs it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against messaging's migrations).
 * Pure.
 *
 *   MOVED  thread membership (A's own place wins in a thread both were in), B's read marks, hidden
 *          messages and reactions (A's win for the same message, and emoji).
 *   KEPT   every message as sent, with its sender (`messages.sender_user_id`: safeguarding evidence,
 *          `messages_guard` refuses any change but the erasure rename), reports (who reported is a
 *          record of the report), who started a thread: history, naming B, whose closed account
 *          names A.
 */
export const MESSAGING_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "thread_members", column: "user_id", unique: ["thread_id"] },
  { table: "message_reads", column: "user_id", unique: ["message_id"] },
  { table: "message_hidden", column: "user_id", unique: ["message_id"] },
  { table: "message_reactions", column: "user_id", unique: ["message_id", "emoji"] },
];
