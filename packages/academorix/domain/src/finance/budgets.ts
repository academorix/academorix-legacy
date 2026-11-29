import type { IsoDate } from "../core/ids";

/*
 * Budgets (row 2.60b): an amount per branch × expense category × calendar month, compared
 * with what the ledger actually booked to that category (`expense:<code>`, net of reclaimable
 * VAT — the P&L's `expensesByCategory`). A budget counts toward a period when its month falls
 * inside it; a partly-covered month counts in full.
 */

/** "2026-10". */
export const BUDGET_PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

export interface BudgetAmount {
  /** Ledger account of the category: `expense:<code>`. */
  account: string;
  /** "YYYY-MM". */
  period: string;
  amountMinor: number;
}

export interface BudgetLine {
  account: string;
  budgetMinor: number;
  actualMinor: number;
  /** actual − budget; positive = over budget. */
  varianceMinor: number;
  over: boolean;
}

/** One line per budgeted category in the period, most over budget first. */
export function budgetVsActual(
  budgets: readonly BudgetAmount[],
  actuals: readonly { account: string; amountMinor: number }[],
  period: { from: IsoDate; to: IsoDate },
): BudgetLine[] {
  const first = period.from.slice(0, 7);
  const last = period.to.slice(0, 7);
  const budgeted = new Map<string, number>();
  for (const b of budgets)
    if (b.period >= first && b.period <= last)
      budgeted.set(b.account, (budgeted.get(b.account) ?? 0) + b.amountMinor);
  const actual = new Map(actuals.map((x) => [x.account, x.amountMinor]));
  return [...budgeted.entries()]
    .map(([account, budgetMinor]) => {
      const actualMinor = actual.get(account) ?? 0;
      const varianceMinor = actualMinor - budgetMinor;
      return { account, budgetMinor, actualMinor, varianceMinor, over: varianceMinor > 0 };
    })
    .sort((a, b) => b.varianceMinor - a.varianceMinor || a.account.localeCompare(b.account));
}
