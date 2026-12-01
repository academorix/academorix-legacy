import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../../service-kit/testing";
import { ledgerMonth } from "../actions/usage-ledger";

/*
 * Billing and usage (R1-73, ACA-840) through the real endpoints: `GET /tenancy/billing/usage` (who
 * may read it, when there is no ledger, and that a billing manager without any messaging or AI
 * settings permission still gets every meter counted by its owning service) and the plan view's
 * overage (billing managers only).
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
  const as = (grants: ReturnType<typeof grant>[]) => ({
    authData: authAs({ tenantID: t.tenantId, grants }),
  });
  return {
    ...t,
    owner: as([grant("owner", t.rootPath)]),
    admin: as([grant("admin", t.rootPath)]),
    coach: as([grant("coach", t.rootPath)]),
    // A custom grant of billing alone: no marketing.view, no settings.tenant.edit.
    billingOnly: as([
      { ...grant("owner", t.rootPath), role: null, permission: "settings.billing.manage" },
    ]),
  };
}

const failure = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );

describe("GET /tenancy/billing/usage (R1-73, ACA-840)", () => {
  it("refuses members without settings.billing.manage", async () => {
    const A = await academy("ulperm");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    expect(await failure(tenancy.academyUsageLedger(A.coach))).toBe("permission_denied");
    // Admins run everything except billing.
    expect(await failure(tenancy.academyUsageLedger(A.admin))).toBe("permission_denied");
  });

  it("answers no ledger on a trial or on Enterprise (nothing is billed by usage)", async () => {
    const A = await academy("ultrial");
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, A.owner);
    expect(await tenancy.academyUsageLedger(A.owner)).toEqual({ ledger: null });

    await tenancy.setAcademyPlan({ plan: "enterprise", status: "active" }, A.owner);
    expect(await tenancy.academyUsageLedger(A.owner)).toEqual({ ledger: null });
  });

  it("lists every metered allowance on an active plan, each counted by its own service", async () => {
    const A = await academy("ullive");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    const { ledger } = await tenancy.academyUsageLedger(A.owner);
    expect(ledger?.currency).toBe("AED");
    expect(ledger?.month).toBe(ledgerMonth(new Date()));
    const keys = ledger?.lines.map((l) => l.key) ?? [];
    expect(keys).toEqual(expect.arrayContaining(["sms", "whatsapp", "storage"]));
    // A new academy is far inside every allowance: counted (never "not read"), nothing past it.
    for (const l of ledger?.lines ?? []) {
      expect(l).toMatchObject({ unread: false, over: 0, amountMinor: 0 });
      expect(l.used).not.toBeNull();
    }
    expect(ledger?.lines.find((l) => l.key === "sms")).toMatchObject({
      past: "rated",
      state: "ok",
      used: 0,
      notCounted: 0,
    });
    expect(ledger?.lines.find((l) => l.key === "storage")).toMatchObject({
      unit: "bytes",
      past: "refused",
      perUnitMinor: null,
    });
    expect(ledger?.totalMinor).toBe(0);
  });

  it("counts the meters for a billing manager who holds no messaging or AI permission", async () => {
    const A = await academy("ulbill");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    const { ledger } = await tenancy.academyUsageLedger(A.billingOnly);
    expect(ledger).not.toBeNull();
    expect(ledger?.lines.filter((l) => l.unread)).toEqual([]);
    expect(ledger?.lines.find((l) => l.key === "whatsapp")?.used).toBe(0);
  });
});

describe("plan view overage (R1-73, ACA-840)", () => {
  it("is shown to billing managers on an active plan and to nobody else", async () => {
    const A = await academy("ulover");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    const owner = await tenancy.academyPlan(A.owner);
    expect(owner.overage?.currency).toBe("AED");
    expect(owner.overage?.totalMinor).toBe(0);
    expect((await tenancy.academyPlan(A.coach)).overage).toBeNull();
    expect((await tenancy.academyPlan(A.admin)).overage).toBeNull();
  });

  it("is null during a trial, which stops at its allowance", async () => {
    const A = await academy("ulovtrial");
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, A.owner);
    expect((await tenancy.academyPlan(A.owner)).overage).toBeNull();
  });
});
