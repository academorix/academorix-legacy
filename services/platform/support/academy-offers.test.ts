import { withGlobal, withTenant } from "@academorix/db";
import { FOUNDING_OFFER_DEFAULTS, offerLockedUntil } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { support, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { OperatorTenantLogRow } from "./entities";
import { getOrm } from "./orm";
import { supportWorld, type SupportWorld } from "./test-world";

import { fakeStripeBilling } from "../tenancy/fake-stripe-billing";
import {
  COUPON_CHECKOUT_OPEN_MESSAGE,
  COUPON_DURING_TRIAL_MESSAGE,
} from "../tenancy/founding-offer-ops";
import { overrideFoundingTerms } from "../tenancy/founding-terms";
import { getOrm as tenancyOrm } from "../tenancy/orm";

/*
 * ACA-2135 (owner scope, 23 Nov 2026): from Ops, per academy — grant founding, apply a coupon,
 * extend a free period. Each is for operators only (the roster's `billing` capability and the
 * second factor; anyone else gets `not_found`), needs a reason, and writes an audit row with that
 * reason in the academy's log and the operator trail. The Stripe side runs on the billing
 * adapter's test double (no live call). The places are pinned wide here (a test seam) so the
 * other founding suites' places never refuse this one's grant.
 * Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const DAY_MS = 86_400_000;
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

let W: SupportWorld;
let billing: ReturnType<typeof fakeStripeBilling> | undefined;

beforeAll(async () => {
  overrideFoundingTerms({ ...FOUNDING_OFFER_DEFAULTS, maxGrants: 100 });
  W = await supportWorld("supao");
});
afterAll(() => overrideFoundingTerms(null));
afterEach(() => {
  billing?.restore();
  billing = undefined;
  vi.restoreAllMocks();
});

/** A trialing academy (no card) and its owner. */
async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
    country: "AE",
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { tenantId: t.tenantId, owner };
}

/** The trial is over and the academy pays (or can be charged): plan `active`, no free period. */
const endTrial = async (tenantId: string) =>
  withTenant(await tenancyOrm(), { tenantID: tenantId }, (em) =>
    em.execute(`UPDATE tenant_plans SET status = 'active', trial_ends_at = NULL`),
  );

const reasonOf = (label: string) => `Owner call on 23 Nov: ${label} agreed with sales`;

/** The audit message the support service published for `action` on the academy. */
const auditOf = (publish: { mock: { calls: unknown[][] } }, tenantId: string, action: string) =>
  publish.mock.calls
    .map(([m]) => m as { tenantId: string; action: string; reason?: string; changes: unknown[] })
    .find((m) => m.tenantId === tenantId && m.action === action);

/** The operator-trail rows of the academy for `action`. */
const trailOf = async (tenantId: string, action: string) =>
  withGlobal(await getOrm(), (em) =>
    em.find(OperatorTenantLogRow, { tenantId: tenantId as never, action }),
  );

const planRow = async (tenantId: string) =>
  withTenant(await tenancyOrm(), { tenantID: tenantId }, async (em) => {
    const [r] = await em.execute<
      {
        trial_ends_at: string;
        offer: string | null;
        offer_granted_at: string | null;
        offer_notice_sent_at: string | null;
      }[]
    >(`SELECT trial_ends_at, offer, offer_granted_at, offer_notice_sent_at FROM tenant_plans`);
    return r!;
  });

describe("ACA-2135: per-academy offers from Ops", () => {
  it("a non-operator is refused grant, coupon and extend (not_found), and nothing is written", async () => {
    const A = await academy("aonope");
    const as = { authData: W.owner };
    const base = { id: A.tenantId, reason: reasonOf("nope") };
    for (const call of [
      () => support.setTenantFoundingOffer({ ...base, idempotencyKey: idem(), offer: KEY }, as),
      () =>
        support.applyTenantCoupon(
          { ...base, idempotencyKey: idem(), percentOff: 50, months: 3 },
          as,
        ),
      () => support.extendTrial({ ...base, idempotencyKey: idem(), days: 30 }, as),
    ])
      await expect(call()).rejects.toMatchObject({ code: "not_found" });
    expect((await planRow(A.tenantId)).offer).toBeNull();
    for (const action of ["plan.changed", "billing.coupon_applied", "plan.trial_extended"])
      expect(await trailOf(A.tenantId, action)).toEqual([]);
  });

  it("grant founding: audited with the reason; the academy gets its free months as a trial, no card", async () => {
    const A = await academy("agrant");
    const reason = reasonOf("founding");
    const publish = vi.spyOn(auditRecorded, "publish");
    billing = fakeStripeBilling();
    const r = await support.setTenantFoundingOffer(
      { id: A.tenantId, idempotencyKey: idem(), reason, offer: KEY },
      { authData: W.operator },
    );
    expect(r).toMatchObject({ changed: true, offer: { key: KEY, applies: true } });
    expect(auditOf(publish, A.tenantId, "plan.changed")).toMatchObject({ reason });
    expect((await trailOf(A.tenantId, "plan.changed"))[0]?.body).toContain(reason);
    const row = await planRow(A.tenantId);
    const end = offerLockedUntil(FOUNDING_OFFER_DEFAULTS, new Date(row.offer_granted_at!));
    expect(new Date(row.trial_ends_at).toISOString()).toBe(end.toISOString());
    expect(billing.sent()).toEqual([]);
    // Cleared again: the place is given back and the trial is at most the standard length.
    await support.setTenantFoundingOffer(
      { id: A.tenantId, idempotencyKey: idem(), reason, offer: null },
      { authData: W.operator },
    );
    expect(Date.parse((await planRow(A.tenantId)).trial_ends_at)).toBeLessThanOrEqual(
      Date.now() + 15 * DAY_MS + 60_000,
    );
  });

  it("extend a free period: audited with the reason, moves the end and asks for the card again", async () => {
    const A = await academy("aextend");
    await support.setTenantFoundingOffer(
      { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("founding"), offer: KEY },
      { authData: W.operator },
    );
    await withTenant(await tenancyOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE tenant_plans SET offer_notice_sent_at = now()`),
    );
    const before = Date.parse((await planRow(A.tenantId)).trial_ends_at);
    const reason = reasonOf("extension");
    const publish = vi.spyOn(auditRecorded, "publish");
    const r = await support.extendTrial(
      { id: A.tenantId, idempotencyKey: idem(), reason, days: 30 },
      { authData: W.operator },
    );
    expect(Date.parse(r.trialEndsAt)).toBe(before + 30 * DAY_MS);
    expect(auditOf(publish, A.tenantId, "plan.trial_extended")).toMatchObject({ reason });
    expect((await trailOf(A.tenantId, "plan.trial_extended"))[0]?.body).toContain(reason);
    expect((await planRow(A.tenantId)).offer_notice_sent_at).toBeNull();
    await support.setTenantFoundingOffer(
      { id: A.tenantId, idempotencyKey: idem(), reason: reasonOf("cleanup"), offer: null },
      { authData: W.operator },
    );
  });

  it("apply a coupon: bounded, audited with the reason; the first checkout carries it, then a running subscription gets the next", async () => {
    const A = await academy("acoupon");
    const reason = reasonOf("coupon");
    const as = { authData: W.operator };
    for (const [percentOff, months] of [
      [0, 3],
      [101, 3],
      [50, 0],
      [50, 25],
    ] as const)
      await expect(
        support.applyTenantCoupon(
          { id: A.tenantId, idempotencyKey: idem(), reason, percentOff, months },
          as,
        ),
      ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      support.applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason: "short", percentOff: 50, months: 3 },
        as,
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });

    billing = fakeStripeBilling();
    // A standard no-card trial (trialing plan, future end, no subscription) refuses the coupon.
    await expect(
      support.applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: COUPON_DURING_TRIAL_MESSAGE });
    expect(billing.calls("coupon")).toEqual([]);

    // The trial is over (plan active, still no card): the coupon waits for the first checkout.
    await endTrial(A.tenantId);
    const publish = vi.spyOn(auditRecorded, "publish");
    const r = await support.applyTenantCoupon(
      { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
      as,
    );
    expect(r).toEqual({ percentOff: 50, months: 3, appliesTo: "checkout" });
    expect(billing.calls("coupon")).toEqual([
      expect.objectContaining({ percentOff: 50, months: 3, tenantId: A.tenantId }),
    ]);
    expect(billing.calls("applyCoupon")).toEqual([]);
    expect(auditOf(publish, A.tenantId, "billing.coupon_applied")).toMatchObject({ reason });
    expect((await trailOf(A.tenantId, "billing.coupon_applied"))[0]?.body).toContain(reason);

    // The academy adds a card: its first checkout carries the coupon.
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    const [checkout] = billing.calls("checkout");
    expect(checkout?.couponRef).toMatch(/^coupon_fake_/);

    // A trialing subscription (a trial on the card): a coupon would run out before the first
    // charge, so it is refused.
    await withTenant(await tenancyOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE tenant_subscriptions SET status = 'trialing'`),
    );
    await expect(
      support.applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 20, months: 6 },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: COUPON_DURING_TRIAL_MESSAGE });
    expect(billing.calls("applyCoupon")).toEqual([]);

    // Paid (an active, non-trialing subscription): a second coupon goes onto it at once.
    await withTenant(await tenancyOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE tenant_subscriptions SET status = 'active', trial_end = NULL`),
    );
    const next = await support.applyTenantCoupon(
      { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 20, months: 6 },
      as,
    );
    expect(next.appliesTo).toBe("subscription");
    expect(billing.calls("applyCoupon")).toEqual([
      expect.objectContaining({ subscriptionRef: expect.stringMatching(/^sub_fake_/) }),
    ]);
  });

  it("refuses a coupon during the founding free months, with a registered code and a message to act on", async () => {
    const A = await academy("acfound");
    const as = { authData: W.operator };
    const reason = reasonOf("founding coupon");
    await support.setTenantFoundingOffer(
      { id: A.tenantId, idempotencyKey: idem(), reason, offer: KEY },
      as,
    );
    billing = fakeStripeBilling();
    const e = await support
      .applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
        as,
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: COUPON_DURING_TRIAL_MESSAGE });
    // Nothing reached the billing provider, and no coupon waits on the billing record.
    expect(billing.calls("coupon")).toEqual([]);
    // After the offer is cleared the academy is still in its standard trial: still refused.
    await support.setTenantFoundingOffer(
      { id: A.tenantId, idempotencyKey: idem(), reason, offer: null },
      as,
    );
    await expect(
      support.applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
        as,
      ),
    ).rejects.toMatchObject({ code: "failed_precondition", message: COUPON_DURING_TRIAL_MESSAGE });
    expect(billing.calls("coupon")).toEqual([]);
    // Once the trial is over, the same coupon is accepted.
    await endTrial(A.tenantId);
    await expect(
      support.applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
        as,
      ),
    ).resolves.toMatchObject({ appliesTo: "checkout" });
  });

  it("refuses a coupon in a standard no-card trial (no subscription), with no billing-provider call", async () => {
    const A = await academy("acnocard");
    const as = { authData: W.operator };
    const reason = reasonOf("no-card trial coupon");
    const trial = await planRow(A.tenantId);
    expect(Date.parse(trial.trial_ends_at)).toBeGreaterThan(Date.now());
    expect(trial.offer).toBeNull();
    const subs = async () =>
      withTenant(await tenancyOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM tenant_subscriptions`),
      );
    expect((await subs())[0]?.n).toBe(0);
    billing = fakeStripeBilling();
    const e = await support
      .applyTenantCoupon(
        { id: A.tenantId, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
        as,
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: COUPON_DURING_TRIAL_MESSAGE });
    expect(billing.calls("coupon")).toEqual([]);
    expect(billing.calls("applyCoupon")).toEqual([]);
    expect(billing.calls("createCustomer")).toEqual([]);
    // Nothing was written: still no billing record.
    expect((await subs())[0]?.n).toBe(0);
  });

  it("refuses a coupon while a checkout opened in the last 24 hours has not finished; an older one does not block", async () => {
    const as = { authData: W.operator };
    const reason = reasonOf("open checkout coupon");
    const coupon = (id: string) =>
      support.applyTenantCoupon(
        { id, idempotencyKey: idem(), reason, percentOff: 50, months: 3 },
        as,
      );
    const open = async (label: string, age: string) => {
      const A = await academy(label);
      // Past its trial, so the open checkout is the only reason to refuse.
      await endTrial(A.tenantId);
      await withTenant(await tenancyOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute(
          `INSERT INTO tenant_subscriptions (tenant_id, customer_ref, price_book, currency, checkout_opened_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'high', 'AED',
                   now() - interval '${age}')
           ON CONFLICT (tenant_id) DO NOTHING`,
          [`cus_test_${testSlug(label)}`],
        ),
      );
      return A;
    };
    billing = fakeStripeBilling();
    const fresh = await open("accopen", "1 hour");
    await expect(coupon(fresh.tenantId)).rejects.toMatchObject({
      code: "failed_precondition",
      message: COUPON_CHECKOUT_OPEN_MESSAGE,
    });
    expect(billing.calls("coupon")).toEqual([]);
    const stale = await open("accstale", "25 hours");
    await expect(coupon(stale.tenantId)).resolves.toMatchObject({ appliesTo: "checkout" });
  });
});
