import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what safety moves from a merged account B to the kept account A (account-merge.ts runs it;
 * services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against safety's migrations). Pure.
 *
 *   MOVED  the person's links in safety's read model: an athlete's own-login mirror, guardian links
 *          (A's win for the same child), the directory row (A's wins: it carries A's name), a staff
 *          record's login link, a place on the DSL rota (A's wins), a guardian's own pickup row
 *          (`pickup_authorisations.guardian_user_id`, with its photo reference as it is), and the
 *          last guardian-linked seq applied per child (`guardian_link_versions`, ACA-2769).
 *   KEPT   everything that records an act: the gate log and who verified a pickup, codes issued,
 *          sessions started, the access log, incidents and safeguarding cases (who raised them),
 *          emergency roll-calls and who acknowledged them, credentials verified, consents: history,
 *          naming B, whose closed account names A.
 */
export const SAFETY_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "athletes", column: "athlete_user_id" },
  { table: "athlete_guardians", column: "user_id", unique: ["athlete_id"] },
  { table: "directory", column: "user_id", unique: [] },
  { table: "staff", column: "user_id" },
  { table: "dsl_rota", column: "user_id", unique: [] },
  { table: "pickup_authorisations", column: "guardian_user_id" },
  // ACA-2769: the guardian-linked version per child follows the link (A's wins for the same child).
  { table: "guardian_link_versions", column: "user_id", unique: ["athlete_id"] },
];
