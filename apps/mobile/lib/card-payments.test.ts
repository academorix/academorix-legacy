import { describe, expect, it } from "vitest";

import {
  publishableKeyUsable,
  resolveCardPaymentsFor,
  walletSheetOptions,
} from "./card-payments";

// Placeholders shaped like publishable keys; not real keys.
const TEST = "pk_test_placeholder";
const LIVE = "pk_live_placeholder";

describe("card payments", () => {
  it("takes a test key in every build and a live key only in production", () => {
    expect(publishableKeyUsable(TEST, "development")).toBe(true);
    expect(publishableKeyUsable(TEST, "production")).toBe(true);
    expect(publishableKeyUsable(LIVE, "development")).toBe(false);
    expect(publishableKeyUsable(LIVE, "staging")).toBe(false);
    expect(publishableKeyUsable(LIVE, "production")).toBe(true);
    expect(publishableKeyUsable("", "production")).toBe(false);
    expect(publishableKeyUsable("sk_live_placeholder", "production")).toBe(false);
  });

  it("prefers the academy's Payment Config and honours its methods", () => {
    const remote = { status: "ok", publishableKey: LIVE, methods: ["card"], currencies: ["AED"] };
    expect(resolveCardPaymentsFor(remote, TEST, "production")).toEqual({
      state: "ready",
      key: LIVE,
      live: true,
      currency: "AED",
    });
    // The same live key in a staging build is never ready.
    expect(resolveCardPaymentsFor(remote, TEST, "staging").state).toBe("not_set_up");
    // The academy doesn't take cards.
    expect(
      resolveCardPaymentsFor({ ...remote, methods: ["desk"] }, TEST, "production").state,
    ).toBe("not_set_up");
    // No config answer: the build's key.
    expect(resolveCardPaymentsFor(null, TEST, "development")).toMatchObject({
      state: "ready",
      key: TEST,
      live: false,
      currency: null,
    });
  });

  it("offers Apple Pay and Google Pay only on an academy account with a known country", () => {
    expect(
      walletSheetOptions({
        merchantCountryCode: "AE",
        currency: "aed",
        appleMerchantId: "merchant.placeholder",
        live: false,
      }),
    ).toEqual({
      applePay: { merchantCountryCode: "AE" },
      googlePay: { merchantCountryCode: "AE", currencyCode: "AED", testEnv: true },
    });
    // No merchant id in the build: Google Pay only; a live key leaves Google's test environment.
    expect(
      walletSheetOptions({
        merchantCountryCode: "SA",
        currency: "SAR",
        appleMerchantId: "",
        live: true,
      }),
    ).toEqual({ googlePay: { merchantCountryCode: "SA", currencyCode: "SAR", testEnv: false } });
    // The platform account (no country) or an unknown currency: no wallets.
    expect(
      walletSheetOptions({
        merchantCountryCode: null,
        currency: "AED",
        appleMerchantId: "merchant.placeholder",
        live: false,
      }),
    ).toEqual({});
    expect(
      walletSheetOptions({
        merchantCountryCode: "AE",
        currency: null,
        appleMerchantId: "merchant.placeholder",
        live: false,
      }),
    ).toEqual({});
  });
});
