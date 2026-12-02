// Academorix file contract:
// Purpose: payroll's carve to the payroll service (ACA-2800), finance's side: with the flag off nothing changes and payroll refuses; with it on an academy's profiles and runs are copied once with their ids, finance's public paths forward (deprecation logged) and writes land in payroll only.
// Boundary: encore test world of finance + payroll + config; two synthetic academies; the carve flag set globally for the run and cleared after.
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/workforce/payroll/README.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, finance, payroll } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { PAYROLL_CARVE_FLAG } from "#lib/carve-flags";
import { authAs, idem } from "#lib/testing";
import { makeWorld, type World } from "../../../commerce/src/__tests__/test-world";
import { getOrm } from "../database/orm";
import { liftCarveGuardForTest } from "../../../../platform/config/src/modules/flags/services/store.service";

const IBAN = "AE070331234567890123456"; // the published example IBAN (checksum-valid), not a real account

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

const setCarve = (value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: PAYROLL_CARVE_FLAG,
      value,
      reason: "payroll carve test",
    },
    { authData: operator },
  );

const as = (authData: AuthData) => ({ authData });

const profileBody = (W: World, name: string, staffId = newPublicId("staff")) => ({
  idempotencyKey: idem(),
  staffId,
  displayName: name,
  branchScopeId: W.dubai.id,
  currency: "AED",
  startsOn: "2025-01-01",
  endsOn: null,
  salaryMonthlyMinor: 900_000,
  allowances: [],
  perSessionMinor: 0,
  perMatchMinor: null,
  assistantRateBps: 10_000,
  commissionBps: 0,
  bank: { bankName: "Emirates NBD", accountName: name, iban: IBAN, routingCode: null },
  wpsPersonId: "10020030040050",
  active: true,
});

/** Rows finance holds for the academy (its own tables, as the carve leaves them). */
async function financeRows(W: World, table: "pay_profiles" | "pay_runs") {
  return withTenant(await getOrm(), { tenantID: W.tenantId }, async (em) =>
    Number(
      (
        await em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM ${table} WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", W.tenantId)],
        )
      )[0]?.n ?? 0,
    ),
  );
}

let A: World;
let B: World;
let before: { id: string };
let runBefore: { id: string };

beforeAll(async () => {
  // ACA-3161: the carve rule is lifted for this file only, so it can switch the carve flag.
  liftCarveGuardForTest(true);
  await setCarve(false);
  A = await makeWorld("pca");
  B = await makeWorld("pcb");
});

afterAll(async () => {
  await setCarve(null);
  liftCarveGuardForTest(false);
});

describe("carve off (the default everywhere)", () => {
  it("finance serves payroll; the payroll service refuses and nothing is handed over", async () => {
    before = await finance.savePayProfile(profileBody(A, "Before Switch"), as(A.owner));
    runBefore = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-06" },
      as(A.owner),
    );
    expect((await finance.payProfiles(as(A.owner))).profiles.map((p) => p.id)).toContain(before.id);
    await expect(payroll.payProfiles(as(A.owner))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(payroll.payRuns(as(A.owner))).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });
});

describe("carve on", () => {
  beforeAll(async () => {
    await setCarve(true);
  });

  it("the first call copies A's profiles and runs once, ids kept, bank still masked; B gets none", async () => {
    const list = await payroll.payProfiles(as(A.owner));
    expect(list.profiles.map((p) => p.id)).toContain(before.id);
    expect(JSON.stringify(list)).not.toContain(IBAN);
    expect((await payroll.payRuns(as(A.owner))).runs.map((r) => r.id)).toContain(runBefore.id);
    expect((await payroll.payProfiles(as(B.owner))).profiles).toEqual([]);
    expect((await payroll.payRuns(as(B.owner))).runs).toEqual([]);
    // A second read changes nothing (the copy ran once).
    expect((await payroll.payProfiles(as(A.owner))).profiles).toHaveLength(list.profiles.length);
  });

  it("finance's public paths forward to payroll (one-release aliases)", async () => {
    const viaFinance = await finance.payProfiles(as(A.owner));
    const direct = await payroll.payProfiles(as(A.owner));
    expect(viaFinance).toEqual(direct);
    expect(await finance.payRun({ id: runBefore.id }, as(A.owner))).toEqual(
      await payroll.payRun({ id: runBefore.id }, as(A.owner)),
    );
  });

  it("a profile saved through finance's path lands in payroll and not in finance's tables", async () => {
    const profilesBefore = await financeRows(A, "pay_profiles");
    const saved = await finance.savePayProfile(profileBody(A, "After Switch"), as(A.owner));
    expect((await payroll.payProfiles(as(A.owner))).profiles.map((p) => p.id)).toContain(saved.id);
    expect(await financeRows(A, "pay_profiles")).toBe(profilesBefore);
  });

  it("a run prepared through finance's path lands in payroll and not in finance's tables", async () => {
    const runsBefore = await financeRows(A, "pay_runs");
    const run = await finance.preparePayRun(
      { idempotencyKey: idem(), month: "2026-05" },
      as(A.owner),
    );
    expect((await payroll.payRun({ id: run.id }, as(A.owner))).number).toBe("PR-2026-05");
    expect(await financeRows(A, "pay_runs")).toBe(runsBefore);
  });

  it("the old names keep their permissions: a family member is refused", async () => {
    await expect(finance.payProfiles(as(A.family))).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});
