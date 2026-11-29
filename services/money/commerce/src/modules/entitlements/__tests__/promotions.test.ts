import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { linkFamily } from "../../../../../../academy/people/src/__tests__/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";
import type { FundingQuoteRequest } from "../actions/funding";

/*
 * Spec 058 E.35: a promotion code that targets pay-as-you-go prices a PAYG booking at quote and
 * reserve, the price is locked on the funding (a later change to the code never re-prices it),
 * the code is redeemed once per booking, and the per-family limit is honoured. A code that
 * doesn't target PAYG, or a session outside its days, says why.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
let W: World;
let promoId = "";

/** A session `days` ahead at 17:00 UTC (weekday = that date's). */
const session = (days: number): FundingQuoteRequest["session"] => {
  const startsAt = new Date(Date.now() + days * 86_400_000);
  startsAt.setUTCHours(17, 0, 0, 0);
  return {
    sessionId: newPublicId("event"),
    kind: "training",
    scopePath: W.dubai.path,
    startsAt: startsAt.toISOString(),
    date: startsAt.toISOString().slice(0, 10),
  };
};

const ask = (s: FundingQuoteRequest["session"], promoCode?: string): FundingQuoteRequest => ({
  athleteId: W.athleteId,
  payerUserId: W.family.userID,
  session: s,
  paygAuthorized: true,
  promoCode: promoCode ?? null,
});

const fundingOf = async (bookingId: string) =>
  (
    await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<
        {
          amount_minor: string;
          list_minor: string;
          promotion_minor: string;
          promotion_id: string | null;
        }[]
      >(
        `SELECT amount_minor::text, list_minor::text, promotion_minor::text,
                promotion_id::text AS promotion_id
           FROM booking_fundings WHERE tenant_id = ${T} AND booking_id = ?`,
        [fromPublicId("sessionBooking", bookingId)],
      ),
    )
  )[0]!;

beforeAll(async () => {
  W = await makeWorld("promo");
  // Both families quote for the same child here: link both (re-review M).
  for (const f of [W.family, W.family2])
    await linkFamily(W.tenantId, f.userID, [W.athleteId, W.athlete2Id]);
  // Settings first: the settings cache is per tenant and these tests never see invalidations.
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "payg.unpaid", value: "permit" },
    { authData: W.owner },
  );
  const rate = await commerce.createPaygRate(
    { idempotencyKey: idem(), name: "Drop-in" },
    { authData: W.owner },
  );
  await commerce.publishPriceVersion(
    {
      idempotencyKey: idem(),
      offerId: rate.id,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      priceMinor: 10_000,
      currency: "AED",
    },
    { authData: W.owner },
  );
  promoId = (
    await commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: "Drop-in welcome",
        code: "DROPIN20",
        kind: "percent",
        value: 2_000,
        currency: null,
        appliesTo: ["payg"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: 1,
        minSubtotalMinor: 0,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("E.35 promotions on pay-as-you-go bookings", () => {
  it("quotes the list price, then the code's price", async () => {
    const s = session(3);
    const plain = await commerce.quoteFunding(ask(s), { authData: W.family });
    expect(plain).toMatchObject({ source: "payg", amountMinor: 10_000, listMinor: 10_000 });
    const coded = await commerce.quoteFunding(ask(s, "dropin20"), { authData: W.family });
    expect(coded).toMatchObject({
      source: "payg",
      amountMinor: 8_000,
      listMinor: 10_000,
      promotionMinor: 2_000,
      promotionMessage: null,
    });
    const unknown = await commerce.quoteFunding(ask(s, "NOPE"), { authData: W.family });
    expect(unknown).toMatchObject({ amountMinor: 10_000, promotionMessage: "Unknown code" });
  });

  it("locks the price on the funding, redeems once, and honours the per-family limit", async () => {
    const booking = newPublicId("sessionBooking");
    const req = { ...ask(session(4), "DROPIN20"), bookingId: booking };
    await commerce.reserveFunding(req, { authData: W.family });
    await commerce.reserveFunding(req, { authData: W.family });
    expect(await fundingOf(booking)).toMatchObject({
      amount_minor: "8000",
      list_minor: "10000",
      promotion_minor: "2000",
      promotion_id: fromPublicId("discount", promoId),
    });
    // The code changes afterwards: the booking keeps its locked price.
    await commerce.upsertDiscount(
      {
        id: promoId,
        idempotencyKey: idem(),
        name: "Drop-in welcome",
        code: "DROPIN20",
        kind: "percent",
        value: 5_000,
        currency: null,
        appliesTo: ["payg"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: 1,
        minSubtotalMinor: 0,
        active: true,
      },
      { authData: W.owner },
    );
    expect((await fundingOf(booking)).amount_minor).toBe("8000");
    // Used once by this family: the next booking pays the list price and says why.
    const again = await commerce.quoteFunding(ask(session(5), "DROPIN20"), {
      authData: W.family,
    });
    expect(again.amountMinor).toBe(10_000);
    expect(again.promotionMessage).not.toBeNull();
  });

  it("a code for other items, or a session outside its days, doesn't apply", async () => {
    await commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: "Kit only",
        code: "KITONLY",
        kind: "percent",
        value: 1_000,
        currency: null,
        appliesTo: ["kit"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
      },
      { authData: W.owner },
    );
    const s = session(3);
    // The family quotes as its own payer (review H1: nobody names another payer).
    const kit = await commerce.quoteFunding(
      { ...ask(s, "KITONLY"), payerUserId: W.family2.userID },
      { authData: W.family2 },
    );
    expect(kit).toMatchObject({ amountMinor: 10_000 });
    expect(kit.promotionMessage).not.toBeNull();

    const other = (new Date(s.startsAt).getUTCDay() + 1) % 7;
    await commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: "Off-peak",
        code: "OFFPEAK",
        kind: "fixed",
        value: 1_500,
        currency: "AED",
        appliesTo: ["payg"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: null,
        minSubtotalMinor: 0,
        active: true,
        sessionEligibility: { weekdays: [other] },
      },
      { authData: W.owner },
    );
    const offDay = await commerce.quoteFunding(
      { ...ask(s, "OFFPEAK"), payerUserId: W.family2.userID },
      { authData: W.family2 },
    );
    expect(offDay.amountMinor).toBe(10_000);
    expect(offDay.promotionMessage).toBe("This code doesn't apply to this session");
  });
});

describe("E.35 promotions on session packs", () => {
  let packId = "";
  const packCode = "PACK20";

  beforeAll(async () => {
    packId = (
      await commerce.upsertProduct(
        {
          idempotencyKey: idem(),
          kind: "session_pack",
          name: "4-session pack",
          description: "Four sessions",
          priceMinor: 20_000,
          currency: "AED",
          returnWindowDays: null,
          variants: [],
          sessions: 4,
          active: true,
        },
        { authData: W.owner },
      )
    ).id;
    await commerce.upsertDiscount(
      {
        idempotencyKey: idem(),
        name: "Pack welcome",
        code: packCode,
        kind: "percent",
        value: 2_000,
        currency: null,
        appliesTo: ["session_pack"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: null,
        perPayerLimit: 1,
        minSubtotalMinor: 0,
        active: true,
      },
      { authData: W.owner },
    );
  });

  it("takes the code off the pack's order once, and the second use is refused with the reason", async () => {
    const plain = await commerce.buyPack(
      { idempotencyKey: idem(), id: packId, athleteId: W.athleteId },
      { authData: W.family },
    );
    expect(plain.promotionMinor).toBe(0);
    const key = idem();
    const req = { idempotencyKey: key, id: packId, athleteId: W.athleteId, promoCode: "pack20" };
    const coded = await commerce.buyPack(req, { authData: W.family });
    expect(coded.promotionMinor).toBe(4_000);
    expect(coded.amountMinor).toBeLessThan(plain.amountMinor);
    // A retried tap answers the same order; the code is redeemed once.
    expect(await commerce.buyPack(req, { authData: W.family })).toEqual(coded);
    const redeemed = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT COUNT(*)::int AS n FROM discount_redemptions r JOIN discounts d ON d.id = r.discount_id
          WHERE r.tenant_id = ${T} AND d.code = ?`,
        [packCode],
      ),
    );
    expect(redeemed[0]!.n).toBe(1);
    // Per family once: the next purchase with the code is refused, never silently full price.
    await expect(
      commerce.buyPack(
        { idempotencyKey: idem(), id: packId, athleteId: W.athleteId, promoCode: packCode },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a code for pay as you go doesn't take anything off a pack", async () => {
    await expect(
      commerce.buyPack(
        { idempotencyKey: idem(), id: packId, athleteId: W.athlete2Id, promoCode: "DROPIN20" },
        { authData: W.family2 },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
