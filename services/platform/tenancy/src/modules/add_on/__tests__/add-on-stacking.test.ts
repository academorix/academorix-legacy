import { ACADEMY_PLANS } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "../../../../../../lib/testing";

/*
 * Stacking governance (P23, ACA-769): the console's comparison of the academy's add-ons with the
 * plan that includes them, and the internal read Ops uses. Real tenancy endpoints.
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
  return {
    ...t,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    coach: { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) },
  };
}

const failure = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? "error",
  );

describe("add-on stacking (ACA-769)", () => {
  it("compares the running add-ons with the self-serve plan that includes them", async () => {
    const A = await academy("stk");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    expect((await tenancy.academyAddOnStacking({}, A.owner)).offer).toBeNull();

    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "white_label" });
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "live_streaming" });
    const s = await tenancy.academyAddOnStacking({}, A.owner);
    expect(s.plan).toBe("pro");
    expect(s.offer?.plan).toBe("business");
    expect(s.offer?.addOns).toEqual(["white_label"]);
    expect(s.offer?.gapMonthlyMinor).toBe(
      s.offer!.planMonthlyMinor - ACADEMY_PLANS.pro.monthlyPriceMinor,
    );
    expect(s.offer?.stackedMonthlyMinor).toBeGreaterThan(0);
    // The console offers self-serve plans only: Enterprise (which includes live streaming) is not listed.
    expect(s.offers.map((o) => o.plan)).toEqual(["business"]);

    // Checkout: an add-on about to be bought counts too.
    const cart = await tenancy.academyAddOnStacking({ adding: ["email_sender"] }, A.owner);
    expect(cart.offer?.addOns).toEqual(["white_label", "email_sender"]);
    expect(cart.offer!.stackedMonthlyMinor).toBeGreaterThan(s.offer!.stackedMonthlyMinor);
  });

  it("Ops sees every higher plan, Enterprise at its from price", async () => {
    const A = await academy("stkops");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "live_streaming" });
    const s = await tenancy.academyAddOnStackingInternal({ tenantId: A.tenantId });
    expect(s.offers.map((o) => o.plan)).toEqual(["enterprise"]);
    expect(s.offer?.addOns).toEqual(["live_streaming"]);
  });

  it("refuses a member without billing access and an unknown add-on", async () => {
    const A = await academy("stkperm");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    expect(await failure(tenancy.academyAddOnStacking({}, A.coach))).toBe("permission_denied");
    expect(await failure(tenancy.academyAddOnStacking({ adding: ["nope"] }, A.owner))).toBe(
      "invalid_argument",
    );
  });

  it("a plan that already includes the add-ons has nothing to compare", async () => {
    const A = await academy("stkbiz");
    await tenancy.setAcademyPlan({ plan: "business", status: "active" }, A.owner);
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "white_label" });
    const s = await tenancy.academyAddOnStacking({}, A.owner);
    expect(s.plan).toBe("business");
    expect(s.offer).toBeNull();
    expect(s.offers).toEqual([]);
  });
});
