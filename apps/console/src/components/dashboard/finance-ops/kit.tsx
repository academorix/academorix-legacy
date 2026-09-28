import type { ExpenseStatus, FinanceOpsPermission, PayRunStatus } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { CircleCheck, CircleInfo, CircleXmark, Clock, CreditCard } from "@gravity-ui/icons";

import { useConsoleSession } from "@/lib/console-session";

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

const VERB: Record<FinanceOpsPermission | "finance.manage", string> = {
  "expenses.view": "see expenses",
  "expenses.submit": "submit expenses",
  "expenses.approve": "approve expenses",
  "expenses.approve_large": "approve expenses over the threshold",
  "expenses.pay": "pay expenses",
  "expenses.manage": "manage vendors, categories and recurring expenses",
  "payroll.view": "see payroll",
  "payroll.prepare": "prepare payroll",
  "payroll.approve": "approve payroll",
  "payroll.export": "export payroll files",
  "payroll.manage": "manage pay profiles",
  "finance.manage": "see finance reports",
};

export function useFinanceCan(p: FinanceOpsPermission | "finance.manage"): FinanceAllowed {
  const { me } = useConsoleSession();
  const can = roleCan(me?.consoleRole ?? null, p);
  return { can, reason: can ? "" : `Your role can't ${VERB[p]}.` };
}

export const EXPENSE_STATUS: Record<ExpenseStatus, Parameters<typeof Pill>[0]> = {
  submitted: { tone: "warning", icon: Clock, label: "Awaiting approval" },
  approved: { tone: "accent", icon: CircleCheck, label: "Approved · unpaid" },
  rejected: { tone: "danger", icon: CircleXmark, label: "Rejected" },
  paid: { tone: "success", icon: CreditCard, label: "Paid" },
};
export const ExpenseStatusPill = ({ status }: { status: ExpenseStatus }) => (
  <Pill {...EXPENSE_STATUS[status]} />
);

export const PAY_RUN_STATUS: Record<PayRunStatus, Parameters<typeof Pill>[0]> = {
  draft: { tone: "default", icon: CircleInfo, label: "Draft" },
  approved: { tone: "accent", icon: CircleCheck, label: "Approved" },
  exported: { tone: "warning", icon: Clock, label: "Sent to bank" },
  paid: { tone: "success", icon: CreditCard, label: "Paid" },
};
export const PayRunStatusPill = ({ status }: { status: PayRunStatus }) => (
  <Pill {...PAY_RUN_STATUS[status]} />
);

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

export const monthLabel = (yyyyMm: string) =>
  new Date(`${yyyyMm}-01T00:00:00Z`).toLocaleDateString("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
