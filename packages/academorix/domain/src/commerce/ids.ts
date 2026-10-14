/*
 * Commerce ids. Prefixed like every public id, declared locally (as `entities.ts` does)
 * so the commerce module doesn't widen the shared `ID_PREFIX` table.
 */
export type OrderId = `ord_${string}`;
export type RefundId = `rfd_${string}`;
export type ReturnId = `rtn_${string}`;
export type DisputeId = `dsp_${string}`;
export type CaseId = `cas_${string}`;
export type LedgerTxnId = `ltx_${string}`;
export type CreditGrantId = `wcg_${string}`;
export type DiscountId = `dsc_${string}`;
export type PaymentPlanId = `ipl_${string}`;
export type CreditNoteId = `crn_${string}`;
export type ProductId = `prd_${string}`;
export type OrderLineId = `oln_${string}`;
