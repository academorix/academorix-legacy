/*
 * Finance-ops ids (expenses + payroll). Prefixed like every public id and declared
 * locally, as commerce does, so the module doesn't widen the shared `ID_PREFIX` table.
 */
export type ExpenseId = `exp_${string}`;
export type ExpenseCategoryId = `exc_${string}`;
export type VendorId = `ven_${string}`;
export type RecurringExpenseId = `rex_${string}`;
export type PayProfileId = `ppf_${string}`;
export type PayRunId = `prn_${string}`;
export type PayAdjustmentId = `pad_${string}`;
export type PrivateSessionSaleId = `pss_${string}`;
