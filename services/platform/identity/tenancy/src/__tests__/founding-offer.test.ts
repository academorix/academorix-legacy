import { withTenant } from "@academorix/db";
import {
  ACADEMY_PLANS,
  errorCodeOf,
  FOUNDING_OFFER_DEFAULTS,
  offerLockedUntil,
  priceQuote,
  quotedPeriodMinor,
} from "@academorix/domain";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../audit/src/infra/topics";
import { redeemAcademyInvite } from "../modules/tenancy/actions/academy-invites.action";
import { db } from "../infra/database";
import { fakeStripeBilling } from "./fake-stripe-billing";
import {
  offersHeld,
  withOfferLock,
  overrideOfferClock,
} from "../modules/founding/services/founding-grants.service";
import { getOrm } from "../database/orm";
import { offerWire } from "../modules/tenancy/actions/plans.action";

import { overrideFoundingTerms } from "../modules/founding/services/founding-terms.service";

/*
 * The offer clock (the notice sweep's "now") is fixed here; the terms are pinned to the settings'
 * defaults so a concurrent settings test can never change them under these tests.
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
 * Founding Academies (backlog L13; ACA-2135, owner "founding yes" 23 Nov 2026): an operator
 * attaches `founding_2026` to an academy invite; the academy founded with it gets 12 months free on
 * Pro from its start date (the grant): its checkout is the Pro list price with Stripe's trial
 * running to the first charge, so nothing is charged inside the free months, and its billing
 * managers hear at least 30 days before that charge. At most 10 academies hold it (granted plus open
 * offer invites); there is no closing date. The terms are Ops-global settings
 * (founding-offer-settings.test.ts). Founding through the real sign-up path is in
 * founding-offer-signup.test.ts; the operator's set / clear in founding-offer-ops.test.ts.
 * Needs the Encore runtime (`encore test`).
 */

const KEY = "founding_2026";
const OFFER = FOUNDING_OFFER_DEFAULTS;
const LIST_PRO_MONTH = ACADEMY_PLANS.pro.monthlyPriceMinor;
const DAY = 86_400_000;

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

/** The academy's grant time and notice stamp, as stored. */
const offerRow = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ granted: string | null; notice: string | null }[]>(
      `SELECT offer_granted_at AS granted, offer_notice_sent_at AS notice FROM tenant_plans`,
    );
    const r = rows[0]!;
    return {
      grantedAt: r.granted ? new Date(r.granted) : null,
      noticeSentAt: r.notice ? new Date(r.notice) : null,
    };
  });

describe("the places (ACA-2135): 10 academies, open offer invites included, no closing date", () => {
  beforeEach(freeAllOfferPlaces);

  it("grants 10 and refuses the 11th with a coded error and the rule in words; revoking frees one", async () => {
    const issued: string[] = [];
    for (let i = 0; i < OFFER.maxGrants; i++) {
      const { invite } = await tenancy.opsIssueAcademyInvite({
        operatorId: "usr_op",
        email: `${testSlug(`cap${i}`)}@example.test`,
        offer: KEY,
      });
      issued.push(invite.id);
    }
    expect(issued).toHaveLength(10);
    expect(await held()).toBe(10);
    const eleventh = () =>
      tenancy.opsIssueAcademyInvite({
        operatorId: "usr_op",
        email: `${testSlug("cap11")}@example.test`,
        offer: KEY,
      });
    const refused = await eleventh().catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: "failed_precondition" });
    expect(errorCodeOf((refused as { details?: unknown }).details)).toBe(
      "tenancy_founding_offer_places_full",
    );
    expect(String((refused as Error).message)).toContain(
      "All 10 founding academy places are taken",
    );
    // The places endpoint says the same: 10 of 10 used, closed.
    expect(await tenancy.foundingPlaces({ key: KEY })).toMatchObject({
      maxGrants: 10,
      held: 10,
      left: 0,
      open: false,
    });
    // An invite without the offer is not limited by the places.
    await expect(
      tenancy.opsIssueAcademyInvite({
        operatorId: "usr_op",
        email: `${testSlug("capfree")}@example.test`,
      }),
    ).resolves.toMatchObject({ invite: { offer: null } });

    await tenancy.opsRevokeAcademyInvite({ id: issued[0]! });
    expect(await held()).toBe(9);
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

  it("there is no closing date: an invite redeemed long after it was issued still grants the offer", async () => {
    const email = `${testSlug("late")}@example.test`;
    const { invite, code } = await tenancy.opsIssueAcademyInvite({
      operatorId: "usr_op",
      email,
      offer: KEY,
    });
    // Past the old 31 December 2026 closing instant: nothing is closed.
    overrideOfferClock(() => new Date("2027-03-01T09:00:00Z"));
    try {
      await expect(redeemAcademyInvite(code, "usr_founder", email)).resolves.toEqual({
        id: invite.id,
        offer: KEY,
        offerRefused: null,
      });
      expect(await tenancy.foundingPlaces({ key: KEY })).toMatchObject({ open: true, left: 9 });
    } finally {
      overrideOfferClock(() => IN_OFFER_WINDOW);
    }
  });
});

describe("the plan view: free months, first charge, notice", () => {
  it("an academy inside its free months: free, applies, first charge 12 months after the start", async () => {
    const O = await academy("ofr", KEY);
    const plan = await tenancy.academyPlan({ authData: O.owner });
    const { grantedAt } = await offerRow(O.tenantId);
    const end = offerLockedUntil(OFFER, grantedAt!).toISOString();
    expect(plan.offer).toEqual({
      key: KEY,
      plan: "pro",
      monthly: { amountMinor: 0, currency: "AED" },
      yearly: { amountMinor: 0, currency: "AED" },
      lockMonths: 12,
      lockedUntil: end,
      free: true,
      firstChargeAt: end,
      noticeDays: 30,
      applies: true,
      notApplicable: null,
    });
    const until = Date.parse(end);
    expect(until).toBeGreaterThan(Date.now() + 360 * DAY);
    expect(until).toBeLessThan(Date.now() + 367 * DAY);
    const L = await academy("lst", null);
    expect((await tenancy.academyPlan({ authData: L.owner })).offer).toBeNull();
  });

  it("the same free offer in every market (a Saudi academy is free too, in SAR)", async () => {
    const S = await academy("osa", KEY, { country: "SA" });
    const plan = await tenancy.academyPlan({ authData: S.owner });
    expect(plan.pricing).toMatchObject({ billingCountry: "SA", currency: "SAR" });
    expect(plan.offer).toMatchObject({
      monthly: { amountMinor: 0, currency: "SAR" },
      free: true,
      applies: true,
    });
  });

  it("a retired key has no offer view", () => {
    expect(
      offerWire("retired_offer", { book: "high", currency: "AED" }, new Date(), new Date(), OFFER),
    ).toBeNull();
  });
});

describe("no charge inside the free months (ACA-2135)", () => {
  it("checkout is the Pro list price with Stripe's trial running to the first charge, 12 months out", async () => {
    for (const interval of ["month", "year"] as const) {
      const O = await academy(`free${interval}`, KEY);
      billing = fakeStripeBilling();
      await subscribe(O, "pro", interval);
      const { grantedAt } = await offerRow(O.tenantId);
      const end = offerLockedUntil(OFFER, grantedAt!);
      // The list price for the period: the offer sets no price of its own.
      expect(billing.calls("price")[0]).toMatchObject({
        plan: "pro",
        interval,
        amountMinor: quotedPeriodMinor(priceQuote(null, new Date()), "pro", interval),
      });
      // The first charge is when the free months end, not sooner: the trial covers them.
      const [checkout] = billing.calls("checkout");
      expect(checkout!.trialEnd!.toISOString()).toBe(end.toISOString());
      expect(checkout!.trialEnd!.getTime()).toBeGreaterThan(Date.now() + 360 * DAY);
      // The subscription is trialing until then, and the plan view names that first charge.
      const b = await tenancy.academyBilling({ authData: O.owner });
      expect(b.subscription).toMatchObject({ status: "trialing", trialEnd: end.toISOString() });
      expect(b.invoices).toEqual([]);
      const plan = await tenancy.academyPlan({ authData: O.owner });
      expect(plan.offer).toMatchObject({ firstChargeAt: end.toISOString(), applies: true });
      // Nothing was sent yet: the notice is a month before the first charge.
      expect((await offerRow(O.tenantId)).noticeSentAt).toBeNull();
      billing.restore();
      billing = undefined;
    }
  });

  it("after the free months: a new checkout is list price with no offer trial", async () => {
    const A = await academy("lkout", KEY, { monthsAgo: 13, trial: false });
    const plan = await tenancy.academyPlan({ authData: A.owner });
    expect(plan.offer).toMatchObject({ applies: false, notApplicable: "lock_ended" });
    billing = fakeStripeBilling();
    await subscribe(A, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({ amountMinor: LIST_PRO_MONTH });
    expect(billing.calls("checkout")[0]!.trialEnd).toBeNull();
  });

  it("another plan, or no offer, is the standard path: list price, the standard trial only", async () => {
    const S = await academy("ofs", KEY);
    billing = fakeStripeBilling();
    await subscribe(S, "business", "month");
    expect(billing.calls("price")[0]).toMatchObject({
      plan: "business",
      amountMinor: quotedPeriodMinor(priceQuote(null, new Date()), "business", "month"),
    });
    const t = billing.calls("checkout")[0]!.trialEnd;
    expect(t === null || t.getTime() < Date.now() + 16 * DAY).toBe(true);
    billing.restore();
    const L = await academy("ofl", null);
    billing = fakeStripeBilling();
    await subscribe(L, "pro", "month");
    expect(billing.calls("price")[0]).toMatchObject({ plan: "pro", amountMinor: LIST_PRO_MONTH });
    const u = billing.calls("checkout")[0]!.trialEnd;
    expect(u === null || u.getTime() < Date.now() + 16 * DAY).toBe(true);
  });
});

describe("the first-charge notice (ACA-2135): at least 30 days before, once", () => {
  it("the sweep sends it 30 days (plus a day's margin) before the first charge, never twice", async () => {
    const O = await academy("ntc", KEY);
    billing = fakeStripeBilling();
    await subscribe(O, "pro", "month");
    const charge = billing.calls("checkout")[0]!.trialEnd!;
    billing.restore();
    billing = undefined;
    try {
      // 32 days before the charge: not yet.
      overrideOfferClock(() => new Date(charge.getTime() - 32 * DAY));
      await tenancy.foundingNoticeSweep();
      expect((await offerRow(O.tenantId)).noticeSentAt).toBeNull();
      // 31 days before (the notice period plus the margin): sent, and stamped once.
      overrideOfferClock(() => new Date(charge.getTime() - 31 * DAY + 60_000));
      expect((await tenancy.foundingNoticeSweep()).sent).toBeGreaterThanOrEqual(1);
      const first = (await offerRow(O.tenantId)).noticeSentAt;
      expect(first).not.toBeNull();
      // Sent at least 30 days before the first charge.
      expect(charge.getTime() - first!.getTime()).toBeGreaterThanOrEqual(30 * DAY - 60_000);
      await tenancy.foundingNoticeSweep();
      expect((await offerRow(O.tenantId)).noticeSentAt?.toISOString()).toBe(first!.toISOString());
    } finally {
      overrideOfferClock(() => IN_OFFER_WINDOW);
    }
  });

  it("subscribing inside the notice period sends it at checkout and moves the first charge 30 days out", async () => {
    // 11 months into 12 free: the free months end in about a month, inside the notice period.
    const O = await academy("ntl", KEY, { monthsAgo: 11, trial: false });
    billing = fakeStripeBilling();
    const before = Date.now();
    await subscribe(O, "pro", "month");
    const charge = billing.calls("checkout")[0]!.trialEnd!;
    const { noticeSentAt, grantedAt } = await offerRow(O.tenantId);
    expect(noticeSentAt).not.toBeNull();
    expect(noticeSentAt!.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    // Never sooner than 30 days after the notice, and never before the free months end.
    expect(charge.getTime() - noticeSentAt!.getTime()).toBeGreaterThanOrEqual(30 * DAY - 1_000);
    expect(charge.getTime()).toBeGreaterThanOrEqual(offerLockedUntil(OFFER, grantedAt!).getTime());
  });

  it("an academy without the offer, or not subscribed, gets no founding notice", async () => {
    const N = await academy("ntn", null);
    billing = fakeStripeBilling();
    await subscribe(N, "pro", "month");
    billing.restore();
    billing = undefined;
    const U = await academy("ntu", KEY);
    try {
      overrideOfferClock(() => new Date(Date.now() + 340 * DAY));
      await tenancy.foundingNoticeSweep();
      expect((await offerRow(N.tenantId)).noticeSentAt).toBeNull();
      expect((await offerRow(U.tenantId)).noticeSentAt).toBeNull();
    } finally {
      overrideOfferClock(() => IN_OFFER_WINDOW);
    }
  });
});

describe("the subscribe audit", () => {
  it("carries the offer key and the first charge when the free offer applied", async () => {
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
        expect.objectContaining({ field: "offerFirstChargeAt" }),
        expect.objectContaining({ field: "amountMinor", after: LIST_PRO_MONTH }),
        expect.objectContaining({ field: "currency", after: "AED" }),
      ]),
    );
  });

  it("carries no offer fields after the free months", async () => {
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
