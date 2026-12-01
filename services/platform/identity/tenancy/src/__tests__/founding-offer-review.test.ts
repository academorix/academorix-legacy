import { withTenant } from "@academorix/db";
import { FOUNDING_OFFER_DEFAULTS, priceQuote, quotedPeriodMinor } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../audit/src/infra/topics";
import {
  redeemAcademyInvite,
  releaseAcademyInvite,
} from "../modules/tenancy/actions/academy-invites.action";
import { applyCountryGuard } from "../modules/tenancy/services/country-guard.service";
import { db } from "../infra/database";
import { fakeStripeBilling } from "./fake-stripe-billing";
import {
  offersHeld,
  withOfferLock,
  overrideOfferClock,
} from "../modules/founding/services/founding-grants.service";
import { OFFER_LOCKED_BY_CHECKOUT_MESSAGE } from "../modules/founding/actions/founding-offer-ops.action";
import { getOrm } from "../database/orm";

import { overrideFoundingTerms } from "../modules/founding/services/founding-terms.service";

/*
 * The offer clock is fixed here, and the terms pinned to the settings' defaults (12 months free on
 * Pro; ACA-2135) so a concurrent settings test never changes them.
 */
const IN_OFFER_WINDOW = new Date("2026-11-20T09:00:00Z");
beforeAll(() => {
  overrideOfferClock(() => IN_OFFER_WINDOW);
  overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS);
});
afterAll(() => {
  overrideOfferClock(null);
  overrideFoundingTerms(null);
});

/** The Pro monthly list price in a billing country's book today (what a free offer charges after). */
const listPro = (country: string | null) =>
  quotedPeriodMinor(priceQuote(country, new Date()), "pro", "month");

/*
 * The second money review of L13 (both reviewers BLOCK on the checkout audit) and its should-fix
 * findings: the checkout itself is audited with the offer and amount; set / clear is refused from
 * the first checkout OPENED, not only paid; clearing and re-setting never restarts the free months;
 * an offer invite keeps its normal expiry; a released invite gives its place back under the lock;
 * members without billing rights do not see the offer; the operator re-quote and the country guard
 * move to the target book's list price (ACA-2135: the offer is free months, not a price). Needs the
 * Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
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

async function academy(label: string, country: string | null = null) {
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
    country,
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

describe("L13 second review", () => {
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
        expect.objectContaining({ field: "offerFirstChargeAt" }),
        // The free offer sets no price: the list price, first charged after the free months.
        expect.objectContaining({ field: "amountMinor", after: listPro("AE") }),
        expect.objectContaining({ field: "currency", after: "AED" }),
        expect.objectContaining({ field: "priceBook", after: "high" }),
      ]),
    );
  });

  it("refuses set and clear once a checkout is opened, before it is paid", async () => {
    const A = await academy("ropen");
    await set(A.tenantId, KEY);
    // What subscribeAcademyPlan writes before Stripe Checkout: the customer, the pinned book and
    // the time the checkout opened.
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO tenant_subscriptions (tenant_id, customer_ref, price_book, currency, checkout_opened_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'cus_test_open', 'high', 'AED', now())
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

  it("an unfinished checkout opened over 24 hours ago no longer blocks set or clear", async () => {
    const A = await academy("rstale");
    await set(A.tenantId, KEY);
    // A customer and a pinned book from an abandoned checkout: the Stripe session has expired.
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO tenant_subscriptions (tenant_id, customer_ref, price_book, currency, checkout_opened_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'cus_test_stale', 'high', 'AED',
                 now() - interval '25 hours')
         ON CONFLICT (tenant_id) DO NOTHING`,
      ),
    );
    expect((await tenancy.opsFoundingOfferStatus({ id: A.tenantId })).offer).toMatchObject({
      firstCheckoutDone: false,
    });
    await expect(set(A.tenantId, null)).resolves.toMatchObject({ changed: true, after: null });
    await expect(set(A.tenantId, KEY)).resolves.toMatchObject({ changed: true, after: KEY });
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

  it("an offer invite keeps its normal expiry (the founder is never blocked by the offer)", async () => {
    const { invite } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email: `${testSlug("rexp")}@example.test`,
      offer: KEY,
      ttlDays: 90,
    });
    const want = Date.now() + 90 * 86_400_000;
    expect(Math.abs(Date.parse(invite.expiresAt) - want)).toBeLessThan(60_000);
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

  it("the operator re-quote to another book moves to that book's list price (the trial runs on)", async () => {
    const A = await academy("rreq");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({
      amountMinor: listPro("AE"),
      currency: "AED",
    });
    // Pakistan bills on the low book in USD: its list price, still nothing charged before the first
    // charge after the free months (Stripe's trial is not touched by a price change).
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
    expect(priced).toMatchObject({ book: "low", currency: "USD", amountMinor: listPro("PK") });
  });
  it.each([
    ["BH", "BHD"],
    ["OM", "OMR"],
    ["EG", "EGP"],
  ] as const)(
    "a %s academy's checkout is its %s list price with the free months as the trial",
    async (country, currency) => {
      const A = await academy(`rck${country.toLowerCase()}`, country);
      await set(A.tenantId, KEY);
      billing = fakeStripeBilling();
      await tenancy.subscribeAcademyPlan(
        { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
        { authData: A.owner },
      );
      expect(billing.calls("price")[0]).toMatchObject({ currency, amountMinor: listPro(country) });
      expect(billing.calls("checkout")[0]!.trialEnd!.getTime()).toBeGreaterThan(
        Date.now() + 360 * 86_400_000,
      );
    },
  );

  it("aborts the checkout when the offer is cleared while it is being prepared", async () => {
    const A = await academy("rrace");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    // The operator's clear lands between subscribe's first read of the offer and the pin: run it
    // from inside the provider call that sits in that window (creating the Stripe customer).
    const impl = billing.impl as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const original = impl.createCustomer!.bind(impl);
    vi.spyOn(impl, "createCustomer").mockImplementation(async (...args: unknown[]) => {
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute(`UPDATE tenant_plans SET offer = NULL, offer_granted_at = NULL`),
      );
      return original(...args);
    });
    await expect(
      tenancy.subscribeAcademyPlan(
        { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
        { authData: A.owner },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(billing.calls("checkout")).toHaveLength(0);
  });

  it("audits why a held offer did not price the checkout (a key no longer in the catalogue)", async () => {
    const A = await academy("rret");
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE tenant_plans SET offer = 'founding_2025', offer_granted_at = now()`),
    );
    const publish = vi.spyOn(auditRecorded, "publish");
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({ amountMinor: 44_900 });
    const msg = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.tenantId === A.tenantId && m.action === "plan.checkout_started");
    expect(msg?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: "offerNotApplied",
          after: "founding_2025: not_in_catalogue",
        }),
      ]),
    );
  });

  it("revoking an offer invite answers its offer (the support side records it)", async () => {
    const { invite } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email: `${testSlug("rrev")}@example.test`,
      offer: KEY,
    });
    expect(await held()).toBe(1);
    expect(await tenancy.opsRevokeAcademyInvite({ id: invite.id })).toEqual({
      revoked: true,
      offer: KEY,
    });
    expect(await held()).toBe(0);
  });

  it("an operator frees the place of a grant whose academy was never created", async () => {
    const email = `${testSlug("rorph")}@example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: KEY,
    });
    await redeemAcademyInvite(code, "usr_founder", email);
    // Founding then failed for good: the grant names no academy and the invite stays redeemed.
    expect(await held()).toBe(1);
    expect(await tenancy.opsReleaseOrphanGrant({ inviteId: invite.id })).toEqual({
      released: true,
    });
    expect(await held()).toBe(0);
    // Nothing left to free; a grant that names an academy is never touched this way.
    expect(await tenancy.opsReleaseOrphanGrant({ inviteId: invite.id })).toEqual({
      released: false,
    });
  });

  it("the country guard moving a founding academy to a dearer book moves it to that book's list price", async () => {
    const A = await academy("rcg", "EG");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("price")[0]).toMatchObject({
      currency: "EGP",
      amountMinor: listPro("EG"),
    });
    const sub = (
      await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
        em.execute<{ customer_ref: string }[]>(`SELECT customer_ref FROM tenant_subscriptions`),
      )
    )[0]!;
    // The payer's card is Emirati: the academy moves to the high book, at its list price.
    const outcome = await applyCountryGuard(billing.impl, {
      tenantId: A.tenantId,
      customerRef: sub.customer_ref,
      extraCountries: ["AE"],
      eventId: `evt_${testSlug("cg")}`,
    });
    expect(outcome).toBe("moved");
    expect(billing.calls("price").at(-1)).toMatchObject({
      book: "high",
      currency: "AED",
      amountMinor: listPro("AE"),
    });
  });
});
