import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, finance } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import {
  endpointsGatedAs,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../../../commerce/src/__tests__/test-world";
import { gate } from "../functions/gate";

/*
 * The payroll module gate (ACA-2583): with `payroll` off for an academy, pay profiles, the payroll
 * preview and every pay-run endpoint refuse with `module_off` before they read or write anything.
 * Expenses and the finance overview are other modules' and keep answering. With the module on,
 * nothing is refused by the gate.
 */

const OFF = "module_off";
const API = join(__dirname, "../actions/api.ts");
const as = (authData: AuthData) => ({ authData });

/** Every payroll endpoint of finance/api.ts: each one calls `requireModule("payroll")`. */
const PAYROLL = [
  "adjustPayRun",
  "approvePayRun",
  "exportPayRun",
  "markPayRunPaid",
  "payProfiles",
  "payRun",
  "payRuns",
  "payrollPreview",
  "preparePayRun",
  "savePayProfile",
];

/** Switches `payroll` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "payroll", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Representative reads and a write (the gate answers before validation). */
const calls: Record<string, (a: AuthData) => Promise<unknown>> = {
  payProfiles: (a) => finance.payProfiles(as(a)),
  payrollPreview: (a) => finance.payrollPreview({ month: "2026-11" }, as(a)),
  payRuns: (a) => finance.payRuns(as(a)),
  preparePayRun: (a) => finance.preparePayRun({ idempotencyKey: idem(), month: "2026-11" }, as(a)),
};

describe("payroll gate: which endpoints it covers", () => {
  it("every payroll endpoint calls the gate, and nothing else in api.ts is gated as payroll", () => {
    expect(endpointsGatedAs([API], "payroll")).toEqual(PAYROLL);
    // every exposed endpoint of the module's paths, minus the map's open-on-purpose list and the
    // endpoints of api.ts another module gates (expenses, financeOps)
    expect(endpointsGatedAs(moduleFiles("payroll"), "payroll")).toEqual(moduleEndpoints("payroll"));
    expect(moduleEndpoints("payroll")).toEqual(PAYROLL);
  });
});

describe("payroll gate: the module is off", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("prgate");
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses with module_off, for the owner and finance", async () => {
    for (const who of [w.owner, w.finance])
      for (const [name, call] of Object.entries(calls))
        expect({ name, c: await outcomeOf(call(who)) }).toEqual({ name, c: OFF });
  });

  it("names the reason", async () => {
    await expect(finance.payRuns(as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/payroll module isn't switched on/),
    });
  });

  it("the rest of finance still answers", async () => {
    expect(await outcomeOf(finance.financeSettings(as(w.owner)))).toBe("ok");
  });
});

describe("payroll gate: the module is on", () => {
  let w: World;

  beforeAll(async () => {
    w = await makeWorld("pron");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("nothing is refused by the gate", async () => {
    for (const [name, call] of Object.entries(calls))
      expect({ name, c: await outcomeOf(call(w.owner)) }).not.toEqual({ name, c: OFF });
  });

  it("the pay-run list answers", async () => {
    expect(await outcomeOf(finance.payRuns(as(w.owner)))).toBe("ok");
    expect(await outcomeOf(finance.payProfiles(as(w.owner)))).toBe("ok");
  });
});
