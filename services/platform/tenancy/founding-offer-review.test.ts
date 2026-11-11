import { withTenant } from "@academorix/db";
import { FOUNDING_OFFERS } from "@academorix/domain";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { redeemAcademyInvite, releaseAcademyInvite } from "./academy-invites";
import { db } from "./db";
import { fakeStripeBilling } from "./fake-stripe-billing";
import { offersHeld, withOfferLock } from "./founding-grants";
import { OFFER_LOCKED_BY_CHECKOUT_MESSAGE } from "./founding-offer-ops";
import { getOrm } from "./orm";

/*
 * The second money review of L13 (both reviewers BLOCK on the checkout audit) and its should-fix
 * findings: the checkout itself is audited with the offer and amount; set / clear is refused from
 * the first checkout OPENED, not only paid; clearing and re-setting never restarts the lock; an
 * offer invite never outlives the offer; a released invite gives its place back under the lock;
 * members without billing rights do not see the offer; the operator re-quote keeps the founding
 * price of the target book. Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const OFFER = FOUNDING_OFFERS[KEY];
const DEADLINE = Date.parse(OFFER.grantableUntil);
const GRANTABLE = Date.now() < DEADLINE;
const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

async function freeAllOfferPlaces(): Promise<void> {
  await db.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE cleared_at IS NULL`;
  await db.exec`
    UPDATE academy_invites SET revoked_at = now()
     WHERE offer IS NOT NULL AND redeemed_at IS NULL AND revoked_at IS NULL`;
}

const held = () => withOfferLock(KEY, (tx) => offersHeld(tx, KEY));

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Review ${label}`,
    slug: testSlug(label),
    name: `Review ${label}`,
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

const set = (id: string, offer: string | null) =>
  tenancy.opsSetFoundingOffer({ id, offer, operatorId: "usr_op" });

const grantedAt = async (tenantId: string) =>
  (
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute<{ offer: string | null; offer_granted_at: Date | null }[]>(
        `SELECT offer, offer_granted_at FROM tenant_plans`,
      ),
    )
  )[0];

let billing: ReturnType<typeof fakeStripeBilling> | undefined;
afterEach(() => {
  billing?.restore();
  billing = undefined;
  vi.restoreAllMocks();
});
beforeEach(freeAllOfferPlaces);
afterAll(freeAllOfferPlaces);

describe.skipIf(!GRANTABLE)("L13 second review", () => {
  it("audits the checkout itself with the offer, amount, currency and book (must-fix)", async () => {
    const A = await academy("rck");
    await set(A.tenantId, KEY);
    const publish = vi.spyOn(auditRecorded, "publish");
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    const msg = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.tenantId === A.tenantId && m.action === "plan.checkout_started");
    expect(msg?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "plan", after: "pro" }),
        expect.objectContaining({ field: "interval", after: "month" }),
        expect.objectContaining({ field: "offer", after: KEY }),
        expect.objectContaining({ field: "amountMinor", after: 24_900 }),
        expect.objectContaining({ field: "currency", after: "AED" }),
        expect.objectContaining({ field: "priceBook", after: "high" }),
      ]),
    );
  });

  it("refuses set and clear once a checkout is opened, before it is paid", async () => {
    const A = await academy("ropen");
    await set(A.tenantId, KEY);
    // What subscribeAcademyPlan writes before Stripe Checkout: the customer and the pinned book.
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO tenant_subscriptions (tenant_id, customer_ref, price_book, currency)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'cus_test_open', 'high', 'AED')
         ON CONFLICT (tenant_id) DO NOTHING`,
      ),
    );
    expect((await tenancy.opsFoundingOfferStatus({ id: A.tenantId })).offer).toMatchObject({
      firstCheckoutDone: true,
    });
    for (const offer of [null, KEY]) {
      const e = await set(A.tenantId, offer).catch((x: unknown) => x);
      expect(e).toMatchObject({ code: "failed_precondition" });
      expect(String((e as Error).message)).toContain(OFFER_LOCKED_BY_CHECKOUT_MESSAGE);
    }
    expect((await grantedAt(A.tenantId))?.offer).toBe(KEY);
  });

  it("clearing and setting the same offer again keeps the first grant time", async () => {
    const A = await academy("rkeep");
    await set(A.tenantId, KEY);
    const first = (await grantedAt(A.tenantId))!.offer_granted_at!;
    await set(A.tenantId, null);
    expect((await grantedAt(A.tenantId))?.offer).toBeNull();
    await set(A.tenantId, KEY);
    expect(new Date((await grantedAt(A.tenantId))!.offer_granted_at!).getTime()).toBe(
      new Date(first).getTime(),
    );
  });

  it("an offer invite expires at the offer's deadline at the latest", async () => {
    const { invite } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email: `${testSlug("rexp")}@example.test`,
      offer: KEY,
      ttlDays: 90,
    });
    const expect90 = Date.now() + 90 * 86_400_000;
    expect(Date.parse(invite.expiresAt)).toBeLessThanOrEqual(Math.min(expect90, DEADLINE) + 1_000);
    expect(Date.parse(invite.expiresAt)).toBeLessThanOrEqual(DEADLINE);
  });

  it("a released offer invite gives its place back and removes the unattached grant", async () => {
    const email = `${testSlug("rrel")}@example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: KEY,
    });
    expect(await held()).toBe(1);
    const r = await redeemAcademyInvite(code, "usr_founder", email);
    expect(r.offer).toBe(KEY);
    // Redeemed: counted as a grant instead of an open invite.
    expect(await held()).toBe(1);
    await releaseAcademyInvite(invite.id);
    // Reopened: counted as an open invite again, the grant is gone.
    expect(await held()).toBe(1);
    const grants = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants WHERE invite_id = ${invite.id}`;
    expect(grants?.n).toBe(0);
  });

  it("members without billing rights do not see the offer on the plan", async () => {
    const A = await academy("rvis");
    await set(A.tenantId, KEY);
    expect((await tenancy.academyPlan({ authData: A.owner })).offer).toMatchObject({ key: KEY });
    expect((await tenancy.academyPlan({ authData: A.coach })).offer).toBeNull();
  });

  it("the operator re-quote to another book keeps that book's founding price", async () => {
    const A = await academy("rreq");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({ amountMinor: 24_900, currency: "AED" });
    // Pakistan bills on the low book in USD: the founding price there is USD 25, not list 45.
    await tenancy.opsResolveCountryReview({
      id: A.tenantId,
      action: "set_country",
      country: "PK",
      reason: "Billing country corrected",
      key: idem(),
    });
    await tenancy.opsResolveCountryReview({
      id: A.tenantId,
      action: "requote",
      reason: "Move to the billing country's price book",
      key: idem(),
    });
    const priced = billing.calls("price").at(-1);
    expect(priced).toMatchObject({ book: "low", currency: "USD", amountMinor: 2_500 });
  });
});
