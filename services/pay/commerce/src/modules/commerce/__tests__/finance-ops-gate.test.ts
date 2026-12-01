import { join } from "node:path";

import { MODULE_SERVER_GATES } from "@academorix/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce, config, finance } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import {
  authAs,
  endpointsGatedAs,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { gate as financeGate } from "../../../../../finance/src/modules/finance/functions/gate.function";
import { gate } from "../functions/gate.function";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * The finance-ops module gate (ACA-2583): with `financeOps` off for an academy, disputes,
 * resolution cases (staff and family), wallet adjustments and the wallets list, discounts, payment
 * plans and dunning, the ledger summary, finance alerts, returns, the P&L and budget edits refuse
 * with `module_off`. Not this module's (CTO rulings Dev3 and 4, 28 Nov 2026; ACA-2630 gives each
 * its own module): the finance overview, the budget list and the ledger journal export are
 * `reports` (the console's Reports page reads them), a family's own wallet (it pays invoices) and
 * the credit burn forecast (the finance home dashboard) `invoices`; each answers with financeOps
 * off and keeps its own permission check.
 * With the module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const COMMERCE = [
  "../actions/alerts.action.ts",
  "../actions/api-admin.action.ts",
  "../actions/api-family.action.ts",
  "../actions/api-wallets.action.ts",
].map((f) => join(__dirname, f));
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
    const dir = join(__dirname, "../../../../../finance/src/modules");
    expect(endpointsGatedAs([join(dir, "finance/actions/api.action.ts")], "financeOps")).toEqual([
      "pnl",
    ]);
    expect(
      endpointsGatedAs([join(dir, "expense_planning/actions/budgets.action.ts")], "financeOps"),
    ).toEqual(["saveBudget"]);
    expect(
      endpointsGatedAs([join(dir, "reporting/actions/overview.action.ts")], "financeOps"),
    ).toEqual([]);
  });

  it("the overview, the budget list and the ledger export are reports'; the forecast and a wallet invoices'", () => {
    const row = MODULE_SERVER_GATES.financeOps;
    expect("openPaths" in row).toBe(false);
    expect(Object.keys(row.open).sort()).toEqual(
      [
        "adminProducts",
        "financeSettings",
        "financeSetup",
        "updateFinanceSettings",
        "upsertProduct",
      ].sort(),
    );
    expect(
      endpointsGatedAs(
        [
          join(
            __dirname,
            "../../../../../finance/src/modules/reporting/actions/overview.action.ts",
          ),
        ],
        "reports",
      ),
    ).toEqual(["financeOverview"]);
    expect(
      endpointsGatedAs(
        [join(__dirname, "../../../../../finance/src/modules/reporting/actions/journal.action.ts")],
        "reports",
      ),
    ).toEqual(["exportLedgerJournal"]);
    expect(
      endpointsGatedAs(
        [
          join(
            __dirname,
            "../../../../../finance/src/modules/expense_planning/actions/budgets.action.ts",
          ),
        ],
        "reports",
      ),
    ).toEqual(["budgets"]);
    expect(
      endpointsGatedAs(
        [join(__dirname, "../../entitlements/actions/forecast.action.ts")],
        "invoices",
      ),
    ).toEqual(["creditForecast"]);
    expect(
      endpointsGatedAs([join(__dirname, "../actions/api-family.action.ts")], "invoices"),
    ).toContain("wallet");
    // none of them calls the financeOps gate
    for (const f of [
      join(__dirname, "../../../../../finance/src/modules/reporting/actions/overview.action.ts"),
      join(__dirname, "../../../../../finance/src/modules/reporting/actions/journal.action.ts"),
      join(__dirname, "../../entitlements/actions/forecast.action.ts"),
    ])
      expect(endpointsGatedAs([f], "financeOps")).toEqual([]);
  });
});

describe("finance-ops gate: the module is off", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("fogate");
    // A family's wallet credit granted while the module was on.
    await setModule(w.tenantId, true);
    await commerce.adjustWallet(
      {
        idempotencyKey: idem(),
        payerUserId: w.family.userID,
        amountMinor: 5_000,
        source: "make_up",
        reason: "Make-up session credit",
        expiresOn: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10),
      },
      as(w.finance),
    );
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

  it("the ledger export and the credit forecast are not refused by the gate", async () => {
    expect(await outcomeOf(finance.exportLedgerJournal(PERIOD, as(w.owner)))).not.toBe(OFF);
    expect(await outcomeOf(commerce.creditForecast(as(w.owner)))).toBe("ok");
    expect(await outcomeOf(commerce.creditForecast(as(w.finance)))).toBe("ok");
  });

  it("the ledger export and the credit forecast keep their permission checks", async () => {
    // The export needs reports.finance or finance.manage: a family holds neither.
    expect(await outcomeOf(finance.exportLedgerJournal(PERIOD, as(w.family)))).toBe(
      "finance_missing_permission_reports_finance",
    );
    // The forecast needs entitlements.view: a family does not hold it.
    for (const who of [w.family, w.family2])
      expect(await outcomeOf(commerce.creditForecast(as(who)))).toBe("missing_permission");
  });

  it("the open endpoints keep their own permission checks", async () => {
    // The finance overview needs finance.manage: the front desk and a family hold none.
    for (const who of [w.frontDesk, w.family])
      expect(await outcomeOf(finance.financeOverview(PERIOD, as(who)))).toBe("missing_permission");
    // A wallet is only ever the caller's own: another family sees none of this credit.
    expect((await commerce.wallet({}, as(w.family))).balance.amountMinor).toBeGreaterThan(0);
    expect((await commerce.wallet({}, as(w.family2))).balance.amountMinor).toBe(0);
    // ...and it needs an academy signed in to.
    expect(await outcomeOf(commerce.wallet({}, as(authAs({ tenantID: null }))))).toBe(
      "no_active_tenant",
    );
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
