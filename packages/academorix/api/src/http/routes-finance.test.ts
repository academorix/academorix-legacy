import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "./routes";
import { FINANCE_ROUTES } from "./routes-finance";

const BUDGET = {
  id: "bud_1",
  branchScopeId: "scp_branch",
  categoryId: "exc_rent",
  account: "expense:rent",
  period: "2026-10",
  amountMinor: 500_000,
  currency: "AED",
};

function ctx() {
  const budgets = vi.fn(async () => ({ items: [BUDGET] }));
  const saveBudget = vi.fn(async () => BUDGET);
  const exportLedgerJournal = vi.fn(async () => ({
    filename: "ledger-2026-10-01-to-2026-10-31.csv",
    contentType: "text/csv",
    content: "date,transaction\n",
  }));
  const c = {
    enc: { finance: { budgets, saveBudget, exportLedgerJournal } },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, budgets, saveBudget, exportLedgerJournal };
}

describe("finance budget + ledger routes (row 2.60)", () => {
  it("budgets: GET /finance/budgets returns the items, period only when given", async () => {
    const { c, budgets } = ctx();
    const all = await FINANCE_ROUTES.budgets!.impl(c)();
    expect(budgets).toHaveBeenLastCalledWith({});
    expect(all).toEqual([BUDGET]);
    await FINANCE_ROUTES.budgets!.impl(c)({ period: "2026-10" });
    expect(budgets).toHaveBeenLastCalledWith({ period: "2026-10" });
  });

  it("saveBudget: forwards the cell and the idempotency key, amount in minor units", async () => {
    const { c, saveBudget } = ctx();
    const input = {
      idempotencyKey: "k1",
      branchScopeId: "scp_branch",
      categoryId: "exc_rent",
      period: "2026-10",
      amountMinor: 500_000,
    };
    const r = await FINANCE_ROUTES.saveBudget!.impl(c)(input);
    expect(saveBudget).toHaveBeenCalledWith(input);
    expect(r.amountMinor).toBe(500_000);
  });

  it("exportLedgerJournal: asks for the period as CSV and returns the file", async () => {
    const { c, exportLedgerJournal } = ctx();
    const f = await FINANCE_ROUTES.exportLedgerJournal!.impl(c)({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(exportLedgerJournal).toHaveBeenCalledWith({
      from: "2026-10-01",
      to: "2026-10-31",
      format: "csv",
    });
    expect(f.contentType).toBe("text/csv");
  });
});
