import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what marketing moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against marketing's migrations). Pure.
 *
 *   MOVED  the person's place on the academy's website (a coach profile and the ask to show it:
 *          A's win), their referral code (A's wins) and the referrals they made or that brought
 *          them (a family is referred once: A's referral wins), automation enrolments (A's win per
 *          automation), campaign conversions, website preview grants.
 *   KEPT   consents and their confirmations (`consent_records`, `consent_confirmations`: a consent is
 *          given for one address and is never carried to another account), campaign sends (the
 *          ledger of what was sent), and every authorship id (`created_by`, `updated_by`, `asked_by`,
 *          `published_by`, the platform's words versions): history.
 */
export const MARKETING_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "site_coach_profiles", column: "user_id", unique: [] },
  { table: "site_coach_asks", column: "user_id", unique: [] },
  { table: "referral_codes", column: "user_id", unique: [] },
  { table: "referrals", column: "referrer_user_id" },
  { table: "referrals", column: "referee_user_id", unique: [] },
  { table: "automation_enrolments", column: "user_id", unique: ["automation_id"] },
  { table: "campaign_conversions", column: "user_id" },
  { table: "site_preview_grants", column: "user_id" },
];
