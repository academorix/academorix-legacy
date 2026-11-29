import { randomBytes } from "node:crypto";

import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { handleBillingWebhook } from "../../billing/actions/billing";
import { topUpSessionForm } from "../../billing/services/billing-provider";
import { getOrm } from "../../../database/orm";

/*
 * AI top-up packs (row 20.32) on the local fake provider: only billing managers with a paid plan
 * buy; the fake grants at once; a replayed key or webhook grants once; credits are spent oldest-
 * expiring first; the signed webhook grants only for the academy's own customer; another academy
 * sees none of it.
 */

const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?topup=done",
  cancelUrl: "https://app.academorix.test/settings/billing?topup=cancelled",
};

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Top-up ${label}`,
    slug: testSlug(label),
    name: `Top-up ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "starter", status: "trialing" }, { authData: owner });
  return { ...t, owner, coach };
}

const buy = (who: ReturnType<typeof authAs>, pack = "ai_100", key = idem()) =>
  tenancy.buyAiTopUp({ idempotencyKey: key, pack, ...urls }, { authData: who });

const balance = async (who: ReturnType<typeof authAs>) =>
  (await tenancy.aiTopUpBalance({}, { authData: who })).remaining;

async function customerOf(tenantId: string) {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ customer_ref: string }[]>(`SELECT customer_ref FROM tenant_subscriptions`),
  );
  return rows[0]!.customer_ref;
}

function sessionEvent(object: Record<string, unknown>) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type: "checkout.session.completed",
    created: Math.floor(Date.now() / 1000),
    data: { object: { object: "checkout.session", ...object } },
  });
  return handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("tua");
  B = await academy("tub");
});

describe("AI top-up packs", () => {
  it("needs settings.billing.manage, a known pack and a paid plan", async () => {
    await expect(buy(A.coach)).rejects.toMatchObject({ code: "permission_denied" });
    await expect(buy(A.owner, "ai_7")).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(buy(A.owner)).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("the fake provider grants at once; the same key grants once", async () => {
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "starter", interval: "month", ...urls },
      { authData: A.owner },
    );
    const key = idem();
    const r = await buy(A.owner, "ai_100", key);
    expect(r).toMatchObject({ checkoutUrl: urls.successUrl, granted: true });
    expect(r.aiTopUps.remaining).toBe(100);
    expect(r.aiTopUps.nextExpiresAt).not.toBeNull();
    await buy(A.owner, "ai_100", key);
    expect(await balance(A.owner)).toBe(100);
    expect((await tenancy.academyBilling({ authData: A.coach })).aiTopUps.remaining).toBe(100);
  });

  it("spends one credit per consume, oldest-expiring first, and stops at zero", async () => {
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO ai_credit_top_ups
           (tenant_id, pack, credits, amount_minor, currency, source_ref, purchased_at, expires_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'ai_100', 1, 0, 'AED',
                 ?, now() - interval '11 months', now() + interval '1 month'),
                (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'ai_100', 5, 0, 'AED',
                 ?, now() - interval '13 months', now() - interval '1 month')`,
        [`cs_test_soon_${idem()}`, `cs_test_expired_${idem()}`],
      ),
    );
    expect(await balance(A.owner)).toBe(101); // the expired pack never counts
    expect(await tenancy.consumeAiTopUp({}, { authData: A.coach })).toEqual({
      consumed: true,
      spent: 1,
    });
    const soon = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ used: number }[]>(
        `SELECT used FROM ai_credit_top_ups WHERE source_ref LIKE 'cs_test_soon_%'`,
      ),
    );
    expect(soon[0]!.used).toBe(1);
    expect(await balance(A.owner)).toBe(100);
    expect(await tenancy.consumeAiTopUp({}, { authData: B.coach })).toEqual({
      consumed: false,
      spent: 0,
    });
  });

  it("spends a count across packs, oldest-expiring first; a short balance spends what is left", async () => {
    // ADR 0038 §8: one step's credits past the plan allowance (100 left from the test above).
    expect(await tenancy.consumeAiTopUp({ count: 30 }, { authData: A.coach })).toEqual({
      consumed: true,
      spent: 30,
    });
    expect(await balance(A.owner)).toBe(70);
    expect(await tenancy.consumeAiTopUp({ count: 500 }, { authData: A.coach })).toEqual({
      consumed: false,
      spent: 70,
    });
    expect(await balance(A.owner)).toBe(0);
  });

  it("the signed webhook grants a paid session once, for its own customer", async () => {
    const customer = await customerOf(A.tenantId);
    const session = {
      id: `cs_test_${randomBytes(8).toString("hex")}`,
      customer,
      payment_status: "paid",
      amount_total: 24_900,
      currency: "aed",
      metadata: { tenant_id: A.tenantId, kind: "ai_top_up", pack: "ai_500" },
    };
    expect(await sessionEvent({ ...session, payment_status: "unpaid" })).toMatchObject({
      outcome: "ignored",
    });
    expect(await sessionEvent(session)).toMatchObject({ status: 200, outcome: "applied" });
    expect(await sessionEvent(session)).toMatchObject({ status: 200, outcome: "ignored" });
    expect(await balance(A.owner)).toBe(500); // the 100 left were spent by the count test above
    // Metadata naming B never grants on A's customer.
    expect(
      await sessionEvent({
        ...session,
        id: `cs_test_${randomBytes(8).toString("hex")}`,
        metadata: { ...session.metadata, tenant_id: B.tenantId },
      }),
    ).toMatchObject({ outcome: "ignored" });
    expect(await balance(B.owner)).toBe(0);
  });

  it("builds a one-time Checkout priced inline in minor units, with no tax added", () => {
    const form = topUpSessionForm({
      customerRef: "cus_1",
      tenantId: "ten_1",
      pack: "ai_500",
      credits: 500,
      amountMinor: 24_900,
      currency: "AED",
      purchasedBy: "usr_1",
      ...urls,
      idempotencyKey: "k",
    });
    expect(form).toMatchObject({
      mode: "payment",
      "line_items[0][price_data][currency]": "aed",
      "line_items[0][price_data][unit_amount]": 24_900,
      "line_items[0][price_data][tax_behavior]": "exclusive",
      "metadata[kind]": "ai_top_up",
      "metadata[pack]": "ai_500",
      "metadata[tenant_id]": "ten_1",
    });
    // Figentra is not VAT-registered (owner, 2026-11-14): no automatic tax, no tax rate.
    expect(Object.keys(form).filter((k) => /automatic_tax|tax_rates/.test(k))).toEqual([]);
  });
});
