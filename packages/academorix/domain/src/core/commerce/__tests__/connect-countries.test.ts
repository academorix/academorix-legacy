import { describe, expect, it } from "vitest";

import {
  CONNECT_COUNTRIES,
  connectCountriesOf,
  connectCountriesProblem,
  isConnectCountry,
} from "../connect-countries";

describe("card-payment countries", () => {
  it("the seed is the UAE", () => {
    expect(CONNECT_COUNTRIES).toEqual(["AE"]);
    expect(isConnectCountry("ae")).toBe(true);
    expect(isConnectCountry("SA")).toBe(false);
  });

  it("accepts countries we sell in, at least one, each once", () => {
    expect(connectCountriesProblem(["AE"])).toBeNull();
    expect(connectCountriesProblem(["AE", "SA"])).toBeNull();
    expect(connectCountriesProblem([])).not.toBeNull();
    expect(connectCountriesProblem(["AE", "AE"])).not.toBeNull();
    expect(connectCountriesProblem(["US"])).not.toBeNull();
    expect(connectCountriesProblem("AE")).not.toBeNull();
    expect(connectCountriesProblem(["AE", 1])).not.toBeNull();
  });

  it("uses a stored list in catalogue order, else the seed", () => {
    expect(connectCountriesOf(["SA", "AE"])).toEqual(["AE", "SA"]);
    expect(connectCountriesOf([])).toEqual(["AE"]);
    expect(connectCountriesOf(undefined)).toEqual(["AE"]);
    expect(connectCountriesOf(["XX"])).toEqual(["AE"]);
  });
});
