import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { identity, support, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../../lib/testing";
import { dpaOf, leadStage } from "../../../support/actions/operator-console";
import { supportWorld, type SupportWorld } from "../../../../contracts/testing/test-world";

describe("leadStage", () => {
  const t = (status: string, planStatus: string | null, athletes: number | null = 0) => ({
    status,
    planStatus,
    athletes,
  });

  it("a paying or suspended academy is not a lead", () => {
    expect(leadStage(t("active", "active"), "active")).toBeNull();
    expect(leadStage(t("active", "trialing"), "past_due")).toBeNull();
    expect(leadStage(t("suspended", "trialing"), null)).toBeNull();
    expect(leadStage(t("active", "active"), null)).toBeNull();
  });

  it("stages: sign-up unfinished, trial without / with athletes, trial ended", () => {
    expect(leadStage(t("setup", null), null)).toBe("setup");
    expect(leadStage(t("active", "trialing", 0), null)).toBe("exploring");
    expect(leadStage(t("active", "trialing", 12), "canceled")).toBe("activated");
    expect(leadStage(t("active", "read_only"), null)).toBe("lapsed");
  });
});

/* drafts-findings-5, finding 2: the DPA an academy accepted, as the Ops academy page shows it. */
describe("dpaOf", () => {
  it("none recorded is null; a pre-record academy has no time or name", async () => {
    expect(await dpaOf(null)).toBeNull();
    expect(
      await dpaOf({ version: "v1.0 (pre-record)", acceptedAt: null, acceptedBy: null }),
    ).toEqual({
      version: "v1.0 (pre-record)",
      preRecord: true,
      acceptedAt: null,
      acceptedByName: null,
    });
  });

  it("names the member who accepted it (a name, never an address); a gone account has no name", async () => {
    const u = await identity.createUser({
      email: `${testSlug("dpa")}@example.test`,
      name: "Layla Haddad",
      password: null,
      givenName: "Layla",
      familyName: "Haddad",
    });
    const at = "2026-11-26T10:00:00.000Z";
    expect(await dpaOf({ version: "v1.0", acceptedAt: at, acceptedBy: u.userId })).toEqual({
      version: "v1.0",
      preRecord: false,
      acceptedAt: at,
      acceptedByName: "Layla Haddad",
    });
    expect(
      await dpaOf({ version: "v1.0", acceptedAt: at, acceptedBy: newPublicId("user") }),
    ).toMatchObject({ acceptedAt: at, acceptedByName: null });
  });
});

/* Feedback #62: the ops console's academy page and account actions — operator only, audited. */
describe("ops console (operator-console.ts)", () => {
  let W: SupportWorld;

  beforeAll(async () => {
    W = await supportWorld("supc");
  });

  it("anyone but an operator gets not_found", async () => {
    const as = { authData: W.owner };
    for (const call of [
      () => support.operatorTenant({ id: W.tenantId }, as),
      () => support.operatorLeads(as),
      () => support.operatorFlags(as),
      () => support.operatorHealth(as),
      () =>
        support.extendTrial(
          { id: W.tenantId, idempotencyKey: idem(), reason: "Owner asked for a week", days: 7 },
          as,
        ),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
  });

  it("the academy page shows counts and the plan's limits, an unknown id is not_found", async () => {
    const d = await support.operatorTenant({ id: W.tenantId }, { authData: W.operator });
    expect(d.tenant).toMatchObject({ id: W.tenantId, status: "active" });
    expect(d.tenant.createdAt).toEqual(expect.any(String));
    for (const o of d.owners) expect(o.emailMasked).toMatch(/^.•••@/);
    // The world's academy is provisioned by us, not signed up: no DPA acceptance is recorded.
    expect(d.dpa).toBeNull();
    await expect(
      support.operatorTenant({ id: "ten_nope" }, { authData: W.operator }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("change plan and extend trial need a reason, change the plan and land in the trail", async () => {
    const as = { authData: W.operator };
    await expect(
      support.changeTenantPlan(
        { id: W.tenantId, idempotencyKey: idem(), reason: "short", plan: "starter" },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    expect(
      await support.changeTenantPlan(
        { id: W.tenantId, idempotencyKey: idem(), reason: "Sales agreed Starter", plan: "starter" },
        as,
      ),
    ).toEqual({ plan: "starter" });
    const r = await support.extendTrial(
      { id: W.tenantId, idempotencyKey: idem(), reason: "Owner travelling this week", days: 7 },
      as,
    );
    expect(Date.parse(r.trialEndsAt)).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    const d = await support.operatorTenant({ id: W.tenantId }, as);
    expect(d.tenant).toMatchObject({ plan: "starter", planStatus: "trialing" });
    expect(d.tenant.limits.athletes).toBe(50);
    expect(d.log.map((e) => e.action)).toEqual(
      expect.arrayContaining(["plan.changed", "plan.trial_extended"]),
    );
  });

  it("a credit needs a billing customer; a note joins the trail", async () => {
    const as = { authData: W.operator };
    await expect(
      support.applyTenantCredit(
        {
          id: W.tenantId,
          idempotencyKey: idem(),
          reason: "Goodwill for the outage",
          amountMinor: 5000,
        },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await support.addOperatorNote(
      { id: W.tenantId, idempotencyKey: idem(), body: "Called the owner about onboarding" },
      as,
    );
    const d = await support.operatorTenant({ id: W.tenantId }, as);
    expect(d.log[0]).toMatchObject({ kind: "note", body: "Called the owner about onboarding" });
  });

  it("an academy invite needs the founder's email and creates their account", async () => {
    const as = { authData: W.operator };
    await expect(support.issueAcademyInvite({ email: "  " }, as)).rejects.toMatchObject({
      code: "invalid_argument",
    });
    await expect(
      support.issueAcademyInvite(
        { email: `${testSlug("fdr")}@example.test` },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const r = await support.issueAcademyInvite({ email: `${testSlug("fdr")}@example.test` }, as);
    expect(r.invite.status).toBe("open");
    expect(r.code.length).toBeGreaterThanOrEqual(22);
  });

  it("mark live: operator only, needs a reason, ends setup mode, audited in the trail, idempotent", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "pilot group",
      slug: testSlug("pilot"),
      name: "Pilot academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: { onlinePayments: false },
      scopeConfig: { enabled: ["academy", "team"] },
      setupMode: true,
    });
    const setupMode = async () =>
      (await tenancy.tenantSummaries({ ids: [t.tenantId] })).tenants[0]?.setupMode;
    expect(await setupMode()).toBe(true);
    // The ops console reads the lifecycle from the academy itself: setting up, nobody marked it.
    const before = await support.operatorTenant({ id: t.tenantId }, { authData: W.operator });
    expect(before.tenant).toMatchObject({ live: false, liveAt: null });
    expect(before.liveMarkedBy).toBeNull();
    // Not an operator (an academy's own owner): not_found, nothing changes.
    await expect(
      support.markAcademyLive(
        { id: t.tenantId, idempotencyKey: idem(), reason: "Pilot go-live approved" },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const as = { authData: W.operator };
    await expect(
      support.markAcademyLive({ id: t.tenantId, idempotencyKey: idem(), reason: "short" }, as),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      support.markAcademyLive(
        { id: "ten_nope", idempotencyKey: idem(), reason: "Pilot go-live approved" },
        as,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await setupMode()).toBe(true);

    const r = await support.markAcademyLive(
      { id: t.tenantId, idempotencyKey: idem(), reason: "Pilot go-live approved" },
      as,
    );
    expect(r.changed).toBe(true);
    expect(Date.parse(r.liveAt)).toBeLessThanOrEqual(Date.now());
    expect(await setupMode()).toBe(false);
    const d = await support.operatorTenant({ id: t.tenantId }, as);
    expect(d.log.filter((e) => e.action === "academy.went_live")).toHaveLength(1);
    // The page and the list now say live, since when and who marked it (owner finding 2026-11-11:
    // the list kept "Trial" and the page kept offering Mark live).
    expect(d.tenant).toMatchObject({ live: true, liveAt: r.liveAt });
    expect(d.liveMarkedBy).toMatchObject({ operatorName: "Sam Support" });
    const { tenants } = await support.operatorTenants(as);
    expect(tenants.find((x) => x.id === t.tenantId)).toMatchObject({
      live: true,
      liveAt: r.liveAt,
    });
    // Again (a new key): unchanged, the first moment stands, no second trail entry.
    const again = await support.markAcademyLive(
      { id: t.tenantId, idempotencyKey: idem(), reason: "Pilot go-live approved" },
      as,
    );
    expect(again).toEqual({ liveAt: r.liveAt, changed: false });
    const d2 = await support.operatorTenant({ id: t.tenantId }, as);
    expect(d2.log.filter((e) => e.action === "academy.went_live")).toHaveLength(1);
  });

  it("a support-access request only notifies the owners and is recorded", async () => {
    const as = { authData: W.operator };
    const r = await support.requestSupportAccess(
      { id: W.tenantId, idempotencyKey: idem(), reason: "Invoices look duplicated" },
      as,
    );
    expect(r.notified).toBeGreaterThanOrEqual(0);
    const d = await support.operatorTenant({ id: W.tenantId }, as);
    expect(d.log.some((e) => e.action === "support_access.requested")).toBe(true);
    // Asking opens nothing: no grant exists until an owner gives one.
    expect(d.grants).toEqual([]);
  });

  it("leads, flags and health answer the operator", async () => {
    const as = { authData: W.operator };
    const { flags } = await support.operatorFlags(as);
    expect(flags.length).toBeGreaterThan(0);
    const h = await support.operatorHealth(as);
    expect(h.deliveries).not.toBeNull();
    // ACA-721: the SMS Verify code length check rides along (lengths only).
    expect(h.smsCode).toMatchObject({ expected: 6 });
    const { leads } = await support.operatorLeads(as);
    expect(Array.isArray(leads)).toBe(true);
  });
});
