import { BUDGET_PERIOD, expenseAccount } from "@academorix/domain";
import { fromPublicId, newPublicId, withScope } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { tenancy } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { BudgetRow, CategoryRow, type Budget } from "../../../database/entities/entities";
import { gate } from "../../finance/functions/gate.function";
import { writeOp } from "../../finance/actions/op.action";
import { getOrm } from "../../../database/orm";
import { loadDirectory } from "../../finance/services/present.service";

/*
 * Budgets (row 2.60b): an amount per branch × expense category × calendar month. One cell per
 * branch × category × month — saving the same cell again edits it; 0 clears it. The finance
 * overview compares them with the ledger's actuals (`budgetVsActual`). `expenses.manage`.
 */

export interface BudgetWire {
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

const view = (b: Budget): BudgetWire => ({
  id: b.id,
  branchScopeId: b.scopeId,
  categoryId: b.categoryId,
  account: expenseAccount(b.categoryCode),
  period: b.period,
  amountMinor: b.amountMinor,
  currency: b.currency,
});

/** `GET /finance/budgets?period` — the budgets under the caller's scopes, one month or all. */
export const budgets = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/finance/budgets" },
  async (req: { period?: Query<"period"> }): Promise<{ items: BudgetWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      requirePermission(a, "expenses.manage", null);
      if (req.period && !BUDGET_PERIOD.test(req.period))
        throw coded.invalidArgument(
          "finance_period_is_month_yyyy_mm",
          "Period is a month (YYYY-MM)",
        );
      const rows = await withScope(await getOrm(), a, (em) =>
        em.find(BudgetRow, req.period ? { period: req.period } : {}, {
          orderBy: { period: "asc", categoryCode: "asc", id: "asc" },
        }),
      );
      return { items: rows.map(view) };
    }),
);

interface SaveBudgetRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  branchScopeId: string;
  categoryId: string;
  period: string;
  amountMinor: number;
}

/** `POST /finance/budgets` — set one branch × category × month cell (expenses.manage there). */
export const saveBudget = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/finance/budgets" },
  async (req: SaveBudgetRequest): Promise<BudgetWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("financeOps", a.tenantID);
      requirePermission(a, "expenses.manage", null);
      fromPublicId("expenseCategory", req.categoryId);
      if (!BUDGET_PERIOD.test(req.period))
        throw coded.invalidArgument(
          "finance_period_is_month_yyyy_mm",
          "Period is a month (YYYY-MM)",
        );
      if (!Number.isSafeInteger(req.amountMinor) || req.amountMinor < 0)
        throw coded.invalidArgument(
          "finance_amount_must_be_whole_number",
          "Amount must be a whole number of minor units, 0 or more",
        );
      const scope = await tenancy.resolveScope({ scopeId: req.branchScopeId });
      if (scope.type !== "branch")
        throw coded.invalidArgument(
          "finance_budgets_are_set_per_branch",
          "Budgets are set per branch",
        );
      requirePermission(a, "expenses.manage", scope.path);
      const d = await loadDirectory();
      return writeOp(a, { op: "saveBudget", key: req.idempotencyKey, request: req }, async (tx) => {
        const cat = await tx.em.findOne(CategoryRow, { id: req.categoryId as never });
        if (!cat) throw coded.invalidArgument("finance_unknown_category", "Unknown category");
        // One cell per branch × category × month: serialise concurrent first saves.
        await tx.em.execute("SELECT pg_advisory_xact_lock(hashtext(?))", [
          `budget:${scope.id}:${cat.id}:${req.period}`,
        ]);
        const existing = await tx.em.findOne(
          BudgetRow,
          { scopeId: scope.id as never, categoryId: cat.id, period: req.period },
          { filters: { scope: false } },
        );
        const before = existing?.amountMinor;
        const b =
          existing ??
          tx.em.create(BudgetRow, {
            id: `bud_${newPublicId("expense").slice(4)}`,
            tenantId: a.tenantID as never,
            scopeId: scope.id as never,
            scopePath: scope.path,
            categoryId: cat.id,
            categoryCode: cat.code,
            period: req.period,
            currency: d.currency,
            amountMinor: req.amountMinor,
            updatedBy: a.userID as never,
            updatedAt: tx.now,
          });
        Object.assign(b, {
          categoryCode: cat.code,
          amountMinor: req.amountMinor,
          updatedBy: a.userID,
          updatedAt: tx.now,
        });
        await tx.audit({
          action: "settings.updated",
          scopePath: b.scopePath,
          target: { type: "budget", id: b.id, label: `Budget ${cat.name} ${req.period}` },
          changes: [{ field: "amountMinor", before, after: b.amountMinor, class: "internal" }],
        });
        await tx.em.flush();
        return view(b);
      });
    }),
);
