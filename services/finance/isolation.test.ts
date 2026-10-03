import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { finance } from "~encore/clients";

import { makeWorld, type World } from "../commerce/test-world";
import { idem } from "../lib/testing";
import { ExpenseRow, RecurringRow } from "./entities";
import { getOrm } from "./orm";

describe("finance isolation", () => {
  let A: World;
  let B: World;
  let expenseA: string;
  let recurringA: string;
  let catA: string;
  let venA: string;

  beforeAll(async () => {
    A = await makeWorld("fa");
    B = await makeWorld("fb");
    const cat = (
      await finance.saveCategory(
        { idempotencyKey: idem(), code: "rent", name: "Rent", vatReclaimable: true },
        { authData: A.owner },
      )
    ).id;
    const ven = (
      await finance.saveVendor(
        { idempotencyKey: idem(), name: "Landlord", taxNumber: null },
        { authData: A.owner },
      )
    ).id;
    catA = cat;
    venA = ven;
    recurringA = (
      await finance.saveRecurringExpense(
        {
          idempotencyKey: idem(),
          branchScopeId: A.dubai.id,
          categoryId: cat,
          payee: { kind: "vendor", vendorId: ven },
          description: "Rent",
          totalMinor: 5_000,
          vatRateBps: 0,
          cadence: "monthly",
          startsOn: new Date().toISOString().slice(0, 10),
          endsOn: null,
        },
        { authData: A.owner },
      )
    ).id;
    expenseA = (
      await finance.submitExpense(
        {
          idempotencyKey: idem(),
          branchScopeId: A.dubai.id,
          categoryId: cat,
          payee: { kind: "vendor", vendorId: ven },
          description: "Rent",
          incurredOn: new Date().toISOString().slice(0, 10),
          totalMinor: 5_000,
          currency: "AED",
          vatRateBps: 0,
          receipt: null,
          taxInvoice: false,
        },
        { authData: A.finance },
      )
    ).id;
  });

  it("list: B sees none of A's expenses", async () => {
    expect(
      (await finance.expenses({}, { authData: B.owner })).expenses.map((e) => e.id),
    ).not.toContain(expenseA);
  });

  it("list: B sees none of A's recurring templates (or the expenses they raised)", async () => {
    expect(
      (await finance.recurringExpenses({ authData: B.owner })).items.map((r) => r.id),
    ).not.toContain(recurringA);
    expect(
      (await finance.expenses({}, { authData: B.owner })).expenses.some(
        (e) => e.recurringId === recurringA,
      ),
    ).toBe(false);
  });

  it("update: B editing A's recurring template is not_found (or names A's category)", async () => {
    await expect(
      finance.saveRecurringExpense(
        {
          idempotencyKey: idem(),
          id: recurringA,
          branchScopeId: B.dubai.id,
          categoryId: catA,
          payee: { kind: "vendor", vendorId: venA },
          description: "Hijack",
          totalMinor: 1,
          vatRateBps: 0,
          cadence: "monthly",
          startsOn: new Date().toISOString().slice(0, 10),
          endsOn: null,
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/not_found|invalid_argument/) });
  });

  it("get: B reading A's expense is not_found", async () => {
    await expect(finance.expense({ id: expenseA }, { authData: B.owner })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("update / delete (decide, pay): B acting on A's expense is not_found", async () => {
    expect(
      (
        await finance.decideExpenses(
          { idempotencyKey: idem(), ids: [expenseA], approve: true },
          { authData: B.owner },
        )
      ).failed[0]?.message,
    ).toMatch(/not found/);
    expect(
      (
        await finance.payExpenses(
          { idempotencyKey: idem(), ids: [expenseA] },
          { authData: B.owner },
        )
      ).failed[0]?.message,
    ).toMatch(/not found/);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM expenses`),
    );
    expect(n[0]!.n).toBe("0");
    const r = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM recurring_expenses`),
    );
    expect(r[0]!.n).toBe("0");
    expect(
      await withTenant(orm, A.owner, (em) =>
        em.count(RecurringRow, {}, { filters: { scope: false } }),
      ),
    ).toBeGreaterThan(0);
    expect(
      await withTenant(orm, A.owner, (em) =>
        em.count(ExpenseRow, {}, { filters: { scope: false } }),
      ),
    ).toBeGreaterThan(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(ExpenseRow, {})).rejects.toThrow(/tenant/);
  });
});
