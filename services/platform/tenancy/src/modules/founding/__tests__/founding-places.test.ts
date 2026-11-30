import { FOUNDING_OFFER_DEFAULTS } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { overrideFoundingTerms } from "../services/founding-terms.service";

/*
 * `foundingPlaces` (internal): the places and terms the website's `{placesLeft}`, the public
 * catalogue and the operator's places line show. Counts and the Ops-global terms only (no academy,
 * invite or person); no closing date (ACA-2135): open while a place remains.
 */

beforeAll(() => overrideFoundingTerms(FOUNDING_OFFER_DEFAULTS));
afterAll(() => overrideFoundingTerms(null));

describe("foundingPlaces", () => {
  it("answers the places, what is held and what is left, and the terms in force", async () => {
    const r = await tenancy.foundingPlaces({ key: "founding_2026" });
    expect(Object.keys(r).sort()).toEqual(["held", "key", "left", "maxGrants", "open", "terms"]);
    expect(r.maxGrants).toBe(10);
    expect(r.held).toBeGreaterThanOrEqual(0);
    expect(r.left).toBe(Math.max(0, 10 - r.held!));
    expect(r.open).toBe(r.left! > 0);
    expect(r.terms).toEqual({ plan: "pro", freeMonths: 12, monthlyPriceMinor: 0, noticeDays: 30 });
  });

  it("an unknown offer has no number at all", async () => {
    expect(await tenancy.foundingPlaces({ key: "founding_1999" })).toEqual({
      key: "founding_1999",
      maxGrants: null,
      held: null,
      left: null,
      open: false,
      terms: null,
    });
  });
});
