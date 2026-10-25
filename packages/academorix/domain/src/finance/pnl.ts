import type { IsoDate } from "../ids";
import type { LedgerTransaction } from "../commerce/ledger";

/*
 * A P&L-style view straight off the double-entry ledger — nothing stored, nothing
 * re-derived from business records:
 *
 *   revenue   − credits to `revenue` + `breakage` (net of VAT and discounts; recognised on issue,
 *               or — for session lots under `revenue.recognition = consumption` — as units are
 *               used, with expired lots and wallet credit as breakage; spec 058 §6)
 *   refunds     debits to `refunds` (contra-revenue)
 *   expenses    debits to `expense:*` (net of reclaimable input VAT)
 *   payroll     debits to `payroll_expense` (gross pay)
 *   net       = revenue − refunds − expenses − payroll
 *
 * Grouped by cost centre (the transaction's `costCentre`, or `branchOf` for postings that
 * don't carry one — commerce's invoice postings) and by calendar month.
 */

export interface PnlFigures {
  revenueMinor: number;
  refundsMinor: number;
  expensesMinor: number;
  payrollMinor: number;
  netMinor: number;
}

export interface PnlReport {
  currency: string;
  from: IsoDate;
  to: IsoDate;
  total: PnlFigures;
  /** One row per cost centre seen; `branchId` null = couldn't be attributed. */
  branches: readonly ({ branchId: string | null } & PnlFigures)[];
  months: readonly ({ month: string } & PnlFigures)[];
  expensesByCategory: readonly { account: string; amountMinor: number }[];
}

const zero = (): PnlFigures => ({
  revenueMinor: 0,
  refundsMinor: 0,
  expensesMinor: 0,
  payrollMinor: 0,
  netMinor: 0,
});

function add(f: PnlFigures, account: string, amount: number): boolean {
  if (account === "revenue" || account === "breakage") f.revenueMinor -= amount;
  else if (account === "refunds") f.refundsMinor += amount;
  else if (account.startsWith("expense:")) f.expensesMinor += amount;
  else if (account === "payroll_expense") f.payrollMinor += amount;
  else return false;
  f.netMinor = f.revenueMinor - f.refundsMinor - f.expensesMinor - f.payrollMinor;
  return true;
}

export function profitAndLoss(
  txns: readonly LedgerTransaction[],
  opts: {
    from: IsoDate;
    to: IsoDate;
    currency: string;
    /** Branch for a posting without a `costCentre`; null = unattributed. */
    branchOf?: (t: LedgerTransaction) => string | null;
    /** Only this cost centre. */
    branchId?: string | null;
  },
): PnlReport {
  const total = zero();
  const branches = new Map<string | null, PnlFigures>();
  const months = new Map<string, PnlFigures>();
  const categories = new Map<string, number>();
  for (const t of txns) {
    const on = t.at.slice(0, 10);
    if (on < opts.from || on > opts.to) continue;
    const branch = t.costCentre ?? opts.branchOf?.(t) ?? null;
    if (opts.branchId && branch !== opts.branchId) continue;
    const month = on.slice(0, 7);
    for (const e of t.entries) {
      if (e.currency !== opts.currency) continue;
      if (!add(total, e.account, e.amountMinor)) continue;
      if (!branches.has(branch)) branches.set(branch, zero());
      add(branches.get(branch)!, e.account, e.amountMinor);
      if (!months.has(month)) months.set(month, zero());
      add(months.get(month)!, e.account, e.amountMinor);
      if (e.account.startsWith("expense:"))
        categories.set(e.account, (categories.get(e.account) ?? 0) + e.amountMinor);
    }
  }
  return {
    currency: opts.currency,
    from: opts.from,
    to: opts.to,
    total,
    branches: [...branches.entries()]
      .map(([branchId, f]) => ({ branchId, ...f }))
      .sort((a, b) => (a.branchId ?? "~").localeCompare(b.branchId ?? "~")),
    months: [...months.entries()]
      .map(([month, f]) => ({ month, ...f }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    expensesByCategory: [...categories.entries()]
      .map(([account, amountMinor]) => ({ account, amountMinor }))
      .sort((a, b) => b.amountMinor - a.amountMinor),
  };
}
