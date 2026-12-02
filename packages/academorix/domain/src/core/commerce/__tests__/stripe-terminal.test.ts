import { describe, expect, it } from "vitest";

import {
  STRIPE_TERMINAL_CHECKED_ON,
  STRIPE_TERMINAL_COUNTRIES,
  stripeTerminalAvailability,
} from "../stripe-terminal";
import { CONNECT_COUNTRIES } from "../connect-countries";

describe("where Stripe offers Stripe Terminal (ACA-2792 wave h5)", () => {
  it("is not offered in the UAE or Qatar, the countries we serve today", () => {
    expect(stripeTerminalAvailability("AE")).toEqual({
      available: false,
      reason: "country_not_offered",
    });
    expect(stripeTerminalAvailability("QA")).toEqual({
      available: false,
      reason: "country_not_offered",
    });
    expect(STRIPE_TERMINAL_COUNTRIES).not.toContain("AE");
    expect(STRIPE_TERMINAL_COUNTRIES).not.toContain("QA");
  });

  it("is off for every country an academy can connect Stripe in today", () => {
    for (const country of CONNECT_COUNTRIES)
      expect([country, stripeTerminalAvailability(country).available]).toEqual([country, false]);
  });

  it("is offered where Stripe lists Terminal as generally available, in any case", () => {
    expect(stripeTerminalAvailability("GB")).toEqual({ available: true, country: "GB" });
    expect(stripeTerminalAvailability(" us ")).toEqual({ available: true, country: "US" });
  });

  it("leaves out countries Stripe lists only in public preview", () => {
    for (const country of ["MX", "HK", "GI"])
      expect([country, stripeTerminalAvailability(country).available]).toEqual([country, false]);
  });

  it("answers no_account when the academy has no Stripe account", () => {
    for (const country of [null, undefined, "", "  "])
      expect(stripeTerminalAvailability(country)).toEqual({
        available: false,
        reason: "no_account",
      });
  });

  it("keeps the list sorted, unique and in ISO alpha-2, with the date it was checked", () => {
    expect([...STRIPE_TERMINAL_COUNTRIES].sort()).toEqual([...STRIPE_TERMINAL_COUNTRIES]);
    expect(new Set(STRIPE_TERMINAL_COUNTRIES).size).toBe(STRIPE_TERMINAL_COUNTRIES.length);
    for (const country of STRIPE_TERMINAL_COUNTRIES) expect(country).toMatch(/^[A-Z]{2}$/);
    expect(Object.isFrozen(STRIPE_TERMINAL_COUNTRIES)).toBe(true);
    expect(STRIPE_TERMINAL_CHECKED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
