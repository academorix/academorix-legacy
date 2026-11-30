import { afterEach, describe, expect, it } from "vitest";

import { connectCountriesForTest, connectCountryOn } from "../functions/connect-countries.function";

/*
 * The card-payment (Stripe Connect) countries as a platform setting (`markets.connect.countries`).
 * The pin stands in for the stored value; it is cleared after every test.
 */

afterEach(() => connectCountriesForTest(undefined));

describe("connectCountryOn", () => {
  it("is true for a listed country in any case, false for null, undefined and empty", async () => {
    connectCountriesForTest(["AE"]);
    expect(await connectCountryOn("AE")).toBe(true);
    expect(await connectCountryOn("ae")).toBe(true);
    expect(await connectCountryOn("Ae")).toBe(true);
    expect(await connectCountryOn(null)).toBe(false);
    expect(await connectCountryOn(undefined)).toBe(false);
    expect(await connectCountryOn("")).toBe(false);
  });

  it("follows the list in force: SA is on with ['AE','SA'], KW is off", async () => {
    connectCountriesForTest(["AE"]);
    expect(await connectCountryOn("SA")).toBe(false);
    connectCountriesForTest(["AE", "SA"]);
    expect(await connectCountryOn("SA")).toBe(true);
    expect(await connectCountryOn("sa")).toBe(true);
    expect(await connectCountryOn("KW")).toBe(false);
  });
});
