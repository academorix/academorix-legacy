import { describe, expect, it } from "vitest";

import {
  FOUNDING_OFFER_BOUNDS,
  STRIPE_TRIAL_MAX_DAYS,
  STRIPE_TRIAL_MIN_HOURS,
  clampStripeTrialEnd,
  FOUNDING_OFFER_DEFAULTS,
  FOUNDING_OFFER_SETTING_KEYS,
  foundingOffer,
  foundingOfferFromSettings,
  foundingPlacesCount,
  isFoundingOfferKey,
  offerActive,
  offerFirstChargeAt,
  offeredPeriodMinor,
  offerGrantRefusal,
  offerIsFree,
  offerLockedUntil,
  offerMonthlyPrice,
  offerNoticeDue,
  offerPriceFor,
  opsCouponProblem,
  SIGNUP_INVITE_ONLY_SETTING_KEY,
} from "../founding-offers";

const K = FOUNDING_OFFER_SETTING_KEYS;

describe("founding offer (L13, ACA-2135): terms from Ops-global settings", () => {
  const offer = FOUNDING_OFFER_DEFAULTS;

  it("defaults to 12 months free on Pro, 10 places, 30 days' notice", () => {
    expect(offer).toEqual({
      plan: "pro",
      monthlyPriceMinor: 0,
      lockMonths: 12,
      maxGrants: 10,
      noticeDays: 30,
    });
    expect(offerIsFree(offer)).toBe(true);
    expect(foundingOfferFromSettings({})).toEqual(offer);
  });

  it("changing the settings changes the terms; bad values fall back to the defaults", () => {
    const changed = foundingOfferFromSettings({
      [K.places]: 12,
      [K.freeMonths]: 6,
      [K.monthlyPriceMinor]: 9_900,
      [K.plan]: "business",
      [K.noticeDays]: 45,
    });
    // ACA-2135 (23 Nov): the price is bounded to 0..0 until a paid offer is built, so a stored
    // non-zero price reads as free; every other setting changes the terms.
    expect(changed).toEqual({
      plan: "business",
      monthlyPriceMinor: 0,
      lockMonths: 6,
      maxGrants: 12,
      noticeDays: 45,
    });
    expect(offerIsFree(changed)).toBe(true);
    expect(FOUNDING_OFFER_BOUNDS.monthlyPriceMinor).toEqual({ default: 0, min: 0, max: 0 });
    const bad = foundingOfferFromSettings({
      [K.places]: 0,
      [K.freeMonths]: 25,
      [K.monthlyPriceMinor]: 12.5,
      [K.plan]: "free_forever",
      [K.noticeDays]: "30",
    });
    expect(bad).toEqual(offer);
    expect(FOUNDING_OFFER_BOUNDS.freeMonths.max).toBeLessThanOrEqual(24);
  });

  it("ACA-2135: an operator coupon is 1-100 % for 1-24 months", () => {
    expect(opsCouponProblem(50, 3)).toBeNull();
    expect(opsCouponProblem(100, 24)).toBeNull();
    for (const [p, m] of [
      [0, 3],
      [101, 3],
      [50, 0],
      [50, 25],
      [12.5, 3],
      [50, "3"],
    ] as const)
      expect(opsCouponProblem(p, m)).toMatch(/whole number/);
    expect(SIGNUP_INVITE_ONLY_SETTING_KEY).toBe("signup.inviteOnly");
  });

  it("knows its key and nothing else, and has no closing date", () => {
    expect(isFoundingOfferKey("founding_2026")).toBe(true);
    for (const k of ["", "pro", "FOUNDING_2026", "constructor", "__proto__", null, 249])
      expect(isFoundingOfferKey(k)).toBe(false);
    expect(foundingOffer("retired_offer")).toBeNull();
    expect(foundingOffer(null)).toBeNull();
    expect(foundingOffer("founding_2026")).toEqual(offer);
    expect(Object.keys(offer)).not.toContain("grantableUntil");
  });

  it("a free offer sets no paid price (list after the free months); a paid one prices its plan", () => {
    const aed = { book: "high" as const, currency: "AED" };
    expect(offeredPeriodMinor(offer, "pro", "month", aed)).toBeNull();
    expect(offerPriceFor(offer, { ...aed, currency: "aed" })).toEqual({
      book: "high",
      currency: "AED",
      monthlyPriceMinor: 0,
    });
    const paid = { ...offer, monthlyPriceMinor: 24_900 };
    expect(offeredPeriodMinor(paid, "pro", "month", aed)).toBe(24_900);
    expect(offeredPeriodMinor(paid, "pro", "year", aed)).toBe(298_800);
    expect(offeredPeriodMinor(paid, "starter", "month", aed)).toBeNull();
    expect(offeredPeriodMinor(null, "pro", "month", aed)).toBeNull();
    expect(offerMonthlyPrice(offerPriceFor(paid, aed)!)).toEqual({
      amountMinor: 24_900,
      currency: "AED",
    });
  });

  it("is active only inside its months, from the day it was granted", () => {
    const granted = new Date("2026-11-15T10:00:00Z");
    expect(offerLockedUntil(offer, granted).toISOString()).toBe("2027-11-15T10:00:00.000Z");
    expect(offerLockedUntil(offer, granted.toISOString()).toISOString()).toBe(
      "2027-11-15T10:00:00.000Z",
    );
    expect(offerActive(offer, granted, new Date("2027-11-15T09:59:59Z"))).toBe(true);
    expect(offerActive(offer, granted, new Date("2027-11-15T10:00:00Z"))).toBe(false);
    expect(offerActive(offer, null, new Date("2026-11-16T00:00:00Z"))).toBe(false);
    expect(offerActive(null, granted, new Date("2026-11-16T00:00:00Z"))).toBe(false);
    const short = { ...offer, lockMonths: 1 };
    expect(offerLockedUntil(short, new Date("2027-01-31T08:00:00Z")).toISOString()).toBe(
      "2027-02-28T08:00:00.000Z",
    );
  });

  it("the first charge falls after the free months and never sooner than the notice period", () => {
    const granted = new Date("2026-12-14T00:00:00Z");
    const end = "2027-12-14T00:00:00.000Z";
    expect(offerFirstChargeAt(offer, granted).toISOString()).toBe(end);
    // Subscribing early: the end of the free months.
    expect(
      offerFirstChargeAt(offer, granted, { now: new Date("2026-12-20T00:00:00Z") }).toISOString(),
    ).toBe(end);
    // Notice sent on time (30 days before): the end of the free months.
    expect(
      offerFirstChargeAt(offer, granted, {
        noticeSentAt: new Date("2027-11-14T00:00:00Z"),
      }).toISOString(),
    ).toBe(end);
    // Notice sent late: the charge moves out to a full 30 days after it.
    expect(
      offerFirstChargeAt(offer, granted, {
        noticeSentAt: new Date("2027-12-01T00:00:00Z"),
      }).toISOString(),
    ).toBe("2027-12-31T00:00:00.000Z");
  });

  it("the notice is due 30 days (plus a day's margin) before the first charge, once", () => {
    const charge = new Date("2027-12-14T00:00:00Z");
    expect(offerNoticeDue(offer, charge, null, new Date("2027-11-12T23:59:59Z"))).toBe(false);
    expect(offerNoticeDue(offer, charge, null, new Date("2027-11-13T00:00:00Z"))).toBe(true);
    expect(offerNoticeDue(offer, charge, null, new Date("2027-11-14T00:00:00Z"))).toBe(true);
    expect(offerNoticeDue(offer, charge, "2027-11-14T00:00:00Z", new Date("2027-11-20"))).toBe(
      false,
    );
  });

  it("is granted while places remain, and never past the places setting", () => {
    expect(offerGrantRefusal("founding_2026", 0)).toBeNull();
    expect(offerGrantRefusal("founding_2026", 9)).toBeNull();
    expect(offerGrantRefusal("founding_2026", 10)).toBe("offer_full");
    expect(offerGrantRefusal("founding_2026", 10, { ...offer, maxGrants: 11 })).toBeNull();
    expect(offerGrantRefusal("nope", 0)).toBe("unknown_offer");
    expect(foundingPlacesCount(10, offer)).toEqual({ used: 10, total: 10, full: true });
    expect(foundingPlacesCount(3, offer)).toEqual({ used: 3, total: 10, full: false });
  });
});

describe("clampStripeTrialEnd (ACA-2161)", () => {
  const now = new Date("2026-11-25T10:00:00Z");
  const at = (ms: number) => new Date(now.getTime() + ms);
  const HOUR = 3_600_000;

  it("keeps a trial end inside Stripe's limits as it is", () => {
    const end = at(30 * 24 * HOUR);
    expect(clampStripeTrialEnd(end, now)).toEqual(end);
  });

  it("moves a first charge sooner than 48 hours out to 48 hours, never earlier", () => {
    expect(clampStripeTrialEnd(at(HOUR), now)).toEqual(at(STRIPE_TRIAL_MIN_HOURS * HOUR));
    expect(clampStripeTrialEnd(at(-5 * HOUR), now)).toEqual(at(STRIPE_TRIAL_MIN_HOURS * HOUR));
    expect(clampStripeTrialEnd(at(STRIPE_TRIAL_MIN_HOURS * HOUR), now)).toEqual(at(48 * HOUR));
  });

  it("holds a first charge further out than 730 days at 730 days", () => {
    const limit = at(STRIPE_TRIAL_MAX_DAYS * 24 * HOUR);
    expect(clampStripeTrialEnd(at(900 * 24 * HOUR), now)).toEqual(limit);
    expect(clampStripeTrialEnd(limit, now)).toEqual(limit);
  });

  it("a 24-month free period granted today stays inside the limit", () => {
    const o = foundingOffer("founding_2026", { ...FOUNDING_OFFER_DEFAULTS, lockMonths: 24 })!;
    const end = offerFirstChargeAt(o, now, { now });
    expect(clampStripeTrialEnd(end, now).getTime() - now.getTime()).toBeLessThanOrEqual(
      STRIPE_TRIAL_MAX_DAYS * 24 * HOUR,
    );
  });
});
