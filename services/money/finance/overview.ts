import {
  budgetVsActual,
  expenseAccount,
  isWithin,
  ledgerTransactionOf,
  profitAndLoss,
  trialBalance,
  type LedgerTransaction,
} from "@academorix/domain";
import { withScope } from "@academorix/db";
import { api, APIError, type Query } from "encore.dev/api";
import { commerce, tenancy } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { BudgetRow, ExpenseRow } from "./entities";
import { getOrm } from "./orm";
import type { PnlFiguresWire } from "./api";

/*
 * `GET /finance/overview` — Finance › Overview (`financeOverview`): the P&L for a period from the
 * ONE ledger (commerce, read through its internal API — never its database), per branch, with
 * the ledger's health (trial balance nets to zero), what the academy owes (vendor / staff
 * payables, net wages), the input VAT it can reclaim and the deferred revenue it still owes in
 * sessions (spec 058 §6), plus finance's own queue counts.
 * Branch names come from tenancy's context (the caller's visible tree). `finance.manage`.
 *
 * A posting's cost centre is a scope path (an invoice's scope, an expense's branch); the report
 * attributes it to the nearest branch at or above that path, so rows are keyed by branch id.
 */

interface MoneyWire {
  amountMinor: number;
  currency: string;
}

export interface FinanceOverviewWire {
  report: {
    currency: string;
    from: string;
    to: string;
    total: PnlFiguresWire;
    branches: (PnlFiguresWire & { branchId: string | null })[];
    months: (PnlFiguresWire & { month: string })[];
    expensesByCategory: { account: string; amountMinor: number }[];
  };
  branchNames: Record<string, string>;
  ledgerBalanced: boolean;
  transactions: number;
  payables: MoneyWire;
  wagesPayable: MoneyWire;
  vatInput: MoneyWire;
  /** Paid-for sessions not yet used — the unused-credit liability (spec 058 §6). */
  deferredRevenue: MoneyWire;
  pendingApproval: number;
  awaitingPayment: number;
  /** Budget vs actual per budgeted expense category for the period (row 2.60b). */
  budgets: {
    account: string;
    budgetMinor: number;
    actualMinor: number;
    varianceMinor: number;
    over: boolean;
  }[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const financeOverview = api(
  { expose: true, auth: true, method: "GET", path: "/finance/overview" },
  async (req: {
    from: Query<"from">;
    to: Query<"to">;
    branchId?: Query<"branchId">;
  }): Promise<FinanceOverviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "finance.manage", null);
      if (!DAY.test(req.from) || !DAY.test(req.to) || req.from > req.to)
        throw APIError.invalidArgument("Pick a valid period");
      const [ctx, ledger] = await Promise.all([
        tenancy.context(),
        commerce.ledgerTransactions({ from: null, to: null }),
      ]);
      const currency = ctx.tenant.reportingCurrency;
      const branches = ctx.scopes
        .filter((s) => s.type === "branch" && s.status !== "archived")
        .sort((x, y) => y.path.length - x.path.length);
      const branchOfPath = (path: string | null) =>
        path ? (branches.find((b) => isWithin(path, b.path))?.id ?? null) : null;
      // Cost centres become branch ids; the whole ledger feeds the balance check.
      const txns: LedgerTransaction[] = ledger.transactions.map((t) => ({
        ...ledgerTransactionOf(t),
        costCentre: branchOfPath(t.costCentre),
      }));
      const r = profitAndLoss(txns, {
        from: req.from,
        to: req.to,
        currency,
        branchId: req.branchId ?? null,
      });
      const tb = trialBalance(txns, currency);
      const sumWhere = (pred: (account: string) => boolean) =>
        [...tb.entries()].filter(([acc]) => pred(acc)).reduce((s, [, v]) => s + v, 0);
      const counts = await withScope(await getOrm(), a, async (em) => ({
        pendingApproval: await em.count(ExpenseRow, { status: "submitted" }),
        awaitingPayment: await em.count(ExpenseRow, { status: "approved" }),
        budgetRows: await em.find(BudgetRow, {
          period: { $gte: req.from.slice(0, 7), $lte: req.to.slice(0, 7) },
        }),
      }));
      const { budgetRows, ...queue } = counts;
      return {
        report: {
          ...r,
          branches: [...r.branches],
          months: [...r.months],
          expensesByCategory: [...r.expensesByCategory],
        },
        branchNames: Object.fromEntries(branches.map((b) => [b.id, b.name])),
        ledgerBalanced: [...trialBalance(txns).values()].reduce((s, v) => s + v, 0) === 0,
        transactions: txns.length,
        payables: { amountMinor: -sumWhere((acc) => acc.startsWith("payable:")), currency },
        wagesPayable: {
          amountMinor: -sumWhere((acc) => acc.startsWith("wages_payable:")),
          currency,
        },
        vatInput: { amountMinor: sumWhere((acc) => acc === "vat_input"), currency },
        deferredRevenue: {
          amountMinor: -sumWhere((acc) => acc === "deferred_revenue"),
          currency,
        },
        ...queue,
        budgets: budgetVsActual(
          budgetRows
            .filter((b) => !req.branchId || branchOfPath(b.scopePath) === req.branchId)
            .map((b) => ({
              account: expenseAccount(b.categoryCode),
              period: b.period,
              amountMinor: b.amountMinor,
            })),
          r.expensesByCategory,
          req,
        ),
      };
    }),
);
