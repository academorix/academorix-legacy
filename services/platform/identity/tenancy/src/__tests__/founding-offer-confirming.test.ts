import { fromPublicId, uuidv7, withTenant } from "@academorix/db";
import { FOUNDING_OFFER_DEFAULTS, priceQuote, quotedPeriodMinor } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../audit/src/infra/topics";
import { redeemAcademyInvite } from "../modules/tenancy/actions/academy-invites.action";
import { db } from "../infra/database";
import { fakeStripeBilling } from "./fake-stripe-billing";
import {
  anonymiseErasedTenantGrant,
  attachGrantToTenant,
  offersHeld,
  overrideOfferClock,
  releaseOrphanGrant,
  withOfferLock,
} from "../modules/founding/services/founding-grants.service";
import {
  checkoutHoldsPrice,
  CHECKOUT_HOLD_MS,
} from "../modules/founding/actions/founding-offer-ops.action";
import { overrideFoundingTerms } from "../modules/founding/services/founding-terms.service";
import { getOrm } from "../database/orm";

/*
 * The offer clock is fixed here, and the terms pinned to the settings' defaults (12 months free on
 * Pro, 10 places, 30 days' notice; ACA-2135) so a concurrent settings test never changes them.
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
 * The L13 confirming read (launch session, 2026-11-11): the founding and operator audits carry the
 * amount; a live plan or interval switch is always audited; an abandoned checkout stops blocking
 * after 24 hours; the operator's place release covers a grant no plan holds; an erased academy keeps
 * its place (ten academies ever); the last place under concurrency; no closing date (ACA-2135).
 * Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const OFFER = FOUNDING_OFFER_DEFAULTS;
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

/** Take `n` places with grants naming made-up academies (ids only, as the table holds). */
async function fill(n: number): Promise<void> {
  for (let i = 0; i < n; i++)
    await db.exec`
      INSERT INTO founding_offer_grants (id, offer, tenant_id, invite_id, granted_by)
      VALUES (${uuidv7()}, ${KEY}, ${`ten_fill_${testSlug("f")}`}, null, 'usr_test')`;
}

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Confirm ${label}`,
    slug: testSlug(label),
    name: `Confirm ${label}`,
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
  return { ...t, owner };
}

const set = (id: string, offer: string | null) =>
  tenancy.opsSetFoundingOffer({ id, offer, operatorId: "usr_op" });

const issue = (email: string | null = null) =>
  tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", email, offer: KEY });

type AuditMsg = {
  tenantId: string;
  action: string;
  changes: { field: string; before?: unknown; after?: unknown }[];
};
const audits = (publish: { mock: { calls: unknown[][] } }, tenantId: string, action: string) =>
  publish.mock.calls
    .map(([m]) => m as AuditMsg)
    .filter((m) => m.tenantId === tenantId && m.action === action);

let billing: ReturnType<typeof fakeStripeBilling> | undefined;
beforeEach(freeAllOfferPlaces);
afterEach(() => {
  billing?.restore();
  billing = undefined;
  overrideOfferClock(() => IN_OFFER_WINDOW);
  vi.restoreAllMocks();
});
afterAll(freeAllOfferPlaces);

describe("audits carry the amount (confirming read 1 and 2)", () => {
  it("an interval switch inside the free months is audited with the offer, list amount and currency", async () => {
    const A = await academy("cfint");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    billing.restore();
    billing = fakeStripeBilling();
    const publish = vi.spyOn(auditRecorded, "publish");
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "year", ...urls },
      { authData: A.owner },
    );
    expect(billing.calls("changePrice")).toHaveLength(1);
    const [msg] = audits(publish, A.tenantId, "plan.changed");
    expect(msg?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "plan", after: "pro" }),
        expect.objectContaining({ field: "interval", before: "month", after: "year" }),
        // A free offer sets no price: the period is the list price, charged after the free months.
        expect.objectContaining({
          field: "amountMinor",
          after: quotedPeriodMinor(priceQuote(null, new Date()), "pro", "year"),
        }),
        expect.objectContaining({ field: "currency", after: "AED" }),
        expect.objectContaining({ field: "offer", after: KEY }),
      ]),
    );
  });

  it("a switch after the lock says why the held offer did not price it", async () => {
    const A = await academy("cflate");
    await set(A.tenantId, KEY);
    billing = fakeStripeBilling();
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "month", ...urls },
      { authData: A.owner },
    );
    billing.restore();
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE tenant_plans SET offer_granted_at = now() - make_interval(months => 13)`),
    );
    billing = fakeStripeBilling();
    const publish = vi.spyOn(auditRecorded, "publish");
    await tenancy.subscribeAcademyPlan(
      { idempotencyKey: idem(), plan: "pro", interval: "year", ...urls },
      { authData: A.owner },
    );
    const [msg] = audits(publish, A.tenantId, "plan.changed");
    expect(msg?.changes.map((c) => c.field)).toEqual(
      expect.arrayContaining(["plan", "interval", "amountMinor", "currency", "offerNotApplied"]),
    );
    expect(msg?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offerNotApplied", after: `${KEY}: lock_ended` }),
      ]),
    );
  });
});

describe("the 24-hour checkout hold (confirming read 3)", () => {
  const now = new Date("2026-11-20T09:00:00Z");
  it("a subscription always holds; an opened checkout holds for 24 hours only", () => {
    expect(checkoutHoldsPrice(null, now)).toBe(false);
    expect(checkoutHoldsPrice({ subscription_ref: "sub_1", checkout_opened_at: null }, now)).toBe(
      true,
    );
    const at = (ms: number) => new Date(now.getTime() - ms);
    expect(checkoutHoldsPrice({ subscription_ref: null, checkout_opened_at: at(0) }, now)).toBe(
      true,
    );
    expect(
      checkoutHoldsPrice(
        { subscription_ref: null, checkout_opened_at: at(CHECKOUT_HOLD_MS - 1) },
        now,
      ),
    ).toBe(true);
    expect(
      checkoutHoldsPrice({ subscription_ref: null, checkout_opened_at: at(CHECKOUT_HOLD_MS) }, now),
    ).toBe(false);
    // A customer or a pinned book alone (an abandoned checkout from before the stamp) does not.
    expect(checkoutHoldsPrice({ subscription_ref: null, checkout_opened_at: null }, now)).toBe(
      false,
    );
  });
});

describe("the operator's place release (confirming read 4)", () => {
  it("frees a grant whose academy's plan does not hold the offer, never one whose plan does", async () => {
    const A = await academy("cforph");
    const B = await academy("cfheld");
    const a = await issue();
    const b = await issue();
    await redeemAcademyInvite(a.code, "usr_founder_a", "a@example.test");
    await redeemAcademyInvite(b.code, "usr_founder_b", "b@example.test");
    await attachGrantToTenant(a.invite.id, A.tenantId);
    await attachGrantToTenant(b.invite.id, B.tenantId);
    // B's plan holds the offer (as founding writes it); A's plan never received it.
    await withTenant(await getOrm(), { tenantID: B.tenantId }, (em) =>
      em.execute(`UPDATE tenant_plans SET offer = ?, offer_granted_at = now()`, [KEY]),
    );
    const before = await held();
    expect(await releaseOrphanGrant(b.invite.id)).toBe(false);
    expect(await held()).toBe(before);
    expect(await releaseOrphanGrant(a.invite.id)).toBe(true);
    expect(await held()).toBe(before - 1);
    // Idempotent: nothing left to free.
    expect(await releaseOrphanGrant(a.invite.id)).toBe(false);
  });

  it("never frees the place of an academy being erased: ten academies ever (H review)", async () => {
    const E = await academy("cferased");
    const a = await issue();
    await redeemAcademyInvite(a.code, "usr_founder_e2", "e2@example.test");
    await attachGrantToTenant(a.invite.id, E.tenantId);
    // Erasure deletes the plan row; the academy row says erasing.
    await db.exec`
      UPDATE tenants SET status = 'erasing' WHERE id = ${fromPublicId("tenant", E.tenantId)}::uuid`;
    const before = await held();
    expect(await releaseOrphanGrant(a.invite.id)).toBe(false);
    expect(await held()).toBe(before);
  });

  it("still frees a grant that names no academy", async () => {
    const a = await issue();
    await redeemAcademyInvite(a.code, "usr_founder_c", "c@example.test");
    const before = await held();
    expect(await releaseOrphanGrant(a.invite.id)).toBe(true);
    expect(await held()).toBe(before - 1);
  });
});

describe("erasure keeps the place: ten academies ever (confirming read 5)", () => {
  it("the grant stays counted with ids only", async () => {
    const A = await academy("cferase");
    await set(A.tenantId, KEY);
    const before = await held();
    await anonymiseErasedTenantGrant(A.tenantId);
    await anonymiseErasedTenantGrant(A.tenantId);
    expect(await held()).toBe(before);
    const g = await db.queryRow<{ granted_by: string; cleared_at: Date | null }>`
      SELECT granted_by, cleared_at FROM founding_offer_grants WHERE tenant_id = ${A.tenantId}`;
    expect(g).toEqual({ granted_by: "erased", cleared_at: null });
  });
});

describe("the last place under concurrency (confirming read 6)", () => {
  it("two issues racing for the last place: exactly one wins", async () => {
    await fill(OFFER.maxGrants - 1);
    const out = await Promise.allSettled([issue(), issue()]);
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = out.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ code: "failed_precondition" });
    expect(await held()).toBe(OFFER.maxGrants);
  });

  it("an issue racing a redemption: the redeemed invite is never counted twice", async () => {
    await fill(OFFER.maxGrants - 2);
    const open = await issue();
    const [issued, redeemed] = await Promise.all([
      issue(),
      redeemAcademyInvite(open.code, "usr_founder_r", "r@example.test"),
    ]);
    expect(issued.invite.offer).toBe(KEY);
    expect(redeemed.offer).toBe(KEY);
    expect(await held()).toBe(OFFER.maxGrants);
    await expect(issue()).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("the same code redeemed twice at once: one winner, one grant", async () => {
    const open = await issue();
    const before = await held();
    const out = await Promise.allSettled([
      redeemAcademyInvite(open.code, "usr_founder_x", "x@example.test"),
      redeemAcademyInvite(open.code, "usr_founder_y", "y@example.test"),
    ]);
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await held()).toBe(before);
    const n = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants
       WHERE invite_id = ${open.invite.id}::uuid AND cleared_at IS NULL`;
    expect(n?.n).toBe(1);
  });

  it("an operator set racing an issue for the last place: exactly one wins", async () => {
    await fill(OFFER.maxGrants - 1);
    const A = await academy("cfrace");
    const out = await Promise.allSettled([issue(), set(A.tenantId, KEY)]);
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await held()).toBe(OFFER.maxGrants);
  });
});

describe("no closing date (ACA-2135)", () => {
  it("an invite is issued and redeemed with the offer after the old 31 December 2026 deadline", async () => {
    overrideOfferClock(() => new Date("2027-01-01T00:00:00Z"));
    const on = await issue();
    expect(on.invite.offer).toBe(KEY);
    overrideOfferClock(() => new Date("2027-06-01T00:00:00Z"));
    const r = await redeemAcademyInvite(on.code, "usr_founder_d", "d@example.test");
    expect(r).toMatchObject({ offer: KEY, offerRefused: null });
  });
});
