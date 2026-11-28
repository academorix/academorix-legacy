import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config, finance } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import {
  endpointsGatedAs,
  gateTestOperator,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../lib/testing";
import { gate as financeGate } from "../finance/gate";
import { gate } from "./gate";
import { makeWorld, type World } from "./test-world";

/*
 * The finance-ops module gate (ACA-2583): with `financeOps` off for an academy, disputes,
 * resolution cases (staff and family), wallet adjustments and the wallets list, discounts, payment
 * plans and dunning, the ledger summary, finance alerts, returns, the P&L and budget edits refuse
 * with `module_off`. Open on purpose: the finance overview and the budget list (the Reports page
 * reads them) and a family's own wallet (it pays invoices). With the module on, nothing is refused
 * by the gate.
 */

const OFF = "module_off";
const COMMERCE = ["alerts.ts", "api-admin.ts", "api-family.ts", "api-wallets.ts"].map((f) =>
  join(__dirname, f),
);
const as = (authData: AuthData) => ({ authData });
const PERIOD = { from: "2026-11-01", to: "2026-11-30" };

/** Every finance-ops endpoint of commerce: each one calls `requireModule("financeOps")`. */
const COMMERCE_GATED = [
  "acceptDisputes",
  "addDisputeEvidence",
  "adjustWallet",
  "adminAssignees",
  "adminCases",
  "adminDiscounts",
  "adminDisputes",
  "adminDunning",
  "adminLedgerSummary",
  "adminPaymentPlans",
  "adminReturns",
  "adminWallet",
  "adminWalletActivity",
  "adminWallets",
  "advanceReturns",
  "assignCases",
  "cancelPaymentPlans",
  "createCase",
  "createPaymentPlan",
  "financeAlerts",
  "myCases",
  "openCase",
  "replyToCase",
  "requestReturn",
  "resolutionCase",
  "resolveFinanceAlert",
  "setDiscountsActive",
  "submitDisputeEvidence",
  "updateCase",
  "upsertDiscount",
];

/** Switches `financeOps` for one academy as an operator would, then drops both gates' answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "financeOps", value), {
    authData: gateTestOperator,
  });
  gate.reset();
  financeGate.reset();
}

/** Representative staff reads (the gate answers before anything else). */
const staffCalls: Record<string, (a: AuthData) => Promise<unknown>> = {
  adminDisputes: (a) => commerce.adminDisputes(as(a)),
  adminCases: (a) => commerce.adminCases({}, as(a)),
  adminWallets: (a) => commerce.adminWallets(as(a)),
  adminDiscounts: (a) => commerce.adminDiscounts(as(a)),
  adminPaymentPlans: (a) => commerce.adminPaymentPlans(as(a)),
  adminDunning: (a) => commerce.adminDunning(as(a)),
  adminLedgerSummary: (a) => commerce.adminLedgerSummary(as(a)),
  adminReturns: (a) => commerce.adminReturns({}, as(a)),
  financeAlerts: (a) => commerce.financeAlerts(as(a)),
  pnl: (a) => finance.pnl(PERIOD, as(a)),
};

describe("finance-ops gate: which endpoints it covers", () => {
  it("commerce gates exactly its finance-ops endpoints", () => {
    expect(endpointsGatedAs(COMMERCE, "financeOps")).toEqual(COMMERCE_GATED);
  });

  it("every exposed endpoint of the module's paths is gated, minus the open-on-purpose list", () => {
    // the endpoints of a shared file another module gates (payments, payroll, expenses) are theirs
    expect(endpointsGatedAs(moduleFiles("financeOps"), "financeOps")).toEqual(
      moduleEndpoints("financeOps"),
    );
    expect(moduleEndpoints("financeOps")).toEqual([...COMMERCE_GATED, "pnl", "saveBudget"].sort());
  });

  it("finance gates the P&L and budget edits; the overview and the budget list stay open", () => {
    const dir = join(__dirname, "../finance");
    expect(endpointsGatedAs([join(dir, "api.ts")], "financeOps")).toEqual(["pnl"]);
    expect(endpointsGatedAs([join(dir, "budgets.ts")], "financeOps")).toEqual(["saveBudget"]);
    expect(endpointsGatedAs([join(dir, "overview.ts")], "financeOps")).toEqual([]);
  });
});

describe("finance-ops gate: the module is off", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("fogate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses the staff side with module_off, for the owner and finance", async () => {
    for (const who of [w.owner, w.finance])
      for (const [name, call] of Object.entries(staffCalls))
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
  });

  it("refuses a family's resolution cases", async () => {
    expect(await outcomeOf(commerce.myCases(as(w.family)))).toBe(OFF);
  });

  it("names the reason", async () => {
    await expect(commerce.adminDisputes(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/financeOps module isn't switched on/),
    });
  });

  it("the overview, the budget list and a family's wallet still answer", async () => {
    expect(await outcomeOf(finance.financeOverview(PERIOD, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(finance.budgets({}, as(w.owner)))).toBe("ok");
    expect(await outcomeOf(commerce.wallet({}, as(w.family)))).toBe("ok");
  });
});

describe("finance-ops gate: the module is on", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("foon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const [name, call] of Object.entries(staffCalls))
      expect({ name, c: await outcomeOf(call(w.owner)) }).not.toEqual({ name, c: OFF });
    expect(await outcomeOf(commerce.myCases(as(w.family)))).not.toBe(OFF);
  });

  it("disputes and a family's cases answer", async () => {
    expect(await outcomeOf(commerce.adminDisputes(as(w.owner)))).toBe("ok");
    expect(await outcomeOf(commerce.myCases(as(w.family)))).toBe("ok");
  });
});
