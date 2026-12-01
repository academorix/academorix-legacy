import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what people moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against people's migrations). Pure.
 *
 *   MOVED     the guardian record (`guardians`; A's own contact copy wins where A already has one),
 *             every guardian link (`guardian_links`), an athlete's own login (`athletes.user_id`),
 *             who pays (`athletes.payer_user_id`), family invites, waitlist entries and offers made to
 *             B, the leads and trial bookings B owns or booked, a former-guardian mark of an
 *             18th-birthday handover, B as a team's coach (`team_refs`);
 *   KEPT      who did something (`by_user_id`, `decided_by_user_id`, `created_by_user_id`, the
 *             consent log): history, naming B, whose closed account names A.
 *
 * The guardian links both accounts hold for one child are combined first and the registration's
 * guardian is rewritten in account-merge.ts (statements that are not a plain move).
 */
export const PEOPLE_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "guardians", column: "user_id", unique: [] },
  { table: "guardian_links", column: "user_id", unique: ["athlete_id"] },
  { table: "athletes", column: "user_id" },
  { table: "athletes", column: "payer_user_id" },
  { table: "family_invites", column: "guardian_user_id" },
  { table: "waitlist_entries", column: "guardian_user_id" },
  { table: "offers", column: "guardian_user_id" },
  { table: "leads", column: "owner_user_id" },
  { table: "leads", column: "referred_by_user_id" },
  { table: "trial_bookings", column: "booked_by_user_id" },
  { table: "athlete_handovers", column: "former_guardian_ids", holds: "uuid_array" },
  { table: "team_refs", column: "coach_user_ids", holds: "public_array" },
];

/** The invite inbox: global (ids only), moved once outside the academies. */
export const PEOPLE_GLOBAL_MOVES: readonly MoveSpec[] = [
  { table: "family_invite_inbox", column: "user_id", global: true },
];
