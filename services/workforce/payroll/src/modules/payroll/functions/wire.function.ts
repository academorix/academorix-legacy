/*
 * Wire shapes for payroll (ACA-2800): the pay profile, payslip and pay-run views, copied field for
 * field from finance's wire.function.ts (the public `FinanceApi` shapes in @academorix/api, pinned
 * by services/platform/service-kit/contracts-finance.test.ts). Bank details are masked in every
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

export interface StaffPayslipWire {
  runId: string;
  number: string;
  period: PeriodWire;
  status: string;
  gross: MoneyWire;
  deductions: MoneyWire;
  net: MoneyWire;
}

/** A member's pay for finance's staff file (`GET /internal/payroll/staff/:staffId/pay`). */
export interface StaffPayWire {
  /** The pay profile's name, user and currency, or null when the member has no profile here. */
  profile: { userId: string | null; displayName: string; currency: string } | null;
  /** The masked compensation, only for a caller with payroll.view. */
  compensation: PayProfileViewWire | null;
  /** The member's payslips from every run, only for a caller with payroll.view. */
  payslips: StaffPayslipWire[];
}
