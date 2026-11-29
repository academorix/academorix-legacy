import { randomBytes } from "node:crypto";

import { withGlobal, withTenant } from "@academorix/db";
import { priceBookVersionAt } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { handleBillingWebhook } from "../actions/billing";
import { getOrm } from "../../../database/orm";

/*
 * Academorix subscription billing (L.39, BL 2.3) on the local fake provider: subscribing during
 * the trial carries the trial over, plan changes move the subscription in place, the signed
 * webhook drives dunning → plan status, and another academy sees and moves none of it.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Billing ${label}`,
    slug: testSlug(label),
    name: `Billing ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { ...t, owner, coach };
}

async function row(tenantId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ customer_ref: string; subscription_ref: string }[]>(
      `SELECT customer_ref, subscription_ref FROM tenant_subscriptions`,
    ),
  );
  return rows[0]!;
}

let clock = Math.floor(Date.now() / 1000);
function event(type: string, object: Record<string, unknown>, created = ++clock) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type,
    created,
    data: { object },
  });
  return handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("bla");
  B = await academy("blb");
});

describe("subscription billing", () => {
  it("before subscribing: configured (fake), no subscription; a coach can't manage it", async () => {
    expect(await tenancy.academyBilling({ authData: A.owner })).toEqual({
      configured: true,
      canManage: true,
      subscription: null,
      invoices: [],
      aiTopUps: {
        remaining: 0,
        nextExpiresAt: null,
        packs: [
          { id: "ai_100", credits: 100, price: { amountMinor: 5_900, currency: "AED" } },
          { id: "ai_500", credits: 500, price: { amountMinor: 24_900, currency: "AED" } },
          { id: "ai_2000", credits: 2_000, price: { amountMinor: 89_900, currency: "AED" } },
        ],
      },
      // Video Analytics packs: none on sale while billing.packs.video is off (the default).
      videoTopUps: { remaining: 0, nextExpiresAt: null, packs: [] },
    });
    expect((await tenancy.academyBilling({ authData: A.coach })).canManage).toBe(false);
    await expect(
      tenancy.subscribeAcademyPlan(
        { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
        { authData: A.coach },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("refuses Enterprise, an unknown interval and a foreign return URL", async () => {
    for (const bad of [
      { plan: "enterprise", interval: "month", ...urls },
      { plan: "pro", interval: "week", ...urls },
      { plan: "pro", interval: "month", ...urls, successUrl: "http://evil.example/x" },
    ])
      await expect(
        tenancy.subscribeAcademyPlan({ idempotencyKey: idem(), ...bad }, { authData: A.owner }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("subscribing during the trial carries it over and makes the plan active", async () => {
    const r = await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(r.checkoutUrl).toBe(urls.successUrl);
    expect(r.billing.subscription).toMatchObject({
      plan: "pro",
      interval: "month",
      status: "trialing",
    });
    expect(r.billing.subscription?.trialEnd).not.toBeNull();
    expect(r.plan).toMatchObject({ plan: "pro", status: "active", billingStatus: "trialing" });
    // Row 20.17: no sign-up country → the default book; the quote is pinned on the subscription.
    expect(r.plan.pricing).toEqual({
      billingCountry: null,
      priceBook: "high",
      version: priceBookVersionAt(new Date()).version,
      currency: "AED",
    });
    const pinned = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ price_book: string; price_book_version: number; currency: string }[]>(
        `SELECT price_book, price_book_version, currency FROM tenant_subscriptions`,
      ),
    );
    expect(pinned[0]).toEqual({
      price_book: "high",
      price_book_version: priceBookVersionAt(new Date()).version,
      currency: "AED",
    });
  });

  it("a plan change moves the subscription in place; the same plan again is refused", async () => {
    const r = await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "business", interval: "year", ...urls },
      { authData: A.owner },
    );
    expect(r.checkoutUrl).toBeNull();
    expect(r.billing.subscription).toMatchObject({
      plan: "business",
      interval: "year",
      status: "active",
    });
    expect(r.plan).toMatchObject({ plan: "business", status: "active" });
    await expect(
      tenancy.subscribeAcademyPlan(
        { idempotencyKey: idem(), plan: "business", interval: "year", ...urls },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("dunning: past_due warns, unpaid makes the academy read-only, paying again lifts it", async () => {
    const { customer_ref: customer, subscription_ref: id } = await row(A.tenantId);
    const sub = (status: string) => ({
      id,
      object: "subscription",
      customer,
      status,
      metadata: { tenant_id: A.tenantId, plan: "business", interval: "year" },
    });

    expect(
      await event("invoice.payment_failed", {
        id: "in_1",
        object: "invoice",
        customer,
        subscription_details: { metadata: { tenant_id: A.tenantId } },
      }),
    ).toMatchObject({ outcome: "applied" });
    expect(await event("customer.subscription.updated", sub("past_due"))).toMatchObject({
      outcome: "applied",
    });
    let plan = await tenancy.academyPlan({ authData: A.owner });
    expect(plan).toMatchObject({ status: "active", billingStatus: "past_due" });
    expect((await tenancy.academyBilling({ authData: A.owner })).subscription?.paymentFailed).toBe(
      true,
    );

    expect(await event("customer.subscription.updated", sub("unpaid"))).toMatchObject({
      outcome: "applied",
    });
    expect((await tenancy.academyPlan({ authData: A.owner })).status).toBe("read_only");
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: true });

    // An older event delivered late never overwrites the newer state.
    expect(await event("customer.subscription.updated", sub("active"), clock - 100)).toMatchObject({
      outcome: "stale",
    });
    expect((await tenancy.academyPlan({ authData: A.owner })).status).toBe("read_only");

    expect(
      await event("invoice.paid", {
        id: "in_1",
        object: "invoice",
        customer,
        parent: { subscription_details: { metadata: { tenant_id: A.tenantId } } },
      }),
    ).toMatchObject({ outcome: "applied" });
    expect(await event("customer.subscription.updated", sub("active"))).toMatchObject({
      outcome: "applied",
    });
    plan = await tenancy.academyPlan({ authData: A.owner });
    expect(plan).toMatchObject({ plan: "business", status: "active", billingStatus: "active" });
    expect((await tenancy.academyBilling({ authData: A.owner })).subscription?.paymentFailed).toBe(
      false,
    );
  });

  it("refuses unsigned / tampered deliveries", async () => {
    const body = JSON.stringify({
      id: "evt_x",
      type: "customer.subscription.updated",
      data: { object: { id: "sub_x" } },
    });
    expect(
      await handleBillingWebhook(body, signStripePayload(body, SECRET), undefined),
    ).toMatchObject({ status: 503 });
    expect(
      await handleBillingWebhook(`${body} `, signStripePayload(body, SECRET), SECRET),
    ).toMatchObject({ status: 400 });
  });

  it("refuses a live-mode event outside production (nothing is applied)", async () => {
    const body = JSON.stringify({
      id: "evt_livemode_x",
      type: "customer.subscription.updated",
      livemode: true,
      data: { object: { id: "sub_x" } },
    });
    expect(await handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET)).toMatchObject(
      { status: 200, outcome: "ignored" },
    );
  });

  it("is tenant-isolated: B sees nothing, and A's customer can't be moved under B's id", async () => {
    expect((await tenancy.academyBilling({ authData: B.owner })).subscription).toBeNull();
    const { customer_ref: customer, subscription_ref: id } = await row(A.tenantId);
    expect(
      await event("customer.subscription.deleted", {
        id,
        object: "subscription",
        customer,
        status: "canceled",
        metadata: { tenant_id: B.tenantId },
      }),
    ).toMatchObject({ outcome: "ignored" });
    expect((await tenancy.academyPlan({ authData: A.owner })).status).toBe("active");
    expect((await tenancy.academyPlan({ authData: B.owner })).status).toBe("trialing");
    // RLS fail-closed: no tenant set → no rows.
    const bare = await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM tenant_subscriptions`),
    );
    expect(Number(bare[0]!.n)).toBe(0);
  });
});
