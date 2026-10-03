import type { FileRef } from "@academorix/domain";

/*
 * Wire shapes for finance — field for field the @academorix/api `FinanceApi` results
 * (packages/api/src/finance.ts), with branded ids and literal unions widened to strings.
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
