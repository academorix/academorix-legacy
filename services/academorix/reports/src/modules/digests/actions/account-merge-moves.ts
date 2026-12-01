import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what reports moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against reports' migrations). Pure.
 *
 *   MOVED  the person's own saved reports, their place on a schedule's recipients, the payer of
 *          the invoice copies (as commerce moves the invoices), the staff / payer directory row
 *          (A's wins: it holds A's name and address).
 *   KEPT   who made a schedule (`created_by`): history.
 */
export const REPORTS_MERGE_MOVES: readonly MoveSpec[] = [
  { table: "rpt_people", column: "user_id", unique: [] },
  { table: "saved_reports", column: "owner_user_id" },
  { table: "report_schedules", column: "recipient_user_ids", holds: "public_array" },
  { table: "rpt_invoices", column: "payer_user_id" },
];
