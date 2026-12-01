import { randomBytes } from "node:crypto";

import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { withTenant } from "@academorix/db";
import {
  FOUNDING_OFFER_DEFAULTS,
  STRIPE_TRIAL_MAX_DAYS,
  STRIPE_TRIAL_MIN_HOURS,
} from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { handleBillingWebhook } from "../modules/billing/actions/billing.action";
import { customerIdempotencyKey } from "../modules/billing/services/billing-provider.service";
import { db } from "../infra/database";
import { fakeStripeBilling } from "./fake-stripe-billing";
import {
  attachClaimToTenant,
  claimFoundingPlace,
  offersHeld,
  overrideOfferClock,
  releaseClaim,
  withOfferLock,
} from "../modules/founding/services/founding-grants.service";
import { overrideFoundingTerms } from "../modules/founding/services/founding-terms.service";
import { getOrm } from "../database/orm";

/*
 * ACA-2161: the four follow-ups of the CTO read of ACA-2135, one test each, on the billing test
 * double (no real Stripe call):
 *   1. a repeating coupon waits out the trial and goes onto the subscription when charging starts;
 *   2. the checkout's trial end is held inside Stripe's limits (48 hours to 730 days);
 *   3. a founding place is claimed before the academy exists, and given back if provisioning fails;
 *   4. the Stripe Customer an Ops coupon opens carries an Idempotency-Key.
 * Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

beforeAll(() => {
  overrideOfferClock(() => new Date("2026-11-20T09:00:00Z"));
  overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS);
});
afterAll(() => {
  overrideOfferClock(null);
  overrideFoundingTerms(null);
});

async function freeAllOfferPlaces(): Promise<void> {
  await db.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE cleared_at IS NULL`;
  await db.exec`
    UPDATE academy_invites SET revoked_at = now()
     WHERE offer IS NOT NULL AND redeemed_at IS NULL AND revoked_at IS NULL`;
}
beforeEach(freeAllOfferPlaces);
afterAll(freeAllOfferPlaces);

let billing: ReturnType<typeof fakeStripeBilling> | undefined;
afterEach(() => {
  billing?.restore();
  billing = undefined;
  vi.restoreAllMocks();
});

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Follow-up ${label}`,
    slug: testSlug(label),
    name: `Follow-up ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    country: "AE",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { ...t, owner };
}

const subscriptionRow = async (tenantId: string) =>
  (
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<
        {
          customer_ref: string | null;
          subscription_ref: string | null;
          coupon_ref: string | null;
          coupon_applied_at: Date | null;
        }[]
      >(
        `SELECT customer_ref, subscription_ref, coupon_ref, coupon_applied_at FROM tenant_subscriptions`,
      ),
    )
  )[0]!;

let clock = Math.floor(Date.now() / 1000);
const event = (type: string, object: Record<string, unknown>) => {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type,
    created: ++clock,
    data: { object },
  });
  return handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
};

describe("ACA-2161 item 1: the coupon waits out the trial", () => {
  it("a checkout with a trial does not carry the coupon; the trial's end puts it on the subscription, once", async () => {
    const A = await academy("fu1");
    billing = fakeStripeBilling();
    // Applied during the standard no-card trial: accepted, and it waits on the billing record.
    const r = await tenancy.opsApplyCoupon({
      id: A.tenantId,
      percentOff: 50,
      months: 3,
      key: idem(),
    });
    expect(r.appliesTo).toBe("checkout");
    expect(billing.calls("applyCoupon")).toEqual([]);

    // The academy adds a card inside its trial: the checkout carries a trial, so not the coupon.
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    const [checkout] = billing.calls("checkout");
    expect(checkout?.trialEnd).toBeTruthy();
    expect(checkout?.couponRef ?? null).toBeNull();
    const waiting = await subscriptionRow(A.tenantId);
    expect(waiting.coupon_ref).toBe(r.couponRef);
    expect(waiting.coupon_applied_at).toBeNull();

    // Still trialing: nothing is applied however many events arrive.
    const sub = (status: string, trialEnd: number) => ({
      id: waiting.subscription_ref,
      object: "subscription",
      customer: waiting.customer_ref,
      status,
      trial_end: trialEnd,
      metadata: { tenant_id: A.tenantId, plan: "pro", interval: "month" },
    });
    const now = Math.floor(Date.now() / 1000);
    await event("customer.subscription.updated", sub("trialing", now + 5 * 86_400));
    expect(billing.calls("applyCoupon")).toEqual([]);

    // The trial ends and charging starts: the coupon goes onto the subscription.
    await event("customer.subscription.updated", sub("active", now - 60));
    expect(billing.calls("applyCoupon")).toEqual([
      {
        subscriptionRef: waiting.subscription_ref,
        couponRef: r.couponRef,
        idempotencyKey: `${A.tenantId}:coupon-apply:${r.couponRef}`,
      },
    ]);
    expect((await subscriptionRow(A.tenantId)).coupon_applied_at).not.toBeNull();

    // Later events do not apply it again.
    await event("customer.subscription.updated", sub("active", now - 60));
    expect(billing.calls("applyCoupon")).toHaveLength(1);
  });

  it("on a subscription that is still trialing the coupon is accepted and waits (appliesTo trial_end)", async () => {
    const A = await academy("fu1b");
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    const r = await tenancy.opsApplyCoupon({
      id: A.tenantId,
      percentOff: 20,
      months: 6,
      key: idem(),
    });
    expect(r.appliesTo).toBe("trial_end");
    expect(billing.calls("applyCoupon")).toEqual([]);
    expect((await subscriptionRow(A.tenantId)).coupon_applied_at).toBeNull();
  });
});

describe("ACA-2161 item 2: the trial end stays inside Stripe's limits", () => {
  const trialEndOf = () => {
    const [c] = billing!.calls("checkout");
    return new Date(c!.trialEnd as Date).getTime();
  };

  it("a first charge less than 48 hours away moves out to 48 hours", async () => {
    const A = await academy("fu2a");
    await tenancy.opsSetFoundingOffer({ id: A.tenantId, offer: KEY, operatorId: "usr_op" });
    // The free months (and so the trial) end in an hour, and the notice went out long ago.
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE tenant_plans
            SET offer_granted_at = now() - interval '12 months' + interval '1 hour',
                offer_notice_sent_at = now() - interval '60 days',
                trial_ends_at = now() + interval '1 hour'`,
      ),
    );
    billing = fakeStripeBilling();
    const before = Date.now();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    const end = trialEndOf();
    expect(end).toBeGreaterThanOrEqual(before + STRIPE_TRIAL_MIN_HOURS * HOUR - 1_000);
    expect(end).toBeLessThanOrEqual(Date.now() + STRIPE_TRIAL_MIN_HOURS * HOUR + 1_000);
  });

  it("a first charge more than 730 days away is held at 730 days", async () => {
    const A = await academy("fu2b");
    await tenancy.opsSetFoundingOffer({ id: A.tenantId, offer: KEY, operatorId: "usr_op" });
    // A grant dated far ahead (free months + notice reach past Stripe's trial limit).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `UPDATE tenant_plans
            SET offer_granted_at = now() + interval '400 days',
                offer_notice_sent_at = now() - interval '60 days'`,
      ),
    );
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    const end = trialEndOf();
    expect(end).toBeLessThanOrEqual(Date.now() + STRIPE_TRIAL_MAX_DAYS * DAY + 1_000);
    expect(end).toBeGreaterThan(Date.now() + (STRIPE_TRIAL_MAX_DAYS - 1) * DAY);
  });
});

describe("ACA-2161 item 3: the founding claim is made before the academy and compensated", () => {
  const held = () => withOfferLock(KEY, (tx) => offersHeld(tx, KEY));
  const claim = () => claimFoundingPlace(null, "usr_test", FOUNDING_OFFER_DEFAULTS, new Date());

  it("a claim names no academy at first; releasing it gives the place back", async () => {
    const before = await held();
    const c = await claim();
    expect(c.offer).toBe(KEY);
    expect(await held()).toBe(before + 1);
    expect(await releaseClaim(c.grantId!)).toBe(true);
    expect(await held()).toBe(before);
    // Releasing twice is a no-op.
    expect(await releaseClaim(c.grantId!)).toBe(false);
  });

  it("once the academy exists the claim names it, and a place an academy holds is never released", async () => {
    const A = await academy("fu3");
    const before = await held();
    const c = await claim();
    await attachClaimToTenant(c.grantId!, A.tenantId);
    expect(await releaseClaim(c.grantId!)).toBe(false);
    expect(await held()).toBe(before + 1);
    const g = await db.queryRow<{ tenant_id: string | null }>`
      SELECT tenant_id FROM founding_offer_grants WHERE id = ${c.grantId!}`;
    expect(g?.tenant_id).toBe(A.tenantId);
  });
});

describe("ACA-2161 item 4: the Customer an Ops coupon opens has an Idempotency-Key", () => {
  it("createCustomer carries the academy's customer key; a retried Ops action opens no second Customer", async () => {
    const A = await academy("fu4");
    billing = fakeStripeBilling();
    const key = idem();
    await tenancy.opsApplyCoupon({ id: A.tenantId, percentOff: 30, months: 2, key });
    await tenancy.opsApplyCoupon({ id: A.tenantId, percentOff: 30, months: 2, key });
    expect(billing.calls("createCustomer")).toEqual([
      expect.objectContaining({
        tenantId: A.tenantId,
        idempotencyKey: customerIdempotencyKey(A.tenantId),
      }),
    ]);
    // The checkout that follows reuses the Customer: no second one.
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("createCustomer")).toHaveLength(1);
  });

  it("the checkout path names the same key", async () => {
    const A = await academy("fu4b");
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("createCustomer")[0]?.idempotencyKey).toBe(
      customerIdempotencyKey(A.tenantId),
    );
  });
});
