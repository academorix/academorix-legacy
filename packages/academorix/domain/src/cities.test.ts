import { describe, expect, it } from "vitest";

import { capitalOf, CITIES, citiesOf, cityByName } from "./cities";
import { SIGNUP_COUNTRIES } from "./signup";

describe("built-in city list (M5)", () => {
  it("covers every sign-up country with exactly one capital", () => {
    for (const country of SIGNUP_COUNTRIES) {
      const list = citiesOf(country);
      expect(list.length, country).toBeGreaterThanOrEqual(5);
      expect(
        list.filter((x) => x.capital),
        country,
      ).toHaveLength(1);
      expect(list[0]!.capital, `${country} capital first`).toBe(true);
    }
    expect(capitalOf("AE")?.en).toBe("Abu Dhabi");
    expect(capitalOf("sa")?.en).toBe("Riyadh");
    expect(capitalOf("FR")).toBeNull();
  });

  it("has unique ids and every name in en, ar and ru", () => {
    expect(new Set(CITIES.map((x) => x.id)).size).toBe(CITIES.length);
    for (const x of CITIES) {
      expect(x.id.startsWith(`${x.country.toLowerCase()}-`)).toBe(true);
      expect(x.en.trim()).toBe(x.en);
      expect(x.ar).toMatch(/[؀-ۿ]/);
      expect(x.ru).toMatch(/[Ѐ-ӿ]/);
    }
  });

  it("matches a stored name in any language and case, and only in its own country", () => {
    expect(cityByName("AE", "dubai")?.id).toBe("ae-dubai");
    expect(cityByName("AE", "  Dubai ")?.id).toBe("ae-dubai");
    expect(cityByName("AE", "دبي")?.id).toBe("ae-dubai");
    expect(cityByName("AE", "Дубай")?.id).toBe("ae-dubai");
    expect(cityByName("SA", "Dubai")).toBeNull();
    // A town missing from the list stays free text ("Other").
    expect(cityByName("AE", "Hatta")).toBeNull();
    expect(cityByName("AE", "")).toBeNull();
  });

  it("sorts the rest by name in the person's language", () => {
    const en = citiesOf("AE", "en")
      .slice(1)
      .map((x) => x.en);
    expect(en).toEqual([...en].sort((a, b) => a.localeCompare(b, "en")));
    const ar = citiesOf("AE", "ar")
      .slice(1)
      .map((x) => x.ar);
    expect(ar).toEqual([...ar].sort((a, b) => a.localeCompare(b, "ar")));
  });
});
