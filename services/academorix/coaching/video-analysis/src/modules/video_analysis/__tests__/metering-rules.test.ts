// Academorix file contract:
// Purpose: pins the two operator-set video rates: no default, validated, integer money only (minor units, micro-US$), and nothing priced while unset.
// Boundary: pure functions only; runs without Encore or a database.
// Runtime: vitest
// Governing contract: apps/academorix/help/src/internal/adr/0073-video-analysis-cpu-doha.md

import { describe, expect, it } from "vitest";

import {
  CLOUDRUN_RATE_KEY,
  cloudRunRateError,
  cloudRunRateOf,
  footageAmountMinor,
  FOOTAGE_PRICE_KEY,
  footagePriceError,
  footagePriceOf,
  MAX_CLOUDRUN_MICROS_PER_HOUR,
  MAX_FOOTAGE_MINOR,
} from "../functions/metering-rules.function";
import settings from "../../skills_challenges/functions/settings-definitions.function";

describe("the price of a footage minute (owner decision D5)", () => {
  it("neither rate has a default: both settings are null until an operator sets them", () => {
    for (const key of [FOOTAGE_PRICE_KEY, CLOUDRUN_RATE_KEY] as const) {
      expect(settings[key].default, key).toBeNull();
      expect(settings[key].scopes, key).toEqual(["platform"]);
      expect(settings[key].operatorOnly, key).toBe(true);
    }
  });

  it("accepts null or a currency with whole minor units, nothing else", () => {
    expect(footagePriceError(null)).toBeNull();
    expect(footagePriceError({ currency: "AED", minor: 48 })).toBeNull();
    expect(footagePriceError({ currency: "USD", minor: MAX_FOOTAGE_MINOR })).toBeNull();
    expect(footagePriceError({ currency: "AED", minor: 0.5 })).not.toBeNull();
    expect(footagePriceError({ currency: "AED", minor: 0 })).not.toBeNull();
    expect(footagePriceError({ currency: "AED", minor: -1 })).not.toBeNull();
    expect(footagePriceError({ currency: "AED", minor: MAX_FOOTAGE_MINOR + 1 })).not.toBeNull();
    expect(footagePriceError({ currency: "EUR", minor: 48 })).not.toBeNull();
    expect(footagePriceError({ currency: "AED", minor: 48, perHour: true })).not.toBeNull();
    expect(footagePriceError(48)).not.toBeNull();
    expect(footagePriceError([])).not.toBeNull();
  });

  it("reads as null while unset or invalid, never a guessed price", () => {
    expect(footagePriceOf(null)).toBeNull();
    expect(footagePriceOf(undefined)).toBeNull();
    expect(footagePriceOf({ currency: "AED", minor: 1.5 })).toBeNull();
    expect(footagePriceOf({ currency: "SAR", minor: 47 })).toEqual({ currency: "SAR", minor: 47 });
  });

  it("minutes x price is an integer in minor units; no price, no amount", () => {
    expect(footageAmountMinor(91, { currency: "AED", minor: 48 })).toBe(4368);
    expect(footageAmountMinor(0, { currency: "AED", minor: 48 })).toBe(0);
    expect(footageAmountMinor(91, null)).toBeNull();
    expect(Number.isInteger(footageAmountMinor(1234, { currency: "USD", minor: 13 }))).toBe(true);
  });
});

describe("the CPU job's hourly rate (ADR 0073 rule 12)", () => {
  it("accepts null or whole micro-US$ per hour within the cap", () => {
    expect(cloudRunRateError(null)).toBeNull();
    expect(cloudRunRateError(1_250_000)).toBeNull();
    expect(cloudRunRateError(MAX_CLOUDRUN_MICROS_PER_HOUR)).toBeNull();
    expect(cloudRunRateError(MAX_CLOUDRUN_MICROS_PER_HOUR + 1)).not.toBeNull();
    expect(cloudRunRateError(0)).not.toBeNull();
    expect(cloudRunRateError(1.25)).not.toBeNull();
    expect(cloudRunRateError("1250000")).not.toBeNull();
  });

  it("reads as null while unset or invalid", () => {
    expect(cloudRunRateOf(null)).toBeNull();
    expect(cloudRunRateOf(undefined)).toBeNull();
    expect(cloudRunRateOf(-1)).toBeNull();
    expect(cloudRunRateOf(1_250_000)).toBe(1_250_000);
  });
});
