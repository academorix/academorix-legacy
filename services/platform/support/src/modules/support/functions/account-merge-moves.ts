import type { MoveSpec } from "../../../../../service-kit/account-merge";

/*
 * ACA-3034 (CTO ruling 5, following ACA-2777): what support moves from a merged account B to the kept
 * account A (`account-merged.listener.ts` runs it; services/platform/service-kit/__tests__/
 * account-merge-coverage.test.ts checks it against support's migrations). Pure.
 *
 *   MOVED  what the member owns or may still change: the tickets they raised (`support_tickets`), the
 *          support grants they gave (`support_grants.grantor_user_id`, so A can revoke a live one,
 *          and `impersonated_user_id`, the account the grant opens: B is closed, A is the person),
 *          the files they sent into a case (`support_file_requests.sent_by`) and the app requests
 *          they made (`app_requests`), plus their account-scope grants (global, below). No unique key
 *          holds a user in any of these tables, so every row simply moves.
 *   KEPT   everything that records an act or names an operator: ticket messages (`author_user_id`,
 *          the thread reads by `author_name`), impersonation sessions and the requests served in them
 *          (`member_user_id`: evidence of who was accessed, naming B, whose closed account names A),
 *          `ended_by`, `requested_by`, the operator roster and its trail, platform incidents,
 *          proposals and sales leads (operators' own authorship). The roster is NOT moved: an
 *          operator merged into another account does not hand the operator seat to it; a roster
 *          holder adds A again.
 *   ENDED  (ACA-3117) B's still-open Impersonation Sessions, either side, end at the merge and stay
 *          on B as history (./account-merge-sessions.ts).
 */
export const SUPPORT_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "support_tickets", column: "user_id" },
  { table: "support_grants", column: "grantor_user_id" },
  { table: "support_grants", column: "impersonated_user_id" },
  { table: "support_file_requests", column: "sent_by" },
  { table: "app_requests", column: "user_id" },
];

/** Account-scope grants belong to the person, not an academy: global, moved once outside the academies. */
export const SUPPORT_GLOBAL_MOVES: readonly MoveSpec[] = [
  { table: "account_grants", column: "grantor_user_id", global: true },
];
