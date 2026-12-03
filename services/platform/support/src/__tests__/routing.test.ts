import { describe, expect, it } from "vitest";
import { support, tenancy } from "~encore/clients";

import { routingOf } from "../modules/support/actions/routing.action";
import { supportWorld } from "../contracts/testing/test-world";

/* ACA-949: premium support routing follows the `premium_support` add-on, never a price or plan change. */
describe("routingOf", () => {
  it("is premium only for a plan that includes it or a running add-on", () => {
    expect(routingOf({ ok: true, via: "plan" })).toEqual({ premium: true, via: "plan" });
    expect(routingOf({ ok: true, via: "purchased" })).toEqual({ premium: true, via: "purchased" });
    expect(routingOf({ ok: true, via: "operator_grant" })).toEqual({
      premium: true,
      via: "operator_grant",
    });
    expect(routingOf({ ok: true, via: "provisioned" })).toEqual({ premium: false, via: null });
    expect(routingOf({ ok: false, reason: "not_included" })).toEqual({ premium: false, via: null });
  });
});

describe("GET /support/routing", () => {
  it("turns premium on while the academy holds the add-on, for that academy only", async () => {
    const A = await supportWorld("routa");
    const B = await supportWorld("routb");
    const before = await support.supportRouting({ authData: A.coach });
    // An operator grant names who made it, as a Platform Operator's usr_ id (tenancy add-ons.action.ts,
    // since c2a65f7778 "feat(tenancy): the entitlement store, the add-ons an academy has").
    await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "premium_support",
      source: "operator",
      by: A.operator.userID,
    });
    const after = await support.supportRouting({ authData: A.coach });
    expect(after).toEqual({ premium: true, via: before.premium ? before.via : "operator_grant" });
    // Another academy's routing is its own.
    expect((await support.supportRouting({ authData: B.coach })).premium).toBe(before.premium);
  });
});
