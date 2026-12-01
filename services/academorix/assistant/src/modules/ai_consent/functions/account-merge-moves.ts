import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what assistant moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against assistant's migrations). Pure.
 *
 *   MOVED    the person's own requests, saved conversations (threads and their messages), waitlist
 *            place (A's wins), workflow opt-ins (A's win per kind) and their run records (A's win
 *            per kind and period).
 *   DELETED  (account-merge.ts) B's connector grants: a consent B gave an outside assistant, with a
 *            token bound to B. Carried to A it would reach A's academies, which nobody consented to;
 *            the person connects again as A.
 *   KEPT     drafts, feedback, match reports and story drafts by who made or decided them, saved
 *            guides: history, naming B, whose closed account names A.
 */
export const ASSISTANT_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "assistant_requests", column: "user_id" },
  { table: "assistant_threads", column: "user_id" },
  { table: "assistant_messages", column: "user_id" },
  { table: "assistant_waitlist", column: "user_id", unique: [] },
  { table: "assistant_workflow_optins", column: "user_id", unique: ["kind"] },
  { table: "assistant_workflow_runs", column: "subject_id", unique: ["kind", "period_key"] },
];
