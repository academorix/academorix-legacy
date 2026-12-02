// Academorix file contract:
// Purpose: tenant isolation for the carved payroll service (ACA-2800): academy B can't list, read, edit, approve or export academy A's pay profiles and runs, the bank details stay masked, and a query outside a tenant sees nothing.
// Boundary: encore test world of payroll with finance, commerce and tenancy; two synthetic academies; `carve.payroll.enabled` on globally for the run (off everywhere by default).
// Runtime: vitest (encore test), written to run on the testbed (not run on the build box: owner rule 1 Dec)
// Governing contract: services/workforce/payroll/README.md

import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, payroll } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { PAYROLL_CARVE_FLAG } from "#lib/carve-flags";
import { authAs, idem } from "#lib/testing";
import { makeWorld, type World } from "../../../../pay/commerce/src/__tests__/test-world";
import { getOrm } from "../database/orm";
import { liftCarveGuardForTest } from "../../../../platform/config/src/modules/flags/services/store.service";

/*
 * security-tenancy-isolation-test for payroll. A has a pay profile (with a bank IBAN) and a draft
 * run; B cannot list them, open the run, edit the profile, adjust, approve, mark it paid or read
 * its export state; no endpoint takes a tenant id; an unwrapped query answers zero rows (RLS
 * fail-closed) and a row written for A from B's session is refused. With the carve flag off every
 * endpoint refuses and writes nothing.
 */

const IBAN = "AE070331234567890123456"; // the published example IBAN (checksum-valid), not a real account

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

async function setCarve(value: boolean | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "global",
      key: PAYROLL_CARVE_FLAG,
      value,
      reason: "payroll isolation test",
    },
    { authData: operator },
  );
}

const as = (authData: AuthData) => ({ authData });

let A: World;
let B: World;
let profileA: string;
let runA: string;

beforeAll(async () => {
  // ACA-3161: the carve rule is lifted for this file only, so it can switch the carve flag.
  liftCarveGuardForTest(true);
  await setCarve(true);
  A = await makeWorld("pra");
  B = await makeWorld("prb");
  const p = await payroll.savePayProfile(
    {
      idempotencyKey: idem(),
      staffId: newPublicId("staff"),
      displayName: "Omar Coach",
      branchScopeId: A.dubai.id,
      currency: "AED",
      startsOn: "2025-01-01",
      endsOn: null,
      salaryMonthlyMinor: 1_200_000,
      allowances: [],
      perSessionMinor: 0,
      perMatchMinor: null,
      assistantRateBps: 10_000,
      commissionBps: 0,
      bank: { bankName: "Emirates NBD", accountName: "Omar Coach", iban: IBAN, routingCode: null },
      wpsPersonId: "10020030040050",
      active: true,
    },
    as(A.owner),
  );
  profileA = p.id;
  runA = (await payroll.preparePayRun({ idempotencyKey: idem(), month: "2026-06" }, as(A.owner)))
    .id;
});

afterAll(async () => {
  await setCarve(null);
  liftCarveGuardForTest(false);
});

describe("payroll tenant isolation", () => {
  it("B sees none of A's profiles or runs", async () => {
    expect((await payroll.payProfiles(as(B.owner))).profiles.map((x) => x.id)).not.toContain(
      profileA,
    );
    expect((await payroll.payRuns(as(B.owner))).runs.map((x) => x.id)).not.toContain(runA);
    expect((await payroll.payProfiles(as(A.owner))).profiles.map((x) => x.id)).toContain(profileA);
  });

  it("B opening, adjusting, approving, paying or exporting A's run is not_found", async () => {
    await expect(payroll.payRun({ id: runA }, as(B.owner))).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      payroll.adjustPayRun(
        { idempotencyKey: idem(), id: runA, remove: "pad_missing" },
        as(B.owner),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      payroll.approvePayRun({ idempotencyKey: idem(), id: runA }, as(B.owner)),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      payroll.markPayRunPaid({ idempotencyKey: idem(), id: runA }, as(B.owner)),
    ).rejects.toMatchObject({ code: expect.stringMatching(/not_found/) });
    await expect(payroll.payRunExportState({ id: runA }, as(B.owner))).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      payroll.buildPayRunExport({ id: runA, format: "bank_csv" }, as(B.owner)),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("B editing A's profile by id is not_found", async () => {
    await expect(
      payroll.savePayProfile(
        {
          idempotencyKey: idem(),
          id: profileA,
          staffId: newPublicId("staff"),
          displayName: "Hijack",
          branchScopeId: B.dubai.id,
          currency: "AED",
          startsOn: "2025-01-01",
          endsOn: null,
          salaryMonthlyMinor: 1,
          allowances: [],
          perSessionMinor: 0,
          perMatchMinor: null,
          assistantRateBps: 10_000,
          commissionBps: 0,
          active: true,
        },
        as(B.owner),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("bank details come back masked, never whole", async () => {
    const list = await payroll.payProfiles(as(A.owner));
    const json = JSON.stringify(list);
    expect(json).not.toContain(IBAN);
    expect(json).not.toContain("10020030040050");
    expect(list.profiles.find((x) => x.id === profileA)?.bank?.ibanMasked).toContain("••••");
  });

  it("an unwrapped query sees nothing (RLS fail-closed)", async () => {
    const orm = await getOrm();
    for (const table of ["pay_profiles", "pay_runs", "ledger_postings", "payroll_copies"]) {
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`),
      );
      expect(rows[0]?.n, table).toBe("0");
    }
  });

  it("an update of A's run from B's session touches nothing", async () => {
    const orm = await getOrm();
    const touched = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.execute<{ id: string }[]>(
        `UPDATE pay_runs SET status = 'paid' WHERE id = ?::uuid RETURNING id`,
        [fromPublicId("payRun", runA)],
      ),
    );
    expect(touched).toEqual([]);
    expect((await payroll.payRun({ id: runA }, as(A.owner))).status).toBe("draft");
  });

  it("with the carve off every endpoint refuses and writes nothing", async () => {
    await setCarve(false);
    try {
      await expect(payroll.payProfiles(as(A.owner))).rejects.toMatchObject({
        code: "failed_precondition",
      });
      await expect(
        payroll.preparePayRun({ idempotencyKey: idem(), month: "2026-05" }, as(A.owner)),
      ).rejects.toMatchObject({ code: "failed_precondition" });
    } finally {
      await setCarve(true);
    }
    expect((await payroll.payRuns(as(A.owner))).runs.map((x) => x.number)).not.toContain(
      "PR-2026-05",
    );
  });
});
