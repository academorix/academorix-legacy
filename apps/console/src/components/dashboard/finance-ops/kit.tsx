import type { ExpenseStatus, FinanceOpsPermission, PayRunStatus } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { CircleCheck, CircleInfo, CircleXmark, Clock, CreditCard } from "@gravity-ui/icons";
import { useCallback } from "react";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";

import { Pill } from "../commerce/kit";

/*
 * Finance-ops shared bits: permission gating from the console role (iam — hiding only,
 * the server decides every write), status pills (icon + word, never colour alone) and a
 * local file download for payroll exports (a Blob; nothing leaves the browser).
 */

export interface FinanceAllowed {
  can: boolean;
  reason: string;
}

type Translate = ReturnType<typeof useT>;

/** The "Your role can't …" sentence for each gated permission. */
const DENIED = {
  "expenses.view": "console.finance.ops.denied.expensesView",
  "expenses.submit": "console.finance.ops.denied.expensesSubmit",
  "expenses.approve": "console.finance.ops.denied.expensesApprove",
  "expenses.approve_large": "console.finance.ops.denied.expensesApproveLarge",
  "expenses.pay": "console.finance.ops.denied.expensesPay",
  "expenses.manage": "console.finance.ops.denied.expensesManage",
  "payroll.view": "console.finance.ops.denied.payrollView",
  "payroll.prepare": "console.finance.ops.denied.payrollPrepare",
  "payroll.approve": "console.finance.ops.denied.payrollApprove",
  "payroll.export": "console.finance.ops.denied.payrollExport",
  "payroll.manage": "console.finance.ops.denied.payrollManage",
  "finance.manage": "console.finance.ops.denied.financeManage",
} as const satisfies Record<FinanceOpsPermission | "finance.manage", string>;

export function useFinanceCan(p: FinanceOpsPermission | "finance.manage"): FinanceAllowed {
  const { me } = useConsoleSession();
  const t = useT();
  const can = roleCan(me?.consoleRole ?? null, p);
  return { can, reason: can ? "" : t(DENIED[p]) };
}

type PillStyle = Omit<Parameters<typeof Pill>[0], "label">;

const EXPENSE_STATUS_STYLE: Record<ExpenseStatus, PillStyle> = {
  submitted: { tone: "warning", icon: Clock },
  approved: { tone: "accent", icon: CircleCheck },
  rejected: { tone: "danger", icon: CircleXmark },
  paid: { tone: "success", icon: CreditCard },
};
const EXPENSE_STATUS_KEY = {
  submitted: "console.finance.ops.expenseStatus.submitted",
  approved: "console.finance.ops.expenseStatus.approved",
  rejected: "console.finance.ops.expenseStatus.rejected",
  paid: "console.finance.ops.expenseStatus.paid",
} as const satisfies Record<ExpenseStatus, string>;

/** The expense status word ("Awaiting approval", "Approved · unpaid" …). */
export const expenseStatusLabel = (t: Translate, status: ExpenseStatus) =>
  t(EXPENSE_STATUS_KEY[status]);

export const ExpenseStatusPill = ({ status }: { status: ExpenseStatus }) => {
  const t = useT();
  return <Pill {...EXPENSE_STATUS_STYLE[status]} label={expenseStatusLabel(t, status)} />;
};

const PAY_RUN_STATUS_STYLE: Record<PayRunStatus, PillStyle> = {
  draft: { tone: "default", icon: CircleInfo },
  approved: { tone: "accent", icon: CircleCheck },
  exported: { tone: "warning", icon: Clock },
  paid: { tone: "success", icon: CreditCard },
};
const PAY_RUN_STATUS_KEY = {
  draft: "console.finance.ops.payRunStatus.draft",
  approved: "console.finance.ops.payRunStatus.approved",
  exported: "console.finance.ops.payRunStatus.exported",
  paid: "console.finance.ops.payRunStatus.paid",
} as const satisfies Record<PayRunStatus, string>;

/** The pay-run status word ("Draft", "Sent to bank" …). */
export const payRunStatusLabel = (t: Translate, status: PayRunStatus) =>
  t(PAY_RUN_STATUS_KEY[status]);

export const PayRunStatusPill = ({ status }: { status: PayRunStatus }) => {
  const t = useT();
  return <Pill {...PAY_RUN_STATUS_STYLE[status]} label={payRunStatusLabel(t, status)} />;
};

/** `monthLabel` in the console's display locale ("September 2026", "сентябрь 2026 г."). */
export function useMonthLabel() {
  const { formatLocale } = useI18n();
  return useCallback((yyyyMm: string) => monthLabel(yyyyMm, formatLocale), [formatLocale]);
}

export const percentBps = (bps: number) =>
  `${(bps / 100).toLocaleString("en", { maximumFractionDigits: 2 })}%`;

/** Save generated text as a file (payroll exports are built locally; no network). */
export function downloadText(filename: string, content: string, contentType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${contentType};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** "2026-09" for today, and the n previous months. */
export function recentMonths(n: number, from = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - i, 1));
    return d.toISOString().slice(0, 7);
  });
}

export const monthLabel = (yyyyMm: string, locale = "en") =>
  new Date(`${yyyyMm}-01T00:00:00Z`).toLocaleDateString(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
