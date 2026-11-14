import { withTenant } from "@academorix/db";
import { ACADEMY_PLANS, FOUNDING_OFFERS, priceQuote, quotedPeriodMinor } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { auditRecorded } from "../audit/events";
import { redeemAcademyInvite } from "./academy-invites";
import { db } from "./db";
import { fakeStripeBilling } from "./fake-stripe-billing";
import { offersHeld, withOfferLock } from "./founding-grants";
import { getOrm } from "./orm";
import { offerWire } from "./plans";

import { overrideOfferClock } from "./founding-grants";

/*
 * The grant rules (cap, deadline) are judged on the offer clock, fixed inside the offer window here
 * (L13 re-review): these tests run the same before and after 31 December 2026, never skip.
 */
const IN_OFFER_WINDOW = new Date("2026-11-20T09:00:00Z");
beforeAll(() => overrideOfferClock(() => IN_OFFER_WINDOW));
afterAll(() => overrideOfferClock(null));

/*
 * Founding offers (backlog L13 and its review, findings 1 to 4): an operator attaches
 * `founding_2026` to an academy invite; the academy founded with it is charged Pro at the founding
 * price of its own market (AED / SAR / QAR 249 a month, 12 × that a year) for 12 months from the
 * grant; after that a new checkout, re-subscribe or plan switch is list price. At most 10 academies
 * hold it (granted plus open offer invites) and nothing is granted after 31 December 2026, Gulf
 * Standard Time. Founding through the real sign-up path is in founding-offer-signup.test.ts; the
 * operator's set / clear in founding-offer-ops.test.ts.
 * Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const OFFER = FOUNDING_OFFERS[KEY];
/** Issuing and granting stop at the deadline; the tests that issue run only before it. */
const LIST_PRO_MONTH = ACADEMY_PLANS.pro.monthlyPriceMinor;

const urls = {
  successUrl: "https://app.academorix.test/settings/billing?checkout=done",
  cancelUrl: "https://app.academorix.test/settings/billing?checkout=cancelled",
};

/** The cap is global: every test that counts places starts (and the file ends) with none taken. */
async function freeAllOfferPlaces(): Promise<void> {
  await db.exec`UPDATE founding_offer_grants SET cleared_at = now() WHERE cleared_at IS NULL`;
  await db.exec`
    UPDATE academy_invites SET revoked_at = now()
     WHERE offer IS NOT NULL AND redeemed_at IS NULL AND revoked_at IS NULL`;
}

const held = () => withOfferLock(KEY, (tx) => offersHeld(tx, KEY));

async function academy(
  label: string,
  offer: string | null,
  opts: { country?: string; monthsAgo?: number; plan?: "pro" | "starter"; trial?: boolean } = {},
) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Offer ${label}`,
    slug: testSlug(label),
    name: `Offer ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
    country: opts.country ?? null,
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  await tenancy.setAcademyPlan(
    { plan: opts.plan ?? "pro", ...(opts.trial === false ? {} : { status: "trialing" as const }) },
    { authData: owner },
  );
  // What founding with an offer invite writes (signup.ts), without the whole sign-up path.
  await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
    em.execute(
      `UPDATE tenant_plans SET offer = ?,
              offer_granted_at = CASE WHEN ?::text IS NULL THEN NULL
                                      ELSE now() - make_interval(months => ?) END`,
      [offer, offer, opts.monthsAgo ?? 0],
    ),
  );
  return { ...t, owner };
}

/** Move the academy's grant back in time (the lock is counted from it). */
const grantedMonthsAgo = async (tenantId: string, months: number) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(`UPDATE tenant_plans SET offer_granted_at = now() - make_interval(months => ?)`, [
      months,
    ]),
  );

const subscribe = (
  a: { owner: ReturnType<typeof authAs> },
  plan: string,
  interval: "month" | "year",
) =>
  tenancy.subscribeAcademyPlan(
    { idempotencyKey: idem(), plan, interval, ...urls },
    { authData: a.owner },
  );

let billing: ReturnType<typeof fakeStripeBilling> | undefined;
afterEach(() => {
  billing?.restore();
  billing = undefined;
  vi.restoreAllMocks();
});
afterAll(freeAllOfferPlaces);

describe("founding offer on the invite", () => {
  beforeEach(freeAllOfferPlaces);

  it("is stored with the invite, listed for operators, and handed back on redemption", async () => {
    const email = `${testSlug("offer")}@example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: KEY,
    });
    expect(invite.offer).toBe(KEY);
    const listed = (await tenancy.opsListAcademyInvites()).invites.find((i) => i.id === invite.id);
    expect(listed?.offer).toBe(KEY);
    await expect(redeemAcademyInvite(code, "usr_founder", email)).resolves.toEqual({
      id: invite.id,
      offer: KEY,
      offerRefused: null,
    });
    // The redemption is a grant row (tenant attached once the academy exists).
    const g = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants
       WHERE invite_id = ${invite.id}::uuid AND cleared_at IS NULL`;
    expect(g?.n).toBe(1);
  });

  it("an invite without an offer redeems with none; an unknown offer is refused at issue", async () => {
    const email = `${testSlug("nooffer")}@example.test`;
    const { code } = await tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", email });
    expect((await redeemAcademyInvite(code, "usr_founder", email)).offer).toBeNull();
    for (const offer of ["free_forever", "PRO", "__proto__"])
      await expect(
        tenancy.opsIssueAcademyInvite({ operatorId: "usr_op", offer }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});

describe("the cap (finding 2): 10 academies, open offer invites included", () => {
  beforeEach(freeAllOfferPlaces);

  it("the 11th offer invite is refused with the rule in words; revoking an open one frees a place", async () => {
    const issued: string[] = [];
    for (let i = 0; i < OFFER.maxGrants; i++) {
      const { invite } = await tenancy.opsIssueAcademyInvite({
        operatorId: "usr_op",
        email: `${testSlug(`cap${i}`)}@example.test`,
        offer: KEY,
      });
      issued.push(invite.id);
    }
    expect(await held()).toBe(OFFER.maxGrants);
    const eleventh = () =>
      tenancy.opsIssueAcademyInvite({
        operatorId: "usr_op",
        email: `${testSlug("cap11")}@example.test`,
        offer: KEY,
      });
    const refused = await eleventh().catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: "failed_precondition" });
    expect(String((refused as Error).message)).toContain(
      `All ${OFFER.maxGrants} places on the ${KEY} offer are taken`,
    );
    // An invite without the offer is not limited by the cap.
    await expect(
      tenancy.opsIssueAcademyInvite({
        operatorId: "usr_op",
        email: `${testSlug("capfree")}@example.test`,
      }),
    ).resolves.toMatchObject({ invite: { offer: null } });

    await tenancy.opsRevokeAcademyInvite({ id: issued[0]! });
    expect(await held()).toBe(OFFER.maxGrants - 1);
    await expect(eleventh()).resolves.toMatchObject({ invite: { offer: KEY } });
  });

  it("a redeemed offer invite keeps its place (as a grant), so the count does not change", async () => {
    const email = `${testSlug("capred")}@example.test`;
    const { code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: KEY,
    });
    expect(await held()).toBe(1);
    await redeemAcademyInvite(code, "usr_founder", email);
    expect(await held()).toBe(1);
  });
});

describe("the deadline (finding 2)", () => {
  beforeEach(freeAllOfferPlaces);

  it("an invite issued in time but redeemed after grantableUntil is redeemed at list price", async () => {
    const email = `${testSlug("late")}@example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: KEY,
    });
    const after = new Date(Date.parse(OFFER.grantableUntil) + 1);
    await expect(redeemAcademyInvite(code, "usr_founder", email, after)).resolves.toEqual({
      id: invite.id,
      offer: null,
      offerRefused: { key: KEY, reason: "offer_closed" },
    });
    // No grant was written, and the place the open invite held is free again.
    const g = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM founding_offer_grants WHERE invite_id = ${invite.id}::uuid`;
    expect(g?.n).toBe(0);
    expect(await held()).toBe(0);
  });
});

describe("the plan view (finding 4): the server's own figures", () => {
  it("an AED academy inside the lock: 249 a month, 12 × 249 a year, applies", async () => {
    const O = await academy("ofr", KEY);
    const plan = await tenancy.academyPlan({ authData: O.owner });
    expect(plan.offer).toEqual({
      key: KEY,
      plan: "pro",
      monthly: { amountMinor: 24_900, currency: "AED" },
      yearly: { amountMinor: 298_800, currency: "AED" },
      lockMonths: 12,
      lockedUntil: expect.any(String),
      applies: true,
      notApplicable: null,
    });
    const until = Date.parse(plan.offer!.lockedUntil!);
    expect(until).toBeGreaterThan(Date.now() + 360 * 86_400_000);
    expect(until).toBeLessThan(Date.now() + 367 * 86_400_000);
    const L = await academy("lst", null);
    expect((await tenancy.academyPlan({ authData: L.owner })).offer).toBeNull();
  });

  it("a Saudi academy (high book, SAR) gets the SAR founding price, and is charged it", async () => {
    const S = await academy("osa", KEY, { country: "SA" });
    const plan = await tenancy.academyPlan({ authData: S.owner });
    expect(plan.pricing).toMatchObject({
      billingCountry: "SA",
      priceBook: "high",
      currency: "SAR",
    });
    expect(plan.offer).toMatchObject({
      monthly: { amountMinor: 24_900, currency: "SAR" },
      yearly: { amountMinor: 298_800, currency: "SAR" },
      applies: true,
      notApplicable: null,
    });
    billing = fakeStripeBilling();
    await subscribe(S, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({
      plan: "pro",
      amountMinor: 24_900,
      currency: "SAR",
      book: "high",
    });
  });

  it("a Kuwaiti academy gets the KWD founding price (21.000)", async () => {
    const K = await academy("okw", KEY, { country: "KW" });
    expect((await tenancy.academyPlan({ authData: K.owner })).offer).toMatchObject({
      monthly: { amountMinor: 21_000, currency: "KWD" },
      yearly: { amountMinor: 252_000, currency: "KWD" },
      applies: true,
    });
  });

  it("a market with no founding price: list price, and the reason no_price_for_market", () => {
    // Every quote the price books can produce today has a founding entry (owner decision: every
    // book gets the discount), so no academy can be provisioned into this state; the plan view's
    // own function is asserted on a market without an entry instead. Checkout prices from
    // `offeredPeriodMinor`, which answers null for it (domain test), so the list price applies.
    const w = offerWire(KEY, { book: "high", currency: "XAF" }, new Date(), new Date());
    expect(w).toMatchObject({
      key: KEY,
      monthly: null,
      yearly: null,
      applies: false,
      notApplicable: "no_price_for_market",
    });
    expect(
      offerWire("retired_offer", { book: "high", currency: "AED" }, new Date(), new Date()),
    ).toBeNull();
  });
});

describe("the 12-month lock (finding 1)", () => {
  it("inside the lock: the offer price, monthly and yearly", async () => {
    const O = await academy("lkin", KEY, { monthsAgo: 11 });
    billing = fakeStripeBilling();
    await subscribe(O, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({ interval: "month", amountMinor: 24_900 });
    billing.restore();

    const Y = await academy("lkiny", KEY);
    billing = fakeStripeBilling();
    await subscribe(Y, "pro", "year");
    expect(billing.calls("price")[0]).toMatchObject({ interval: "year", amountMinor: 298_800 });
  });

  it("after the lock: list price, and the plan view says lock_ended", async () => {
    const A = await academy("lkout", KEY, { monthsAgo: 13 });
    const plan = await tenancy.academyPlan({ authData: A.owner });
    expect(plan.offer).toMatchObject({
      applies: false,
      notApplicable: "lock_ended",
      monthly: { amountMinor: 24_900, currency: "AED" },
    });
    expect(Date.parse(plan.offer!.lockedUntil!)).toBeLessThan(Date.now());
    billing = fakeStripeBilling();
    await subscribe(A, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({ amountMinor: LIST_PRO_MONTH });
  });

  it("re-subscribing after the lock is list price", async () => {
    const R = await academy("lkre", KEY);
    billing = fakeStripeBilling();
    await subscribe(R, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({ amountMinor: 24_900 });
    billing.restore();
    // The subscription ended, and the lock ran out meanwhile.
    await withTenant(await getOrm(), { tenantID: R.tenantId }, (em) =>
      em.execute(`UPDATE tenant_subscriptions SET status = 'canceled'`),
    );
    await grantedMonthsAgo(R.tenantId, 13);
    billing = fakeStripeBilling();
    await subscribe(R, "pro", "month");
    expect(billing.calls("checkout")).toHaveLength(1);
    expect(billing.calls("price")[0]).toMatchObject({ amountMinor: LIST_PRO_MONTH });
  });

  it("a plan switch after the lock is list price (inside it, the offer's yearly)", async () => {
    const quote = priceQuote(null, new Date());
    const listYear = quotedPeriodMinor(quote, "pro", "year");
    expect(listYear).not.toBeNull();

    const I = await academy("lksw", KEY);
    billing = fakeStripeBilling();
    await subscribe(I, "pro", "month");
    billing.restore();
    billing = fakeStripeBilling();
    await subscribe(I, "pro", "year");
    expect(billing.calls("changePrice")).toHaveLength(1);
    expect(billing.calls("price")[0]).toMatchObject({ interval: "year", amountMinor: 298_800 });
    billing.restore();

    const P = await academy("lksw2", KEY);
    billing = fakeStripeBilling();
    await subscribe(P, "pro", "month");
    billing.restore();
    await grantedMonthsAgo(P.tenantId, 13);
    billing = fakeStripeBilling();
    await subscribe(P, "pro", "year");
    expect(billing.calls("changePrice")).toHaveLength(1);
    expect(billing.calls("price")[0]).toMatchObject({ interval: "year", amountMinor: listYear });
  });

  it("another plan, or no offer, is list price", async () => {
    const S = await academy("ofs", KEY);
    billing = fakeStripeBilling();
    await subscribe(S, "business", "month");
    expect(billing.calls("price")[0]).toMatchObject({
      plan: "business",
      // The price book in force today (version 4 from 2026-11-15: AED 1,099; 799 before).
      amountMinor: quotedPeriodMinor(priceQuote(null, new Date()), "business", "month"),
    });
    billing.restore();
    const L = await academy("ofl", null);
    billing = fakeStripeBilling();
    await subscribe(L, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({ plan: "pro", amountMinor: LIST_PRO_MONTH });
  });
});

describe("the subscribe audit (finding 3)", () => {
  it("carries the offer key, amountMinor and currency when the offer priced it", async () => {
    // Starter → Pro, so the subscription changes the plan and is audited.
    const A = await academy("aud", KEY, { plan: "starter", trial: false });
    const publish = vi.spyOn(auditRecorded, "publish");
    billing = fakeStripeBilling();
    await subscribe(A, "pro", "month");
    const msg = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.tenantId === A.tenantId && m.action === "plan.changed");
    expect(msg?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "offer", after: KEY }),
        expect.objectContaining({ field: "amountMinor", after: 24_900 }),
        expect.objectContaining({ field: "currency", after: "AED" }),
      ]),
    );
  });

  it("carries no offer fields at list price", async () => {
    const A = await academy("audl", KEY, { plan: "starter", trial: false, monthsAgo: 13 });
    const publish = vi.spyOn(auditRecorded, "publish");
    billing = fakeStripeBilling();
    await subscribe(A, "pro", "month");
    const msg = publish.mock.calls
      .map(([m]) => m)
      .find((m) => m.tenantId === A.tenantId && m.action === "plan.changed");
    expect(msg).toBeDefined();
    expect(msg!.changes.map((c) => c.field)).not.toContain("offer");
  });
});
