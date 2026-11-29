/**
 * Finance ops API — expenses (categories, vendors, receipts, VAT reclaim, cost centres,
 * approvals, reimbursements, recurring) and payroll (pay profiles, pay runs from
 * delivered sessions, adjustments, approval, bank / WPS export), plus the P&L overview.
 *
 * Every money effect is a balanced posting on the commerce double-entry ledger. Reads
 * need `expenses.view` / `payroll.view` / `finance.manage`; a submitter without
 * `expenses.view` sees only their own claims. Staff bank details are PII: every read
 * returns them masked; the full values leave only inside an export (`payroll.export`,
 * audited). Every write carries an idempotency key.
 */
import type {
  Allowance,
  BudgetLine,
  ExpenseCategory,
  ExpenseCategoryId,
  ExpenseId,
  ExpensePayee,
  ExpensePolicy,
  ExpenseStatus,
  FileRef,
  Id,
  Iso,
  IsoDate,
  Money,
  PayAdjustmentId,
  PayAdjustmentKind,
  PayPeriod,
  PayProfileId,
  PayRunId,
  PayRunStatus,
  PayModel,
  PayslipLine,
  PnlReport,
  QueuedJob,
  RecurrenceCadence,
  RecurringExpenseId,
  VendorId,
} from "@academorix/domain";

import type { CommerceBulkResult } from "./commerce";
import type { Idempotent } from "../core/idempotency";

export interface FinanceRef {
  id: string;
  name: string;
}

/** What the finance pages need to render pickers, and what the caller may do. */
export interface FinanceSetup {
  currency: string;
  branches: readonly FinanceRef[];
  categories: readonly ExpenseCategory[];
  vendors: readonly VendorView[];
  /** Everyone who can be reimbursed or paid. */
  staff: readonly FinanceRef[];
  policy: ExpensePolicy;
  vatRates: readonly { id: string; label: string; bps: number }[];
  can: {
    viewExpenses: boolean;
    submit: boolean;
    approve: boolean;
    approveLarge: boolean;
    pay: boolean;
    manage: boolean;
    viewPayroll: boolean;
    preparePayroll: boolean;
    approvePayroll: boolean;
    exportPayroll: boolean;
    managePayroll: boolean;
    viewReports: boolean;
  };
}

export interface VendorView {
  id: VendorId;
  name: string;
  taxNumber: string | null;
  defaultCategoryId: ExpenseCategoryId | null;
  archived: boolean;
  /** Approved-but-unpaid total (the payable balance on the ledger). */
  owed: Money;
  /** Papers (`finance_document` files: contract, trade licence); open with `useFileDownloadUrl`. */
  documentFileIds: readonly string[];
}

export interface ExpenseView {
  id: ExpenseId;
  number: string;
  branch: FinanceRef;
  category: FinanceRef & { code: string };
  payee: ExpensePayee & { name: string };
  description: string;
  incurredOn: IsoDate;
  net: Money;
  vat: Money;
  vatRateBps: number;
  vatReclaimable: boolean;
  vatReclaimReason: string;
  total: Money;
  receipt: FileRef | null;
  status: ExpenseStatus;
  submittedByName: string;
  /** The submitter's public user id (`usr_…`): whose claim this is, never matched by display name. */
  submittedById: Id<"user">;
  /** The caller submitted this claim (the server's answer). */
  mine: boolean;
  submittedAt: Iso;
  decidedByName: string | null;
  decidedAt: Iso | null;
  decisionNote: string | null;
  paidAt: Iso | null;
  recurringId: RecurringExpenseId | null;
  overThreshold: boolean;
  /** Server's answer for the caller; `blocker` explains a no. */
  can: { decide: boolean; pay: boolean; blocker: string | null };
}

export interface ExpenseQuery {
  status?: ExpenseStatus;
  branchId?: string;
}

export interface SubmitExpenseInput extends Idempotent {
  branchScopeId: Id<"scope">;
  categoryId: ExpenseCategoryId;
  payee: ExpensePayee;
  description: string;
  incurredOn: IsoDate;
  /** VAT-inclusive total. */
  totalMinor: number;
  vatRateBps: number;
  receipt: FileRef | null;
}

export interface SaveVendorInput extends Idempotent {
  id?: VendorId;
  name: string;
  taxNumber: string | null;
  defaultCategoryId: ExpenseCategoryId | null;
  archived?: boolean;
  /** Replaces the vendor's papers (omit to keep them); new ids are own `finance_document` uploads. */
  documentFileIds?: readonly string[];
}

export interface SaveCategoryInput extends Idempotent {
  id?: ExpenseCategoryId;
  name: string;
  code: string;
  vatReclaimable: boolean;
  archived?: boolean;
}

export interface RecurringExpenseView {
  id: RecurringExpenseId;
  branch: FinanceRef;
  category: FinanceRef;
  payee: ExpensePayee & { name: string };
  description: string;
  total: Money;
  vatRateBps: number;
  cadence: RecurrenceCadence;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  nextOn: IsoDate | null;
  generated: number;
  active: boolean;
  /** The contract / lease (`finance_document` files). */
  documentFileIds: readonly string[];
}

export interface SaveRecurringExpenseInput extends Idempotent {
  id?: RecurringExpenseId;
  branchScopeId: Id<"scope">;
  categoryId: ExpenseCategoryId;
  payee: ExpensePayee;
  description: string;
  totalMinor: number;
  vatRateBps: number;
  cadence: RecurrenceCadence;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  active?: boolean;
  /** Replaces the contract / lease files (omit to keep them); new ids are own `finance_document` uploads. */
  documentFileIds?: readonly string[];
}

// --- payroll ---------------------------------------------------------------------------------------

export interface MaskedBank {
  bankName: string;
  accountName: string;
  /** "AE07 •••• 3456" — the full IBAN is never returned. */
  ibanMasked: string;
  routingCode: string | null;
}

export interface PayProfileView {
  id: PayProfileId;
  staff: FinanceRef & { title: string };
  branch: FinanceRef;
  currency: string;
  models: readonly PayModel[];
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  salaryMonthly: Money;
  allowances: readonly Allowance[];
  perSession: Money;
  perMatch: Money | null;
  assistantRateBps: number;
  commissionBps: number;
  bank: MaskedBank | null;
  /** "•••• 0050" or null. */
  wpsPersonIdMasked: string | null;
  active: boolean;
}

export interface SavePayProfileInput extends Idempotent {
  id?: PayProfileId;
  staffId: Id<"staff">;
  branchScopeId: Id<"scope">;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  salaryMonthlyMinor: number;
  allowances: readonly Allowance[];
  perSessionMinor: number;
  perMatchMinor: number | null;
  assistantRateBps: number;
  commissionBps: number;
  /**
   * Bank details: omit to keep what's stored (the client never has the full IBAN to send
   * back), null to clear, or new values to replace.
   */
  bank?: { bankName: string; accountName: string; iban: string; routingCode: string | null } | null;
  /** Same rule as `bank`. */
  wpsPersonId?: string | null;
  active?: boolean;
}

export interface PayslipView {
  staff: FinanceRef & { title: string };
  branch: FinanceRef;
  period: PayPeriod;
  currency: string;
  lines: readonly PayslipLine[];
  gross: Money;
  deductions: Money;
  net: Money;
  fixed: Money;
  variable: Money;
  unconfirmedSessions: number;
  warnings: readonly string[];
  bank: MaskedBank | null;
  /** Adjustments on this run for this person (removable while draft). */
  adjustments: readonly PayAdjustmentView[];
  /** Where this pay is costed: sessions to the branch delivered in, salary to the profile branch. */
  costSplit: readonly PayslipCostShare[];
}

export interface PayslipCostShare {
  branch: FinanceRef;
  /** 0..1 share of gross. */
  ratio: number;
  gross: Money;
  net: Money;
}

/** One branch's share of a run's payroll cost (= its accrual / payment ledger postings). */
export interface PayRunBranchCost {
  branch: FinanceRef;
  headcount: number;
  gross: Money;
  net: Money;
}

export interface PayAdjustmentView {
  id: PayAdjustmentId;
  staffId: Id<"staff">;
  kind: PayAdjustmentKind;
  label: string;
  amount: Money;
  addedByName: string;
  addedAt: Iso;
}

export interface PayRunSummary {
  id: PayRunId;
  number: string;
  period: PayPeriod;
  status: PayRunStatus;
  headcount: number;
  gross: Money;
  deductions: Money;
  net: Money;
  preparedByName: string;
  approvedByName: string | null;
  paidAt: Iso | null;
  warnings: number;
}

export interface PayRunView extends PayRunSummary {
  payslips: readonly PayslipView[];
  preparedAt: Iso;
  approvedAt: Iso | null;
  exportedAt: Iso | null;
  exportedByName: string | null;
  can: {
    approve: boolean;
    export: boolean;
    markPaid: boolean;
    edit: boolean;
    blocker: string | null;
  };
  /** Why the WPS file can't be produced yet (empty = ready). */
  wpsProblems: readonly string[];
  /** Payroll cost per branch (cost centre), as posted to the ledger. */
  branchCosts: readonly PayRunBranchCost[];
}

export type PayrollExportFormat = "bank_csv" | "wps_sif";

export interface PayrollPreviewInput {
  /** "2026-09". */
  month: string;
}

// --- overview ------------------------------------------------------------------------------------------

export interface FinanceOverviewInput {
  from: IsoDate;
  to: IsoDate;
  branchId?: string | null;
}

export interface FinanceOverview {
  report: PnlReport;
  branchNames: Readonly<Record<string, string>>;
  /** Trial balance nets to zero across the whole ledger. */
  ledgerBalanced: boolean;
  transactions: number;
  payables: Money;
  wagesPayable: Money;
  vatInput: Money;
  /** Expenses waiting for approval / payment. */
  pendingApproval: number;
  awaitingPayment: number;
  /** Budget vs actual per budgeted expense category for the period (row 2.60b). */
  budgets?: readonly BudgetLine[];
}

// --- budgets + the ledger journal (row 2.60) ------------------------------------------------------

/** One budget cell: branch × expense category × calendar month. */
export interface BudgetView {
  id: string;
  branchScopeId: string;
  categoryId: string;
  /** Ledger account the actuals come from: `expense:<code>`. */
  account: string;
  /** "YYYY-MM". */
  period: string;
  amountMinor: number;
  currency: string;
}

export interface SaveBudgetInput extends Idempotent {
  branchScopeId: string;
  categoryId: string;
  /** "YYYY-MM". */
  period: string;
  /** Integer minor units; 0 clears the cell. */
  amountMinor: number;
}

export interface LedgerExportInput {
  from: IsoDate;
  to: IsoDate;
}

// --- the staff file (spec 056 §13: Staff 360 / Coach 360) ------------------------------------

export const STAFF_DOCUMENT_KINDS = [
  "passport",
  "visa",
  "work_permit",
  "national_id",
  "cv",
  "contract",
  "certificate",
  "other",
] as const;
export type StaffDocumentKind = (typeof STAFF_DOCUMENT_KINDS)[number];
export const STAFF_BENEFIT_KINDS = [
  "health_insurance",
  "life_insurance",
  "flights",
  "annual_leave",
  "housing",
  "transport",
  "education",
  "other",
] as const;
export type StaffBenefitKind = (typeof STAFF_BENEFIT_KINDS)[number];
export type StaffAchievementKind = "achievement" | "milestone";
/** `expiring` = within 60 days; `none` = no date. */
export type StaffExpiryStatus = "valid" | "expiring" | "expired" | "none";
export type StaffFileSection = "documents" | "experience" | "benefits" | "achievements";

export interface StaffDocumentView {
  id: Id<"staffDocument">;
  kind: StaffDocumentKind;
  title: string;
  /** Last 4 characters only — the full number is never stored. */
  numberLast4: string | null;
  issuedOn: IsoDate | null;
  expiresOn: IsoDate | null;
  status: StaffExpiryStatus;
  file: { id: Id<"file">; name: string; mime: string } | null;
  updatedAt: Iso;
}

export interface StaffExperienceView {
  id: Id<"staffExperience">;
  organisation: string;
  role: string;
  startsOn: IsoDate;
  /** null = current role. */
  endsOn: IsoDate | null;
  summary: string;
}

export interface StaffBenefitView {
  id: Id<"staffBenefit">;
  kind: StaffBenefitKind;
  provider: string;
  annual: Money | null;
  /** Leave days, flights per year … */
  quantity: number | null;
  renewsOn: IsoDate | null;
  status: StaffExpiryStatus;
  notes: string;
}

export interface StaffAchievementView {
  id: Id<"staffAchievement">;
  kind: StaffAchievementKind;
  title: string;
  achievedOn: IsoDate;
  details: string;
  teamId: Id<"team"> | null;
}

export interface StaffPayslipSummary {
  runId: PayRunId;
  number: string;
  period: PayPeriod;
  status: PayRunStatus;
  gross: Money;
  deductions: Money;
  net: Money;
}

export interface StaffExpiry {
  source: "document" | "benefit";
  id: string;
  /** A document's title, or a benefit kind. */
  label: string;
  date: IsoDate;
  status: StaffExpiryStatus;
}

/** One staff member's HR file — sections the caller may not see come back empty / null. */
export interface StaffFile {
  staffId: Id<"staff">;
  name: string;
  title: string;
  currency: string;
  can: { viewPay: boolean; viewExpenses: boolean; manageRecords: boolean; editCareer: boolean };
  documents: readonly StaffDocumentView[];
  experience: readonly StaffExperienceView[];
  benefits: readonly StaffBenefitView[];
  achievements: readonly StaffAchievementView[];
  compensation: PayProfileView | null;
  payslips: readonly StaffPayslipSummary[];
  expenses: readonly ExpenseView[];
  expiries: readonly StaffExpiry[];
}

export interface SaveStaffDocumentInput extends Idempotent {
  staffId: Id<"staff">;
  id?: Id<"staffDocument">;
  kind: StaffDocumentKind;
  title: string;
  numberLast4: string | null;
  issuedOn: IsoDate | null;
  expiresOn: IsoDate | null;
  /** A clean `staff_document` upload by the caller; null removes; omit keeps. */
  fileId?: Id<"file"> | null;
}

export interface SaveStaffExperienceInput extends Idempotent {
  staffId: Id<"staff">;
  id?: Id<"staffExperience">;
  organisation: string;
  role: string;
  startsOn: IsoDate;
  endsOn: IsoDate | null;
  summary: string;
}

export interface SaveStaffBenefitInput extends Idempotent {
  staffId: Id<"staff">;
  id?: Id<"staffBenefit">;
  kind: StaffBenefitKind;
  provider: string;
  annualMinor: number | null;
  quantity: number | null;
  renewsOn: IsoDate | null;
  notes: string;
  currency?: string;
}

export interface SaveStaffAchievementInput extends Idempotent {
  staffId: Id<"staff">;
  id?: Id<"staffAchievement">;
  kind: StaffAchievementKind;
  title: string;
  achievedOn: IsoDate;
  details: string;
  teamId: Id<"team"> | null;
}

export interface ArchiveStaffFileEntryInput extends Idempotent {
  staffId: Id<"staff">;
  section: StaffFileSection;
  entryId: string;
}

// --- the API ---------------------------------------------------------------------------------------------

export interface FinanceApi {
  financeSetup(): Promise<FinanceSetup>;

  adminExpenses(q?: ExpenseQuery): Promise<readonly ExpenseView[]>;
  submitExpense(input: SubmitExpenseInput): Promise<ExpenseView>;
  /** Approve or reject (a rejection needs a note). Partial success, per expense. */
  decideExpenses(
    input: { expenseIds: readonly ExpenseId[]; approve: boolean; note?: string } & Idempotent,
  ): Promise<CommerceBulkResult>;
  /** Pay a vendor bill or reimburse a staff member (approved expenses only). */
  payExpenses(
    input: { expenseIds: readonly ExpenseId[] } & Idempotent,
  ): Promise<CommerceBulkResult>;
  saveVendor(input: SaveVendorInput): Promise<VendorView>;
  saveExpenseCategory(input: SaveCategoryInput): Promise<ExpenseCategory>;
  recurringExpenses(): Promise<readonly RecurringExpenseView[]>;
  saveRecurringExpense(input: SaveRecurringExpenseInput): Promise<RecurringExpenseView>;

  payProfiles(): Promise<readonly PayProfileView[]>;
  savePayProfile(input: SavePayProfileInput): Promise<PayProfileView>;
  /** What a run for `month` would pay today — nothing is saved or posted. */
  payrollPreview(input: PayrollPreviewInput): Promise<readonly PayslipView[]>;
  payRuns(): Promise<readonly PayRunSummary[]>;
  payRun(id: PayRunId): Promise<PayRunView>;
  /** Create (or recalculate) the draft run for a month. */
  preparePayRun(input: { month: string } & Idempotent): Promise<PayRunView>;
  addPayAdjustment(
    input: {
      runId: PayRunId;
      staffId: Id<"staff">;
      kind: PayAdjustmentKind;
      label: string;
      amountMinor: number;
    } & Idempotent,
  ): Promise<PayRunView>;
  removePayAdjustment(
    input: { runId: PayRunId; adjustmentId: PayAdjustmentId } & Idempotent,
  ): Promise<PayRunView>;
  /** Four-eyes approval; posts the accrual (one transaction per cost centre). */
  approvePayRun(input: { runId: PayRunId } & Idempotent): Promise<PayRunView>;
  /**
   * Bank CSV or WPS SIF with full bank details — audited; moves an approved run to exported. A
   * background job (row 20.14): answers the job at once; the finished job carries the file, which
   * only the caller can download and which is removed after a day.
   */
  exportPayRun(
    input: { runId: PayRunId; format: PayrollExportFormat } & Idempotent,
  ): Promise<QueuedJob>;
  /** After the bank confirms: posts the payment. */
  markPayRunPaid(input: { runId: PayRunId } & Idempotent): Promise<PayRunView>;

  financeOverview(input: FinanceOverviewInput): Promise<FinanceOverview>;
  /** Budget cells under the caller's scopes — one month ("YYYY-MM") or all (expenses.manage). */
  budgets(q?: { period?: string }): Promise<readonly BudgetView[]>;
  /** Set one branch × category × month budget; 0 clears it (expenses.manage at the branch). */
  saveBudget(input: SaveBudgetInput): Promise<BudgetView>;
  /**
   * The ledger journal CSV for a period (reports.finance or finance.manage; audited) — a
   * background job (row 20.14); the finished job carries the file.
   */
  exportLedgerJournal(input: LedgerExportInput): Promise<QueuedJob>;

  staffFile(staffId: Id<"staff">): Promise<StaffFile>;
  saveStaffDocument(input: SaveStaffDocumentInput): Promise<StaffDocumentView>;
  saveStaffExperience(input: SaveStaffExperienceInput): Promise<StaffExperienceView>;
  saveStaffBenefit(input: SaveStaffBenefitInput): Promise<StaffBenefitView>;
  saveStaffAchievement(input: SaveStaffAchievementInput): Promise<StaffAchievementView>;
  /** Archive (never delete); a second call is a no-op. */
  archiveStaffFileEntry(input: ArchiveStaffFileEntryInput): Promise<{ archived: boolean }>;
}
