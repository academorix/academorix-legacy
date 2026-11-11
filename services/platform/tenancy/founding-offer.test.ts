import { withTenant } from "@academorix/db";
import { ACADEMY_PLANS } from "@academorix/domain";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { redeemAcademyInvite } from "./academy-invites";
import { fakeStripeBilling } from "./fake-stripe-billing";
import { getOrm } from "./orm";

/*
 * Founding offers (backlog L13): an operator attaches `founding_2026` to an academy invite; the
 * academy founded with it is charged Pro at AED 249 a month (not the AED 449 list price) and its
 * plan view carries the offer for the plan step. Any other plan, or no offer, is list price.
 * Needs the Encore runtime (`encore test`).
 */

const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

async function academy(label: string, offer: string | null) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Offer ${label}`,
    slug: testSlug(label),
    name: `Offer ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  // What founding with an offer invite writes (signup.ts), without the whole sign-up path.
  await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
    em.execute(`UPDATE tenant_plans SET offer = ?, offer_granted_at = now()`, [offer]),
  );
  return { ...t, owner };
}

let billing: ReturnType<typeof fakeStripeBilling>;
afterEach(() => billing?.restore());

describe("founding offer on the invite", () => {
  it("is stored with the invite, listed for operators, and handed back on redemption", async () => {
    const email = `${testSlug("offer")}@example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: "founding_2026",
    });
    expect(invite.offer).toBe("founding_2026");
    const listed = (await tenancy.opsListAcademyInvites()).invites.find((i) => i.id === invite.id);
    expect(listed?.offer).toBe("founding_2026");
    await expect(redeemAcademyInvite(code, "usr_founder", email)).resolves.toEqual({
      id: invite.id,
      offer: "founding_2026",
    });
  });

  it("an invite without an offer redeems with none; an unknown offer is refused at issue", async () => {
    const email = `${testSlug("nooffer")}@example.test`;
    const { code } = await tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", email });
    expect((await redeemAcademyInvite(code, "usr_founder", email)).offer).toBeNull();
    for (const offer of ["free_forever", "PRO", "__proto__"])
      await expect(
        tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", offer }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("founding offer at checkout", () => {
  let O: Awaited<ReturnType<typeof academy>>;
  let L: Awaited<ReturnType<typeof academy>>;
  beforeAll(async () => {
    O = await academy("ofr", "founding_2026");
    L = await academy("lst", null);
  });

  it("the plan view carries the offer for the plan step", async () => {
    const plan = await tenancy.academyPlan({ authData: O.owner });
    expect(plan.offer).toEqual({
      key: "founding_2026",
      plan: "pro",
      monthly: { amountMinor: 24_900, currency: "AED" },
      lockMonths: 12,
      applies: true,
    });
    expect((await tenancy.academyPlan({ authData: L.owner })).offer).toBeNull();
  });

  it("charges Pro at the offer price, monthly and yearly", async () => {
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: O.owner },
    );
    const [month] = billing.calls("price");
    expect(month).toMatchObject({ plan: "pro", interval: "month", amountMinor: 24_900 });
    billing.restore();

    const Y = await academy("ofy", "founding_2026");
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "year", ...urls },
      { authData: Y.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({ interval: "year", amountMinor: 298_800 });
  });

  it("charges list price for another plan, and with no offer", async () => {
    const S = await academy("ofs", "founding_2026");
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "business", interval: "month", ...urls },
      { authData: S.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({
      plan: "business",
      amountMinor: ACADEMY_PLANS.business.monthlyPriceMinor,
    });
    billing.restore();
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: L.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({
      plan: "pro",
      amountMinor: ACADEMY_PLANS.pro.monthlyPriceMinor,
    });
  });
});
