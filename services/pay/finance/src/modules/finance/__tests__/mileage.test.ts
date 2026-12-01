import { newPublicId, withTenant } from "@academorix/db";
import { stableCodeIn } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { config, finance, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { gateTestOperator, idem } from "../../../../../../platform/service-kit/testing";
import { makeWorld, type World } from "../../../../../commerce/src/__tests__/test-world";
import { ExpenseMileageRow, ExpenseRow } from "../../../database/entities/entities";
import { moneyGate } from "../functions/gate.function";
import { MILEAGE_FLAG } from "../functions/mileage";
import { getOrm } from "../../../database/orm";

/*
 * ACA-1507, mileage claims (HIGH: money, auth). Threat model: a claimant inflating the amount, a
 * claim for someone else, a claimant approving their own claim, a replayed request, another academy
 * reading a claim, a submitter reading another person's claim, the module or the flag off, an amount
 * that is not integer minor units.
 *
 * Pinned: off (the money gate, then the flag) refuses every endpoint and stores nothing; no claim
 * until the academy set a rate and a category; the amount is the server's (distance x rate, integer
 * minor units, half up); a claim is always the caller's own staff record, even for a manager; four-
 * eyes still holds (the claimant cannot approve it); a replay stores one expense and one journey;
 * a submitter reads only their own claims; another academy reads nothing.
 */

interface Outcome {
  status: string;
  code: string | undefined;
}
const outcome = async (p: Promise<unknown>): Promise<Outcome> => {
  try {
    await p;
    return { status: "ok", code: undefined };
  } catch (e) {
    const status =
      e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);
    const details = e instanceof Error && "details" in e ? e.details : undefined;
    return { status, code: stableCodeIn(details) };
  }
};

const as = (authData: AuthData) => ({ authData });
const today = () => new Date().toISOString().slice(0, 10);

async function setFlag(tenantId: string, key: string, value: boolean | null): Promise<void> {
  await config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId, key, value, reason: "mileage test" },
    { authData: gateTestOperator },
  );
  moneyGate.reset();
}

const claim = (
  w: World,
  who: AuthData,
  over: {
    staffId?: string | null;
    distanceM?: number;
    returnTrip?: boolean;
    key?: string;
    purpose?: string;
  } = {},
) =>
  finance.submitMileageClaim(
    {
      idempotencyKey: over.key ?? idem(),
      branchScopeId: w.dubai.id,
      staffId: over.staffId,
      from: { label: "Downtown Sports Park" },
      to: { label: "Al Ain Football Centre", venueId: newPublicId("resource") },
      distanceM: over.distanceM ?? 131_000,
      returnTrip: over.returnTrip ?? true,
      incurredOn: today(),
      purpose: over.purpose ?? "Away match, U12 Girls",
    },
    as(who),
  );

const journeysOf = async (w: World) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.find(ExpenseMileageRow, {}));

let A: World;
let B: World;
let travel = "";
let deskStaffId = "";
let financeStaffId = "";
let otherStaffId = "";

beforeAll(async () => {
  A = await makeWorld("mla");
  B = await makeWorld("mlb");
  for (const w of [A, B]) {
    await setFlag(w.tenantId, "expenses", true);
    await setFlag(w.tenantId, MILEAGE_FLAG, true);
  }
  travel = (
    await finance.saveCategory(
      { idempotencyKey: idem(), code: "travel", name: "Travel", vatReclaimable: false },
      as(A.owner),
    )
  ).id;
  const staff = async (userId: string, name: string, email: string) =>
    (await tenancy.saveStaff({ userId, name, title: "Coach", email }, as(A.owner))).staffId;
  deskStaffId = await staff(A.frontDesk.userID, "Hessa Desk", "hessa.mileage@example.test");
  financeStaffId = await staff(A.finance.userID, "Faris Finance", "faris.mileage@example.test");
  otherStaffId = await staff(newPublicId("user"), "Someone Else", "else.mileage@example.test");
});

describe("the switches", () => {
  it("with the flag off every mileage endpoint refuses and nothing is stored", async () => {
    await setFlag(A.tenantId, MILEAGE_FLAG, false);
    const calls = [
      finance.mileagePolicy(as(A.owner)),
      finance.setMileagePolicy(
        { idempotencyKey: idem(), ratePerKmMinor: 80, categoryId: travel },
        as(A.owner),
      ),
      claim(A, A.frontDesk),
      finance.mileageClaim({ expenseId: newPublicId("expense") }, as(A.finance)),
    ];
    for (const c of calls)
      expect(await outcome(c)).toEqual({
        status: "failed_precondition",
        code: "finance_mileage_off",
      });
    expect(await journeysOf(A)).toHaveLength(0);
    await setFlag(A.tenantId, MILEAGE_FLAG, true);
  });

  it("with the expenses module off the money gate answers first", async () => {
    await setFlag(A.tenantId, "expenses", false);
    expect(await outcome(claim(A, A.frontDesk))).toEqual({
      status: "failed_precondition",
      code: "money_module_off",
    });
    await setFlag(A.tenantId, "expenses", true);
  });

  it("no claim before the academy sets a rate and a category", async () => {
    const p = await finance.mileagePolicy(as(A.frontDesk));
    expect(p).toMatchObject({ open: false, ratePerKmMinor: 0, categoryId: null, canManage: false });
    expect(await outcome(claim(A, A.frontDesk))).toEqual({
      status: "failed_precondition",
      code: "finance_mileage_rate_unset",
    });
  });
});

describe("the academy's rate", () => {
  it("only expenses.manage sets it, within bounds, to a live category", async () => {
    expect(
      (
        await outcome(
          finance.setMileagePolicy(
            { idempotencyKey: idem(), ratePerKmMinor: 80, categoryId: travel },
            as(A.frontDesk),
          ),
        )
      ).status,
    ).toBe("permission_denied");
    for (const ratePerKmMinor of [-1, 100_001, 0.8])
      expect(
        await outcome(
          finance.setMileagePolicy(
            { idempotencyKey: idem(), ratePerKmMinor, categoryId: travel },
            as(A.owner),
          ),
        ),
      ).toEqual({ status: "invalid_argument", code: "finance_mileage_invalid" });
    expect(
      await outcome(
        finance.setMileagePolicy(
          {
            idempotencyKey: idem(),
            ratePerKmMinor: 80,
            categoryId: newPublicId("expenseCategory"),
          },
          as(A.owner),
        ),
      ),
    ).toEqual({ status: "invalid_argument", code: "finance_unknown_category" });
    const p = await finance.setMileagePolicy(
      { idempotencyKey: idem(), ratePerKmMinor: 80, categoryId: travel },
      as(A.owner),
    );
    expect(p).toMatchObject({
      open: true,
      ratePerKmMinor: 80,
      categoryId: travel,
      categoryName: "Travel",
    });
    expect((await finance.mileagePolicy(as(A.frontDesk))).open).toBe(true);
  });
});

describe("claiming a journey", () => {
  it("the amount is the server's: 131 km each way at 0.80 a km is 209.60, integer minor units", async () => {
    const r = await claim(A, A.frontDesk);
    expect(r.expense.total.amountMinor).toBe(20_960);
    expect(Number.isSafeInteger(r.expense.total.amountMinor)).toBe(true);
    expect(r.expense.vat.amountMinor).toBe(0);
    expect(r.expense.payee).toMatchObject({ kind: "staff", staffId: deskStaffId });
    expect(r.mileage).toMatchObject({
      fromLabel: "Downtown Sports Park",
      toLabel: "Al Ain Football Centre",
      distanceM: 131_000,
      returnTrip: true,
      ratePerKmMinor: 80,
      amountMinor: 20_960,
    });
    const one = await claim(A, A.frontDesk, { returnTrip: false, distanceM: 1_500 });
    // 1.5 km at 80 = 120 exactly; never a float.
    expect(one.expense.total.amountMinor).toBe(120);
  });

  it("a claim is always the caller's own: someone else's record is refused, even for a manager", async () => {
    expect(await outcome(claim(A, A.frontDesk, { staffId: otherStaffId }))).toEqual({
      status: "permission_denied",
      code: "finance_claim_for_yourself_only",
    });
    expect(await outcome(claim(A, A.finance, { staffId: otherStaffId }))).toEqual({
      status: "permission_denied",
      code: "finance_claim_for_yourself_only",
    });
    const own = await claim(A, A.finance, { staffId: financeStaffId });
    expect(own.expense.payee).toMatchObject({ kind: "staff", staffId: financeStaffId });
  });

  it("four-eyes holds: the claimant cannot approve their own mileage", async () => {
    const own = await claim(A, A.finance, { purpose: "Tournament, own claim" });
    const r = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [own.expense.id], approve: true },
      as(A.finance),
    );
    expect(r.ok).not.toContain(own.expense.id);
    expect(r.failed.map((f) => f.id)).toContain(own.expense.id);
    const byOwner = await finance.decideExpenses(
      { idempotencyKey: idem(), ids: [own.expense.id], approve: true },
      as(A.owner),
    );
    expect(byOwner.ok).toContain(own.expense.id);
  });

  it("a replay of the same request stores one expense and one journey", async () => {
    const key = idem();
    const first = await claim(A, A.frontDesk, { key, purpose: "Replay check" });
    const again = await claim(A, A.frontDesk, { key, purpose: "Replay check" });
    expect(again.expense.id).toBe(first.expense.id);
    const rows = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.find(ExpenseRow, { description: "Replay check" }),
    );
    expect(rows).toHaveLength(1);
    expect((await journeysOf(A)).filter((j) => j.expenseId === first.expense.id)).toHaveLength(1);
  });

  it("a bad journey is refused and nothing is stored", async () => {
    const before = (await journeysOf(A)).length;
    for (const bad of [{ distanceM: 50 }, { distanceM: 2_000_001 }, { purpose: "ab" }])
      expect(await outcome(claim(A, A.frontDesk, bad))).toEqual({
        status: "invalid_argument",
        code: "finance_mileage_invalid",
      });
    expect((await journeysOf(A)).length).toBe(before);
  });
});

describe("who reads a claim", () => {
  it("the claimant and expenses.view; another submitter and another academy get nothing", async () => {
    const r = await claim(A, A.frontDesk, { purpose: "Read check" });
    expect(
      (await finance.mileageClaim({ expenseId: r.expense.id }, as(A.frontDesk))).amountMinor,
    ).toBe(20_960);
    expect((await finance.mileageClaim({ expenseId: r.expense.id }, as(A.finance))).distanceM).toBe(
      131_000,
    );
    // The finance member files their own claims: the front desk cannot read them.
    const theirs = await claim(A, A.finance, { purpose: "Not yours" });
    expect(
      await outcome(finance.mileageClaim({ expenseId: theirs.expense.id }, as(A.frontDesk))),
    ).toEqual({ status: "not_found", code: "finance_mileage_claim_not_found" });
    const listed = (await finance.expenses({}, as(A.frontDesk))).expenses.map((e) => e.id);
    expect(listed).toContain(r.expense.id);
    expect(listed).not.toContain(theirs.expense.id);
    // Another academy: not found, and not in its list.
    expect(await outcome(finance.mileageClaim({ expenseId: r.expense.id }, as(B.owner)))).toEqual({
      status: "not_found",
      code: "finance_mileage_claim_not_found",
    });
    expect((await finance.expenses({}, as(B.owner))).expenses.map((e) => e.id)).not.toContain(
      r.expense.id,
    );
    await withTenant(await getOrm(), { tenantID: B.tenantId }, async (em) => {
      expect(await em.find(ExpenseMileageRow, { expenseId: r.expense.id })).toEqual([]);
    });
  });

  it("a malformed or unknown id is not found", async () => {
    for (const expenseId of ["nope", newPublicId("expense")])
      expect(await outcome(finance.mileageClaim({ expenseId }, as(A.finance)))).toEqual({
        status: "not_found",
        code: "finance_mileage_claim_not_found",
      });
  });
});
