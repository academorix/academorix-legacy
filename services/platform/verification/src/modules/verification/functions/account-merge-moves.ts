import type { MoveSpec } from "../../../../../service-kit/account-merge";

/*
 * ACA-3034 (CTO ruling 5, following ACA-2777): what verification moves from a merged account B to the
 * kept account A (`account-merged.listener.ts` runs it; services/platform/service-kit/__tests__/
 * account-merge-coverage.test.ts checks it against verification's migrations). Pure.
 *
 *   MOVED  what is the person's own: the individual cases they are the subject of
 *          (`verification_cases.subject_user_id`), the consents they gave in them
 *          (`verification_consents.subject_user_id`), their place as a business case's party (A's row
 *          wins where A holds the same role in the same case), and the requirement documents they sent
 *          (`requirements.sent_by`: it decides whose documents an erasure removes, so it must follow
 *          the person to A).
 *   KEPT   everything that records an act: who requested a case, party or requirement (`requested_by`,
 *          `created_by`), reviewer and subject decisions (`verification_reviews.actor_user_id`,
 *          `requirement_decisions.actor_user_id`: append-only by trigger, and history), and the
 *          reviewer of the last decision (`decided_by`): naming B, whose closed account names A.
 *   WEBHOOK EVENTS carry no user (provider, event key, time): nothing to move.
 */
export const VERIFICATION_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "verification_cases", column: "subject_user_id" },
  { table: "verification_consents", column: "subject_user_id" },
  { table: "verification_parties", column: "subject_user_id", unique: ["case_id", "role"] },
  { table: "requirements", column: "sent_by" },
];
