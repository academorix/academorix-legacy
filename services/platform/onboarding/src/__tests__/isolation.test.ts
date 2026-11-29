import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { onboarding, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../../lib/testing";
import { JourneyRunRow, SampleLoadRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";

/*
 * Tenant isolation: academy B never sees academy A's runs or sample loads (get, write, summary,
 * sample state), and RLS fails closed without the tenant set.
 */

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return t;
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;
const userId = newPublicId("user");

beforeAll(async () => {
  A = await academy("onbiso");
  B = await academy("onbisob");
});

const inA = () =>
  authAs({ tenantID: A.tenantId, userID: userId, grants: [grant("owner", A.rootPath)] });
const inB = () =>
  authAs({ tenantID: B.tenantId, userID: userId, grants: [grant("owner", B.rootPath)] });

describe("isolation", () => {
  it("the same person in academy B sees none of academy A's runs or sample data", async () => {
    const personal = await onboarding.startOnboardingRun(
      { idempotencyKey: idem(), journey: "personal" },
      { authData: inA() },
    );
    const academyRun = await onboarding.startOnboardingRun(
      { idempotencyKey: idem(), journey: "academy" },
      { authData: inA() },
    );
    await onboarding.loadOnboardingSample(
      { idempotencyKey: idem(), size: "full" },
      { authData: inA() },
    );

    for (const id of [personal.id, academyRun.id]) {
      await expect(
        onboarding.onboardingRun({ runId: id }, { authData: inB() }),
      ).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(
        onboarding.skipOnboardingStep(
          { idempotencyKey: idem(), runId: id, stepId: "language" },
          { authData: inB() },
        ),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    const summary = await onboarding.onboardingSummary({ authData: inB() });
    expect(summary.personal.runId).toBeNull();
    expect(summary.academy?.runId).toBeNull();
    expect(summary.sample.status).toBe("none");
    await expect(
      onboarding.removeOnboardingSample({ idempotencyKey: idem() }, { authData: inB() }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("RLS fails closed: without the tenant set, no rows", async () => {
    const orm = await getOrm();
    for (const table of ["journey_runs", "sample_loads"]) {
      const rows = await orm.em
        .fork()
        .getConnection()
        .execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM ${table}`);
      expect(rows[0]!.n).toBe("0");
    }
    const runs = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.count(JourneyRunRow, {}),
    );
    const loads = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.count(SampleLoadRow, {}),
    );
    expect(runs).toBeGreaterThan(0);
    expect(loads).toBeGreaterThan(0);
  });
});
