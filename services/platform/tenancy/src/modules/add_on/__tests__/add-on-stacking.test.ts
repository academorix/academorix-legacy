import { ACADEMY_PLANS } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import { getOrm } from "../../../database/orm";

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
    // ACA-2492: only Enterprise includes it, and the academy is offered self-serve plans only, so
    // what it sees is nothing: Ops must not read the Enterprise line as the academy's.
    expect(s.shown).toBeNull();
    expect((await tenancy.academyAddOnStacking({}, A.owner)).offer).toBeNull();
  });

  it("Ops reads what the academy sees as `shown`, the same answer as the academy's own read", async () => {
    const A = await academy("stkshown");
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "white_label" });
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "live_streaming" });
    const own = await tenancy.academyAddOnStacking({}, A.owner);
    const ops = await tenancy.academyAddOnStackingInternal({ tenantId: A.tenantId });
    expect(ops.shown).toEqual(own.offer);
    expect(ops.shown?.plan).toBe("business");
    // Ops still sees every plan, Enterprise included.
    expect(ops.offers.map((o) => o.plan)).toEqual(["business", "enterprise"]);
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

const DAY_MS = 86_400_000;
const OPERATOR = "usr_ops_stacking_test";

/** The academy's exception row, read under its own tenant (RLS), or undefined. */
const exceptionRow = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<{ reason: string; ends_at: string; set_by: string }[]>(
      `SELECT reason, ends_at, set_by FROM add_on_stacking_exceptions`,
    );
    return r;
  });

describe("Ops stacking exceptions per academy (ACA-2492)", () => {
  async function stacked(tag: string) {
    const A = await academy(tag);
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, A.owner);
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "white_label" });
    return A;
  }

  it("an exception hides the academy's own comparison; Ops still sees it and the exception", async () => {
    const A = await stacked("stkexc");
    expect((await tenancy.academyAddOnStacking({}, A.owner)).offer?.plan).toBe("business");

    const before = Date.now();
    const r = await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: 30,
      reason: "Sales call on 29 Nov: moving to Business next month",
      operatorId: OPERATOR,
    });
    expect(r.changed).toBe(true);
    expect(r.before).toBeNull();
    expect(r.exception).toMatchObject({
      reason: "Sales call on 29 Nov: moving to Business next month",
      setBy: OPERATOR,
    });
    const ends = Date.parse(r.exception?.endsAt ?? "");
    expect(ends).toBeGreaterThanOrEqual(before + 30 * DAY_MS - 60_000);
    expect(ends).toBeLessThanOrEqual(Date.now() + 30 * DAY_MS + 60_000);

    // The academy's own read (Settings > Plan, checkout): nothing to compare, the cart included.
    expect(await tenancy.academyAddOnStacking({}, A.owner)).toEqual({
      plan: null,
      offer: null,
      offers: [],
    });
    expect(
      (await tenancy.academyAddOnStacking({ adding: ["email_sender"] }, A.owner)).offer,
    ).toBeNull();

    // Ops: the full comparison, and the exception beside it.
    const ops = await tenancy.academyAddOnStackingInternal({ tenantId: A.tenantId });
    expect(ops.offer?.plan).toBe("business");
    expect(ops.exception?.endsAt).toBe(r.exception?.endsAt);
    // What the academy sees while it runs: nothing.
    expect(ops.shown).toBeNull();
  });

  it("setting again replaces the end; clearing brings the comparison back", async () => {
    const A = await stacked("stkexc2");
    const first = await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: 7,
      reason: "Contract price being agreed with sales",
      operatorId: OPERATOR,
    });
    const second = await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: 90,
      reason: "Contract signed, review at renewal",
      operatorId: OPERATOR,
    });
    expect(first.exception).not.toBeNull();
    expect(second.before?.endsAt).toBe(first.exception?.endsAt);
    expect(Date.parse(second.exception?.endsAt ?? "")).toBeGreaterThan(
      Date.parse(first.exception?.endsAt ?? ""),
    );
    expect((await exceptionRow(A.tenantId))?.reason).toBe("Contract signed, review at renewal");

    const cleared = await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: null,
      reason: "Exception no longer needed",
      operatorId: OPERATOR,
    });
    expect(cleared).toMatchObject({ exception: null, changed: true });
    expect(cleared.before?.endsAt).toBe(second.exception?.endsAt);
    expect(await exceptionRow(A.tenantId)).toBeUndefined();
    expect((await tenancy.academyAddOnStacking({}, A.owner)).offer?.plan).toBe("business");

    // Clearing again changes nothing (nothing for the Support Service to record).
    const again = await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: null,
      reason: "Exception no longer needed",
      operatorId: OPERATOR,
    });
    expect(again).toEqual({ exception: null, before: null, changed: false });
  });

  it("a lapsed exception counts for nothing", async () => {
    const A = await stacked("stkexc3");
    await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: 1,
      reason: "Short pause while the owner decides",
      operatorId: OPERATOR,
    });
    // The clock has passed its end (moved back in the row: the table refuses an end before the set time).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE add_on_stacking_exceptions
            SET set_at = now() - interval '3 days', ends_at = now() - interval '1 day'`,
      ),
    );
    expect((await tenancy.academyAddOnStacking({}, A.owner)).offer?.plan).toBe("business");
    const ops = await tenancy.academyAddOnStackingInternal({ tenantId: A.tenantId });
    expect(ops.exception).toBeNull();
    expect(ops.shown?.plan).toBe("business");
    const cleared = await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: null,
      reason: "Tidy the lapsed exception",
      operatorId: OPERATOR,
    });
    expect(cleared.changed).toBe(false);
    expect(await exceptionRow(A.tenantId)).toBeUndefined();
  });

  it("refuses a length outside 1–365 days and a set without a reason or operator", async () => {
    const A = await stacked("stkexc4");
    for (const days of [0, -3, 2.5, 366])
      expect(
        await failure(
          tenancy.opsSetStackingException({
            tenantId: A.tenantId,
            days,
            reason: "A reason long enough",
            operatorId: OPERATOR,
          }),
        ),
      ).toBe("invalid_argument");
    const missing: [reason: string, operatorId: string][] = [
      ["   ", OPERATOR],
      ["x".repeat(2001), OPERATOR],
      ["A reason long enough", " "],
    ];
    for (const [reason, operatorId] of missing)
      expect(
        await failure(
          tenancy.opsSetStackingException({ tenantId: A.tenantId, days: 30, reason, operatorId }),
        ),
      ).toBe("invalid_argument");
    expect(await exceptionRow(A.tenantId)).toBeUndefined();
  });

  it("one academy's exception never reaches another", async () => {
    const A = await stacked("stkexc5a");
    const B = await stacked("stkexc5b");
    await tenancy.opsSetStackingException({
      tenantId: A.tenantId,
      days: 30,
      reason: "Only for academy A",
      operatorId: OPERATOR,
    });
    expect((await tenancy.academyAddOnStacking({}, B.owner)).offer?.plan).toBe("business");
    expect(
      (await tenancy.academyAddOnStackingInternal({ tenantId: B.tenantId })).exception,
    ).toBeNull();
    expect(await exceptionRow(B.tenantId)).toBeUndefined();
  });
});
