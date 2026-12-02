import type { MoveSpec } from "../../../../../../platform/service-kit/account-merge";

/*
 * ACA-2777: what workforce moves from a merged account B to the kept account A (account-merge.ts runs
 * it; services/platform/service-kit/__tests__/account-merge-coverage.test.ts checks it against workforce's migrations). Pure.
 *
 *   MOVED  the person's own work: live and past shift assignments (a live one of B on a shift A
 *          already works goes: one person, one place), swaps they asked for or were named in,
 *          availability, leave requests and leave balances (A's balance for the same year and kind
 *          wins), clock events.
 *   KEPT   who decided or entered something for someone else (`created_by`, `assigned_by`,
 *          `responded_by`, `decided_by`, `set_by`, `entered_by`): history, naming B, whose closed
 *          account names A.
 */
export const WORKFORCE_MERGE_MOVES: readonly MoveSpec[] = [
  {
    table: "workforce_assignments",
    column: "staff_id",
    unique: ["shift_id"],
    uniqueWhere: (r) => `${r}.status <> 'released'`,
  },
  { table: "workforce_swaps", column: "from_staff_id" },
  { table: "workforce_swaps", column: "to_staff_id" },
  { table: "workforce_availability", column: "staff_id" },
  { table: "workforce_leave_requests", column: "staff_id" },
  { table: "workforce_leave_balances", column: "staff_id", unique: ["year", "kind"] },
  { table: "workforce_clock_events", column: "staff_id" },
];
