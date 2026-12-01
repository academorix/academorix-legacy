import { withTenant } from "@academorix/db";
import { ACADEMY_PLANS, errorCodeOf, FOUNDING_OFFER_DEFAULTS } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { db } from "../../../infra/database";
import { fakeStripeBilling } from "../../../__tests__/fake-stripe-billing";
import {
  offersHeld,
  recordGrant,
  withOfferLock,
  overrideOfferClock,
} from "../services/founding-grants.service";
import { OFFER_LOCKED_BY_CHECKOUT_MESSAGE } from "../actions/founding-offer-ops.action";
import { getOrm } from "../../../database/orm";

import { overrideFoundingTerms } from "../services/founding-terms.service";

/*
 * The offer clock is fixed here, and the terms pinned to the settings' defaults (ACA-2135) so a
 * concurrent settings test never changes them.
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

/*
 * The operator's side of the founding offer (L13 review, finding 5 and item 7): the offer status
 * the ops console shows, and setting or clearing the offer on an academy founded before it had
 * one. Refused once the academy subscribed; the places hold (no closing date, ACA-2135); clearing
 * frees a place; setting the same key again keeps the grant time (the 12 free months do not restart).
 * Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const OFFER = FOUNDING_OFFER_DEFAULTS;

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
    accountName: `Ops offer ${label}`,
    slug: testSlug(label),
    name: `Ops offer ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    country,
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  return { ...t, owner };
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
});
beforeEach(freeAllOfferPlaces);
afterAll(freeAllOfferPlaces);

describe("the offer status for the ops console", () => {
  it("null without an offer; an unknown academy id is not_found", async () => {
    const A = await academy("stn");
    await expect(tenancy.opsFoundingOfferStatus({ id: A.tenantId })).resolves.toEqual({
      offer: null,
    });
    await expect(tenancy.opsFoundingOfferStatus({ id: "ten_nope" })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});

describe("set / clear the founding offer (item 7)", () => {
  it("sets the offer: plan record, grant row, status free until the first charge", async () => {
    const A = await academy("set");
    const r = await set(A.tenantId, KEY);
    expect(r).toMatchObject({ before: null, after: KEY, changed: true });
    expect(r.offer).toEqual({
      key: KEY,
      applies: true,
      notApplicable: null,
      lockedUntil: expect.any(String),
      monthly: { amountMinor: 0, currency: "AED" },
      firstChargeAt: r.offer!.lockedUntil,
      firstCheckoutDone: false,
    });
    expect((await tenancy.academyPlan({ authData: A.owner })).offer).toMatchObject({
      key: KEY,
      applies: true,
    });
    const g = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants
       WHERE tenant_id = ${A.tenantId} AND cleared_at IS NULL`;
    expect(g?.n).toBe(1);
    expect(await held()).toBe(1);
  });

  it("setting the same key again changes nothing and keeps the grant time", async () => {
    const A = await academy("same");
    await set(A.tenantId, KEY);
    const first = await grantedAt(A.tenantId);
    const again = await set(A.tenantId, KEY);
    expect(again).toMatchObject({ before: KEY, after: KEY, changed: false });
    const second = await grantedAt(A.tenantId);
    expect(new Date(second!.offer_granted_at!).getTime()).toBe(
      new Date(first!.offer_granted_at!).getTime(),
    );
    expect(await held()).toBe(1);
  });

  it("an unknown key is refused; clearing an academy without an offer is a no-op", async () => {
    const A = await academy("unk");
    for (const offer of ["free_forever", "__proto__"])
      await expect(set(A.tenantId, offer)).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(set(A.tenantId, null)).resolves.toMatchObject({
      before: null,
      after: null,
      changed: false,
      offer: null,
    });
  });

  it("clearing removes the offer and frees its place", async () => {
    const A = await academy("clr");
    await set(A.tenantId, KEY);
    expect(await held()).toBe(1);
    await expect(set(A.tenantId, null)).resolves.toMatchObject({
      before: KEY,
      after: null,
      changed: true,
      offer: null,
    });
    expect(await grantedAt(A.tenantId)).toMatchObject({ offer: null, offer_granted_at: null });
    expect((await tenancy.academyPlan({ authData: A.owner })).offer).toBeNull();
    expect(await held()).toBe(0);
  });

  it("the places hold: refused with a code and the rule in words when full; a cleared place can be used", async () => {
    // Fill the other places with grants held by other academies.
    const others: string[] = [];
    await withOfferLock(KEY, async (tx) => {
      for (let i = 0; i < OFFER.maxGrants; i++) {
        const tenantId = `ten_capfill_${testSlug(String(i))}`;
        others.push(tenantId);
        await recordGrant(tx, { key: KEY, by: "usr_op", tenantId });
      }
    });
    const A = await academy("capset");
    const refused = await set(A.tenantId, KEY).catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: "failed_precondition" });
    expect(errorCodeOf((refused as { details?: unknown }).details)).toBe(
      "tenancy_founding_offer_places_full",
    );
    expect(String((refused as Error).message)).toContain(
      `All ${OFFER.maxGrants} founding academy places are taken`,
    );
    expect((await grantedAt(A.tenantId))?.offer).toBeNull();
    // One holder is cleared: the place is free again.
    await db.exec`
      UPDATE founding_offer_grants SET cleared_at = now() WHERE tenant_id = ${others[0]!}`;
    await expect(set(A.tenantId, KEY)).resolves.toMatchObject({ changed: true, after: KEY });
  });

  it("refused once the academy has a subscription, both setting and clearing", async () => {
    const A = await academy("paid");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      {
        idempotencyKey: idem(),
        plan: "pro",
        interval: "month",
        successUrl: "https://app.academorix.test/settings/billing?checkout=done",
        cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
      },
      { authData: A.owner },
    );
    // The free offer: the list price, with the trial to the first charge (no charge before it).
    expect(billing.calls("price")[0]).toMatchObject({
      amountMinor: ACADEMY_PLANS.pro.monthlyPriceMinor,
    });
    expect(billing.calls("checkout")[0]!.trialEnd!.getTime()).toBeGreaterThan(
      Date.now() + 360 * 86_400_000,
    );
    expect((await tenancy.opsFoundingOfferStatus({ id: A.tenantId })).offer).toMatchObject({
      key: KEY,
      firstCheckoutDone: true,
    });
    for (const offer of [null, KEY]) {
      const e = await set(A.tenantId, offer).catch((x: unknown) => x);
      expect(e).toMatchObject({ code: "failed_precondition" });
      expect(String((e as Error).message)).toContain(OFFER_LOCKED_BY_CHECKOUT_MESSAGE);
    }
    expect((await grantedAt(A.tenantId))?.offer).toBe(KEY);
  });

  it("a Saudi academy's status shows the offer free, in SAR", async () => {
    const S = await academy("ssa", "SA");
    const r = await set(S.tenantId, KEY);
    expect(r.offer).toMatchObject({
      monthly: { amountMinor: 0, currency: "SAR" },
      applies: true,
      notApplicable: null,
    });
  });
});
