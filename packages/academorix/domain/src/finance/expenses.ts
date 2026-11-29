import type { Id, Iso, IsoDate } from "../core/ids";
import { addMonthsIso, assertMinor } from "../commerce/amounts";
import { splitGross } from "../commerce/tax";
import type { LedgerAccount, LedgerEntry } from "../commerce/ledger";
import type { ExpenseCategoryId, ExpenseId, RecurringExpenseId, VendorId } from "./ids";

/*
 * Expenses — the money-out side (academorix/expenses). Integer minor units throughout.
 *
 * Lifecycle: submitted → approved | rejected; approved → paid. Approval posts the accrual
 * (expense + reclaimable input VAT against a payable), payment clears the payable from
 * the bank. Nothing is ever edited after approval: a mistake is a new expense or a
 * reversing entry, like every other ledger posting.
 */

/** A reference to a file held by platform/files — the receipt or tax invoice. Never the bytes. */
export interface FileRef {
  fileId: string;
  name: string;
  contentType: string | null;
  sizeBytes: number | null;
}

export interface ExpenseCategory {
  id: ExpenseCategoryId;
  name: string;
  /** Ledger code: postings go to `expense:<code>`. Lowercase, a–z / _ only. */
  code: string;
  /** Whether input VAT on this kind of cost is normally reclaimable (entertainment isn't). */
  vatReclaimable: boolean;
  archived: boolean;
}

export interface Vendor {
  id: VendorId;
  name: string;
  /** Tax registration number (UAE TRN / KSA VAT number); null = not VAT-registered. */
  taxNumber: string | null;
  defaultCategoryId: ExpenseCategoryId | null;
  archived: boolean;
}

/** Who is owed: a vendor (bill) or a staff member who paid out of pocket (reimbursement). */
export type ExpensePayee =
  | { kind: "vendor"; vendorId: VendorId }
  | { kind: "staff"; staffId: Id<"staff"> };

export type ExpenseStatus = "submitted" | "approved" | "rejected" | "paid";

export interface Expense {
  id: ExpenseId;
  /** Human number, "EXP-0042". */
  number: string;
  /** Cost centre: the branch scope the cost belongs to. */
  branchScopeId: Id<"scope">;
  categoryId: ExpenseCategoryId;
  payee: ExpensePayee;
  description: string;
  incurredOn: IsoDate;
  currency: string;
  netMinor: number;
  vatMinor: number;
  vatRateBps: number;
  /** Decided at submission from the vendor, receipt and category (see `vatReclaim`). */
  vatReclaimable: boolean;
  totalMinor: number;
  receipt: FileRef | null;
  status: ExpenseStatus;
  submittedBy: Id<"user">;
  submittedAt: Iso;
  decidedBy: Id<"user"> | null;
  decidedAt: Iso | null;
  decisionNote: string | null;
  paidBy: Id<"user"> | null;
  paidAt: Iso | null;
  recurringId: RecurringExpenseId | null;
}

export interface ExpensePolicy {
  /** Above this total an owner or admin must approve (`expenses.approve_large`). */
  approvalThresholdMinor: number;
  /** A receipt is required above this total. */
  receiptRequiredOverMinor: number;
}

/** AED 5,000 / AED 100 in fils. */
export const DEFAULT_EXPENSE_POLICY: ExpensePolicy = {
  approvalThresholdMinor: 500_000,
  receiptRequiredOverMinor: 10_000,
};

/** Standard VAT rates in basis points (UAE 5%, KSA 15%). */
export const VAT_RATES_BPS = { AE: 500, SA: 1_500 } as const;

export const EXPENSE_CATEGORY_CODE = /^[a-z][a-z_]{1,39}$/;

export class ExpenseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpenseError";
  }
}

// --- VAT ------------------------------------------------------------------------------------------

/** Net + VAT of a VAT-inclusive total — commerce's `splitGross` (one rounding rule everywhere). */
export function expenseVat(
  grossMinor: number,
  rateBps: number,
): { netMinor: number; vatMinor: number } {
  assertMinor(grossMinor, "Total");
  if (!Number.isInteger(rateBps) || rateBps < 0)
    throw new ExpenseError("VAT rate must be whole basis points");
  const { net, tax } = splitGross(grossMinor, rateBps);
  return { netMinor: net, vatMinor: tax };
}

/**
 * Input VAT is reclaimable only with a tax invoice from a VAT-registered supplier, on a
 * category that allows it (UAE FTA / ZATCA). Staff reimbursements follow the same rule:
 * the receipt must be the supplier's tax invoice.
 */
export function vatReclaim(input: {
  vatMinor: number;
  category: Pick<ExpenseCategory, "vatReclaimable">;
  vendor: Pick<Vendor, "taxNumber"> | null;
  receipt: FileRef | null;
}): { reclaimable: boolean; reason: string } {
  if (input.vatMinor === 0) return { reclaimable: false, reason: "No VAT on this expense" };
  if (!input.category.vatReclaimable)
    return { reclaimable: false, reason: "Not reclaimable for this category" };
  if (!input.receipt)
    return { reclaimable: false, reason: "Attach the tax invoice to reclaim VAT" };
  if (input.vendor && !input.vendor.taxNumber)
    return { reclaimable: false, reason: "The vendor isn't VAT-registered" };
  return { reclaimable: true, reason: "Reclaimable input VAT" };
}

// --- validation -----------------------------------------------------------------------------------

export interface ExpenseDraft {
  branchScopeId: string | null;
  categoryId: string | null;
  payee: ExpensePayee | null;
  description: string;
  incurredOn: IsoDate | null;
  totalMinor: number | null;
  vatRateBps: number;
  receipt: FileRef | null;
}

/** Field errors for a new expense (`{}` = valid). */
export function validateExpenseDraft(
  d: ExpenseDraft,
  today: IsoDate,
  policy: ExpensePolicy = DEFAULT_EXPENSE_POLICY,
): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.branchScopeId) e.branchScopeId = "Pick the branch (cost centre) this cost belongs to.";
  if (!d.categoryId) e.categoryId = "Pick a category.";
  if (!d.payee) e.payee = "Pick the vendor, or the staff member to reimburse.";
  if (d.description.trim().length < 3)
    e.description = "Describe the expense (at least 3 characters).";
  if (!d.incurredOn) e.incurredOn = "When was it incurred?";
  else if (d.incurredOn > today) e.incurredOn = "The date can't be in the future.";
  if (d.totalMinor === null) e.totalMinor = "Enter the total.";
  else if (!Number.isSafeInteger(d.totalMinor) || d.totalMinor <= 0)
    e.totalMinor = "Enter a positive amount.";
  else if (d.totalMinor > policy.receiptRequiredOverMinor && !d.receipt)
    e.receipt = "Attach the receipt — it's required above the receipt limit.";
  if (!Number.isInteger(d.vatRateBps) || d.vatRateBps < 0 || d.vatRateBps > 5_000)
    e.vatRateBps = "Invalid VAT rate.";
  return e;
}

// --- approval --------------------------------------------------------------------------------------

/**
 * Why `approver` can't decide this expense, or null. Four-eyes: never the submitter,
 * never the staff member being reimbursed; above the threshold only `approve_large`.
 */
export function expenseDecisionBlocker(input: {
  expense: Pick<Expense, "status" | "submittedBy" | "totalMinor">;
  approverUserId: string;
  /** The user id of the staff member being reimbursed (null for vendor bills). */
  payeeUserId: string | null;
  canApprove: boolean;
  canApproveLarge: boolean;
  policy?: ExpensePolicy;
}): string | null {
  const policy = input.policy ?? DEFAULT_EXPENSE_POLICY;
  if (input.expense.status !== "submitted") return "Only submitted expenses can be decided";
  if (!input.canApprove) return "Your role can't approve expenses";
  if (input.expense.submittedBy === input.approverUserId)
    return "You submitted this expense — someone else must approve it";
  if (input.payeeUserId && input.payeeUserId === input.approverUserId)
    return "You can't approve your own reimbursement";
  if (input.expense.totalMinor > policy.approvalThresholdMinor && !input.canApproveLarge)
    return "Over the approval threshold — an owner or admin must approve";
  return null;
}

// --- ledger ------------------------------------------------------------------------------------------

export const expenseAccount = (code: string): LedgerAccount => `expense:${code}`;
/** `payable:ven_…` for a vendor, `payable:stf_…` for a reimbursement. */
export const payableAccount = (payee: ExpensePayee): LedgerAccount =>
  `payable:${payee.kind === "vendor" ? payee.vendorId : payee.staffId}`;

/** Approval: Dr expense (net, plus VAT we can't reclaim), Dr input VAT, Cr payable (total). */
export function expenseAccrualEntries(
  e: Pick<
    Expense,
    "netMinor" | "vatMinor" | "totalMinor" | "vatReclaimable" | "currency" | "payee"
  >,
  categoryCode: string,
): LedgerEntry[] {
  if (e.netMinor + e.vatMinor !== e.totalMinor)
    throw new ExpenseError("Net + VAT must equal the total");
  const reclaim = e.vatReclaimable ? e.vatMinor : 0;
  return [
    {
      account: expenseAccount(categoryCode),
      amountMinor: e.totalMinor - reclaim,
      currency: e.currency,
    },
    { account: "vat_input", amountMinor: reclaim, currency: e.currency },
    { account: payableAccount(e.payee), amountMinor: -e.totalMinor, currency: e.currency },
  ];
}

/** Payment (or reimbursement): Dr payable, Cr bank. */
export const expensePaymentEntries = (
  e: Pick<Expense, "totalMinor" | "currency" | "payee">,
): LedgerEntry[] => [
  { account: payableAccount(e.payee), amountMinor: e.totalMinor, currency: e.currency },
  { account: "bank", amountMinor: -e.totalMinor, currency: e.currency },
];

// --- recurring -----------------------------------------------------------------------------------------

export type RecurrenceCadence = "monthly" | "quarterly" | "yearly";
export const CADENCE_MONTHS: Record<RecurrenceCadence, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

export interface RecurringExpense {
  id: RecurringExpenseId;
  branchScopeId: Id<"scope">;
  categoryId: ExpenseCategoryId;
  payee: ExpensePayee;
  description: string;
  currency: string;
  totalMinor: number;
  vatRateBps: number;
  cadence: RecurrenceCadence;
  /** First occurrence; later ones are `startsOn + n × cadence` (no end-of-month drift). */
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  /** Occurrences already raised as expenses. */
  generated: number;
  active: boolean;
  createdBy: Id<"user">;
}

/** The nth occurrence date. */
export const occurrenceOn = (
  r: Pick<RecurringExpense, "startsOn" | "cadence">,
  n: number,
): IsoDate => addMonthsIso(r.startsOn, n * CADENCE_MONTHS[r.cadence]);

/** Occurrences due on or before `today` not yet raised (capped, so a stale template can't flood). */
export function dueOccurrences(
  r: Pick<RecurringExpense, "startsOn" | "cadence" | "endsOn" | "generated" | "active">,
  today: IsoDate,
  cap = 24,
): { index: number; on: IsoDate }[] {
  if (!r.active) return [];
  const out: { index: number; on: IsoDate }[] = [];
  for (let n = r.generated; out.length < cap; n++) {
    const on = occurrenceOn(r, n);
    if (on > today || (r.endsOn !== null && on > r.endsOn)) break;
    out.push({ index: n, on });
  }
  return out;
}

/** The next date the template will raise an expense, or null when it has ended. */
export function nextOccurrence(
  r: Pick<RecurringExpense, "startsOn" | "cadence" | "endsOn" | "generated" | "active">,
): IsoDate | null {
  if (!r.active) return null;
  const on = occurrenceOn(r, r.generated);
  return r.endsOn !== null && on > r.endsOn ? null : on;
}
