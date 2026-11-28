import type { FileRef } from "@academorix/domain";

/*
 * Wire shapes for finance — field for field the @academorix/api `FinanceApi` results
 * (packages/academorix/api/src/finance.ts), with branded ids and literal unions widened to strings.
 * `services/lib/contracts-finance.test.ts` pins the fit. Bank details are masked in every
 * shape here; the full values only ever leave in `PayrollExportFileWire.content`.
 */

export interface MoneyWire {
  amountMinor: number;
  currency: string;
}

export interface FinanceRefWire {
  id: string;
  name: string;
}

export type PayeeWire =
  | { kind: "vendor"; vendorId: string; name: string }
  | { kind: "staff"; staffId: string; name: string };

export type PayeeInputWire =
  | { kind: "vendor"; vendorId: string }
  | { kind: "staff"; staffId: string };

export interface ExpenseCategoryWire {
  id: string;
  name: string;
  code: string;
  vatReclaimable: boolean;
  archived: boolean;
}

export interface VendorViewWire {
  id: string;
  name: string;
  taxNumber: string | null;
  defaultCategoryId: string | null;
  archived: boolean;
  /** Approved-but-unpaid total (the payable balance on the ledger). */
  owed: MoneyWire;
  /** Papers (`finance_document` files); open with `GET /files/:fileId/download`. */
  documentFileIds: string[];
}

export interface ExpenseViewWire {
  id: string;
  number: string;
  branch: FinanceRefWire;
  category: FinanceRefWire & { code: string };
  payee: PayeeWire;
  description: string;
  incurredOn: string;
  net: MoneyWire;
  vat: MoneyWire;
  vatRateBps: number;
  vatReclaimable: boolean;
  vatReclaimReason: string;
  total: MoneyWire;
  receipt: FileRef | null;
  status: string;
  submittedByName: string;
  /** The submitter's public user id (`usr_…`): who raised the claim, never matched by name; with `mine`, a screen can tell the caller's own claims apart. */
  submittedById: string;
  /** True when the caller submitted this claim (the server's answer, ACA-763: the screen never compares ids itself). */
  mine: boolean;
  submittedAt: string;
  decidedByName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  paidAt: string | null;
  recurringId: string | null;
  overThreshold: boolean;
  can: { decide: boolean; pay: boolean; blocker: string | null };
}

export interface RecurringExpenseViewWire {
  id: string;
  branch: FinanceRefWire;
  category: FinanceRefWire;
  payee: PayeeWire;
  description: string;
  total: MoneyWire;
  vatRateBps: number;
  cadence: string;
  startsOn: string;
  endsOn: string | null;
  nextOn: string | null;
  generated: number;
  active: boolean;
  /** The contract / lease (`finance_document` files). */
  documentFileIds: string[];
}

export interface FinanceSetupWire {
  currency: string;
  branches: FinanceRefWire[];
  categories: ExpenseCategoryWire[];
  vendors: VendorViewWire[];
  staff: FinanceRefWire[];
  policy: { approvalThresholdMinor: number; receiptRequiredOverMinor: number };
  vatRates: { id: string; label: string; bps: number }[];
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

// --- payroll ----------------------------------------------------------------------------------------

export interface MaskedBankWire {
  bankName: string;
  accountName: string;
  /** "AE07 •••• 3456" — the full IBAN is never returned. */
  ibanMasked: string;
  routingCode: string | null;
}

export interface StaffRefWire extends FinanceRefWire {
  title: string;
}

export interface PayProfileViewWire {
  id: string;
  staff: StaffRefWire;
  branch: FinanceRefWire;
  currency: string;
  models: string[];
  startsOn: string;
  endsOn: string | null;
  salaryMonthly: MoneyWire;
  allowances: { label: string; monthlyMinor: number }[];
  perSession: MoneyWire;
  perMatch: MoneyWire | null;
  assistantRateBps: number;
  commissionBps: number;
  /** ACA-1346: per approved hour; zero when not paid by the hour (always sent; optional until the client contract reads it). */
  hourlyRate?: MoneyWire;
  bank: MaskedBankWire | null;
  /** "•••• 0050" or null. */
  wpsPersonIdMasked: string | null;
  active: boolean;
}

export interface PeriodWire {
  start: string;
  end: string;
}

export interface PayslipLineWire {
  kind: string;
  label: string;
  quantity: number | null;
  rateMinor: number | null;
  amountMinor: number;
  refs: string[];
}

export interface PayAdjustmentViewWire {
  id: string;
  staffId: string;
  kind: string;
  label: string;
  amount: MoneyWire;
  addedByName: string;
  addedAt: string;
}

export interface PayslipViewWire {
  staff: StaffRefWire;
  branch: FinanceRefWire;
  period: PeriodWire;
  currency: string;
  lines: PayslipLineWire[];
  gross: MoneyWire;
  deductions: MoneyWire;
  net: MoneyWire;
  fixed: MoneyWire;
  variable: MoneyWire;
  unconfirmedSessions: number;
  warnings: string[];
  bank: MaskedBankWire | null;
  adjustments: PayAdjustmentViewWire[];
  costSplit: PayslipCostShareWire[];
}

export interface PayslipCostShareWire {
  branch: FinanceRefWire;
  ratio: number;
  gross: MoneyWire;
  net: MoneyWire;
}

export interface PayRunBranchCostWire {
  branch: FinanceRefWire;
  headcount: number;
  gross: MoneyWire;
  net: MoneyWire;
}

export interface PayRunSummaryWire {
  id: string;
  number: string;
  period: PeriodWire;
  status: string;
  headcount: number;
  gross: MoneyWire;
  deductions: MoneyWire;
  net: MoneyWire;
  preparedByName: string;
  approvedByName: string | null;
  paidAt: string | null;
  warnings: number;
}

export interface PayRunViewWire extends PayRunSummaryWire {
  payslips: PayslipViewWire[];
  preparedAt: string;
  approvedAt: string | null;
  exportedAt: string | null;
  exportedByName: string | null;
  can: {
    approve: boolean;
    export: boolean;
    markPaid: boolean;
    edit: boolean;
    blocker: string | null;
  };
  /** Why the WPS file can't be produced yet (empty = ready). */
  wpsProblems: string[];
  branchCosts: PayRunBranchCostWire[];
}

export interface PayrollExportFileWire {
  filename: string;
  contentType: string;
  content: string;
}

export interface BulkResultWire {
  ok: string[];
  failed: { id: string; message: string }[];
}

// --- the staff file (Staff 360 / Coach 360) ------------------------------------------------------

export interface StaffDocumentWire {
  id: string;
  kind: string;
  title: string;
  /** Last 4 characters only — the full number is never stored. */
  numberLast4: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  /** valid · expiring (within 60 days) · expired · none (no date). */
  status: string;
  file: { id: string; name: string; mime: string } | null;
  updatedAt: string;
}

export interface StaffExperienceWire {
  id: string;
  organisation: string;
  role: string;
  startsOn: string;
  endsOn: string | null;
  summary: string;
}

export interface StaffBenefitWire {
  id: string;
  kind: string;
  provider: string;
  annual: MoneyWire | null;
  quantity: number | null;
  renewsOn: string | null;
  status: string;
  notes: string;
}

export interface StaffAchievementWire {
  id: string;
  kind: string;
  title: string;
  achievedOn: string;
  details: string;
  teamId: string | null;
}

export interface StaffPayslipWire {
  runId: string;
  number: string;
  period: PeriodWire;
  status: string;
  gross: MoneyWire;
  deductions: MoneyWire;
  net: MoneyWire;
}

export interface StaffExpiryWire {
  /** document · benefit */
  source: string;
  id: string;
  label: string;
  date: string;
  status: string;
}

export interface StaffFileWire {
  staffId: string;
  name: string;
  title: string;
  currency: string;
  /** What the caller may see and change (server-decided). */
  can: {
    viewPay: boolean;
    viewExpenses: boolean;
    manageRecords: boolean;
    editCareer: boolean;
  };
  documents: StaffDocumentWire[];
  experience: StaffExperienceWire[];
  benefits: StaffBenefitWire[];
  achievements: StaffAchievementWire[];
  /** The pay profile (masked bank) — null without payroll.view or before one exists. */
  compensation: PayProfileViewWire | null;
  /** Newest first. */
  payslips: StaffPayslipWire[];
  /** Paid to the staff member or submitted by them (expenses.view). */
  expenses: ExpenseViewWire[];
  /** Documents and benefits with a date, soonest first. */
  expiries: StaffExpiryWire[];
}
