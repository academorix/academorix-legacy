/*
 * Finance-ops permission keys and the console roles that hold them. `@academorix/iam`
 * declares the same keys (permissions.ts / roles.ts) and its test pins this table, the
 * way COMMERCE_PERMISSIONS is pinned.
 *
 * Four-eyes by construction: finance prepares a pay run, only an owner or admin approves
 * it; finance approves expenses up to the threshold, above it an owner or admin.
 */
type ConsoleRole = "owner" | "admin" | "branch_manager" | "front_desk" | "finance";

export type FinanceOpsPermission =
  | "expenses.view"
  | "expenses.submit"
  | "expenses.approve"
  | "expenses.approve_large"
  | "expenses.pay"
  | "expenses.manage"
  | "payroll.view"
  | "payroll.prepare"
  | "payroll.approve"
  | "payroll.export"
  | "payroll.manage";

export const FINANCE_OPS_PERMISSIONS: Record<FinanceOpsPermission, readonly ConsoleRole[]> = {
  "expenses.view": ["owner", "admin", "branch_manager", "finance"],
  "expenses.submit": ["owner", "admin", "branch_manager", "front_desk", "finance"],
  "expenses.approve": ["owner", "admin", "finance"],
  "expenses.approve_large": ["owner", "admin"],
  "expenses.pay": ["owner", "admin", "finance"],
  "expenses.manage": ["owner", "admin", "finance"],
  "payroll.view": ["owner", "admin", "finance"],
  "payroll.prepare": ["owner", "admin", "finance"],
  "payroll.approve": ["owner", "admin"],
  "payroll.export": ["owner", "admin", "finance"],
  "payroll.manage": ["owner", "admin", "finance"],
};
