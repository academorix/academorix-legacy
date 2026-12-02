import { ERROR_CODE_FIELD } from "@academorix/domain";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, finance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, endpointsGatedAs, idem, moduleEndpoints, moduleFiles } from "#lib/testing";
import { flagEnvForTest } from "../../../../../../platform/config/src/modules/flags/services/store.service";
import { makeWorld, type World } from "../../../../../commerce/src/__tests__/test-world";
import { moneyGate } from "../functions/gate.function";

/*
 * The money pilot gate (owner decision D2, ACA-2011; ACA-2235): with the `expenses` module off for
 * an academy every expenses endpoint (the lists, the categories and vendors they use, recurring
 * templates, submit, decide, pay) refuses with `money_module_off` before it reads or writes
 * anything. The rest of finance is not this module's: payroll, the overview and the settings keep
 * answering. With the module on, every expenses endpoint answers as before.
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

async function setExpenses(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "expenses",
      value,
      reason: "gate test",
    },
    { authData: operator },
  );
  moneyGate.reset();
}

const as = (authData: AuthData) => ({ authData });

/** The stable code of a refusal, or `ok`, or the transport code of any other error. */
async function outcome(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    const fields = (e as { details?: { fields?: { field: string; message: string }[] } }).details
      ?.fields;
    return (
      fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message ??
      (e as { code?: string }).code ??
      String(e)
    );
  }
}

const OFF = "money_module_off";

/** Every expenses endpoint, called with a well-typed request (the gate answers before validation). */
function gated(): Record<string, (a: AuthData) => Promise<unknown>> {
  const k = () => idem();
  const id = "exp_00000000000000000000000000";
  const payee = { kind: "vendor" as const, vendorId: "ven_00000000000000000000000000" };
  return {
    categories: (a) => finance.categories(as(a)),
    saveCategory: (a) =>
      finance.saveCategory(
        { idempotencyKey: k(), code: "GATE", name: "Gate", vatReclaimable: false },
        as(a),
      ),
    vendors: (a) => finance.vendors(as(a)),
    saveVendor: (a) =>
      finance.saveVendor({ idempotencyKey: k(), name: "Gate vendor", taxNumber: null }, as(a)),
    expenses: (a) => finance.expenses({}, as(a)),
    expense: (a) => finance.expense({ id }, as(a)),
    submitExpense: (a) =>
      finance.submitExpense(
        {
          idempotencyKey: k(),
          branchScopeId: "scp_00000000000000000000000000",
          categoryId: id,
          payee,
          description: "Gate",
          incurredOn: "2026-11-01",
          totalMinor: 100,
          vatRateBps: 0,
          receipt: null,
        },
        as(a),
      ),
    decideExpenses: (a) =>
      finance.decideExpenses({ idempotencyKey: k(), ids: [id], approve: true }, as(a)),
    payExpenses: (a) => finance.payExpenses({ idempotencyKey: k(), ids: [id] }, as(a)),
    mileageClaim: (a) => finance.mileageClaim({ expenseId: id }, as(a)),
    mileagePolicy: (a) => finance.mileagePolicy(as(a)),
    recurringExpenses: (a) => finance.recurringExpenses(as(a)),
    saveRecurringExpense: (a) =>
      finance.saveRecurringExpense(
        {
          idempotencyKey: k(),
          branchScopeId: "scp_00000000000000000000000000",
          categoryId: id,
          payee,
          description: "Gate",
          totalMinor: 100,
          vatRateBps: 0,
          cadence: "monthly",
          startsOn: "2026-12-01",
          endsOn: null,
        },
        as(a),
      ),
    setMileagePolicy: (a) =>
      finance.setMileagePolicy(
        { idempotencyKey: k(), ratePerKmMinor: 80, categoryId: null },
        as(a),
      ),
    submitMileageClaim: (a) =>
      finance.submitMileageClaim(
        {
          idempotencyKey: k(),
          branchScopeId: "scp_00000000000000000000000000",
          from: { label: "Downtown Sports Park" },
          to: { label: "Al Ain Football Centre" },
          distanceM: 131_000,
          returnTrip: true,
          incurredOn: "2026-11-01",
          purpose: "Away match",
        },
        as(a),
      ),
  };
}

/** Exposed endpoints whose path is about expenses, categories, vendors, recurring templates or mileage. */
function declaredGatedEndpoints(): { name: string; body: string }[] {
  const out: { name: string; body: string }[] = [];
  for (const f of [
    "../actions/api.action.ts",
    "../../expense_planning/actions/recurring.action.ts",
    "../functions/mileage.ts",
  ]) {
    const src = readFileSync(join(__dirname, f), "utf8");
    const parts = src.split(/\nexport const (\w+) = api/).slice(1);
    for (let i = 0; i < parts.length; i += 2) {
      const head = parts[i + 1]!.slice(0, 260);
      const path = /path:\s*"([^"]+)"/.exec(head)?.[1] ?? "";
      if (
        /expose:\s*true/.test(head) &&
        /^\/finance\/(expenses|recurring|categories|vendors|mileage)\b/.test(path)
      )
        out.push({ name: parts[i]!, body: parts[i + 1]! });
    }
  }
  return out.sort((x, y) => x.name.localeCompare(y.name));
}

describe("expenses gate: the module is off", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("expgate");
    await setExpenses(w.tenantId, false);
  });

  afterAll(async () => {
    await setExpenses(w.tenantId, null);
  });

  it("every expenses endpoint is in this test (a new one must be added here)", () => {
    expect(declaredGatedEndpoints().map((e) => e.name)).toEqual(Object.keys(gated()).sort());
  });

  it("every exposed endpoint of the module's paths is gated, minus the open-on-purpose list", () => {
    // expensesCaller (the map's `calls`); the endpoints of api.ts payroll or financeOps gates are theirs
    expect(endpointsGatedAs(moduleFiles("expenses"), "expenses")).toEqual(
      moduleEndpoints("expenses"),
    );
    expect(moduleEndpoints("expenses")).toEqual(Object.keys(gated()).sort());
  });

  it("every one of them starts at the gate, before any other work", () => {
    for (const { name, body } of declaredGatedEndpoints()) {
      const handler = body.slice(body.indexOf("=>"));
      const first = handler.search(/\bme\(\)|tenantCaller\(\)|expensesCaller\(\)/);
      expect({ name, first: handler.slice(first, first + 16) }).toEqual({
        name,
        first: "expensesCaller()",
      });
    }
  });

  it("refuses every one with money_module_off, for every role", async () => {
    for (const who of [w.owner, w.admin, w.finance, w.frontDesk, w.family]) {
      for (const [name, call] of Object.entries(gated())) {
        expect({ name, c: await outcome(call(who)) }).toEqual({ name, c: OFF });
      }
    }
  });

  it("names the reason in words a person can act on", async () => {
    await expect(finance.expenses({}, as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/aren't switched on/),
    });
  });

  it("the rest of finance still answers", async () => {
    expect(await outcome(finance.financeSettings(as(w.owner)))).toBe("ok");
    expect(
      await outcome(finance.financeOverview({ from: "2026-11-01", to: "2026-11-30" }, as(w.owner))),
    ).toBe("ok");
  });
});

describe("expenses gate: the module is on", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("expon");
    await setExpenses(w.tenantId, true);
  });

  afterAll(async () => {
    await setExpenses(w.tenantId, null);
  });

  it("no expenses endpoint is refused by the gate", async () => {
    for (const who of [w.owner, w.finance]) {
      for (const [name, call] of Object.entries(gated())) {
        expect({ name, c: await outcome(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
  });

  it("the lists answer", async () => {
    expect(await outcome(finance.expenses({}, as(w.owner)))).toBe("ok");
    expect(await outcome(finance.categories(as(w.owner)))).toBe("ok");
    expect(await outcome(finance.recurringExpenses(as(w.owner)))).toBe("ok");
  });
});

/*
 * The owner's "all on now" (28 Nov 2026, FIG-88): `expenses` is on in production by default and as
 * a global override (config migration 3), so the money gate opens for an academy with no override.
 */
describe("expenses gate: production after the owner's all-on decision", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("expallon");
    await setExpenses(w.tenantId, null);
    flagEnvForTest("production");
    moneyGate.reset();
  });

  afterAll(() => {
    flagEnvForTest(null);
    moneyGate.reset();
  });

  it("no expenses endpoint is refused by the gate, and the lists answer", async () => {
    for (const who of [w.owner, w.finance]) {
      for (const [name, call] of Object.entries(gated())) {
        expect({ name, c: await outcome(call(who)) }).not.toEqual({ name, c: OFF });
      }
    }
    expect(await outcome(finance.expenses({}, as(w.owner)))).toBe("ok");
  });

  it("an academy override still switches it off", async () => {
    await setExpenses(w.tenantId, false);
    expect(await outcome(finance.expenses({}, as(w.owner)))).toBe(OFF);
    await setExpenses(w.tenantId, null);
  });
});
