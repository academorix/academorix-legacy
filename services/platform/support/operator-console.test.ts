import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { idem } from "../../lib/testing";
import { leadStage } from "./operator-console";
import { supportWorld, type SupportWorld } from "./test-world";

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
    const { leads } = await support.operatorLeads(as);
    expect(Array.isArray(leads)).toBe(true);
  });
});
