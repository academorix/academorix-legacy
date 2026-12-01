import { describe, expect, it } from "vitest";

import { capitalOf, CITIES, citiesOf, cityByName, cityName } from "../cities";
import { CITY_NAMES, CITY_NAME_LOCALES } from "../cities-names";
import { SITE_LOCALES } from "#core/site/site";
import { SIGNUP_COUNTRIES } from "../signup";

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

  it("names every city in all fifteen languages, in each language's script", () => {
    const script: Record<string, RegExp> = {
      hi: /[\u0900-\u097F]/,
      ur: /[\u0600-\u06FF]/,
      bn: /[\u0980-\u09FF]/,
      ml: /[\u0D00-\u0D7F]/,
      fa: /[\u0600-\u06FF]/,
      "zh-Hans": /[\u4E00-\u9FFF]/,
      ar: /[\u0600-\u06FF]/,
      ru: /[\u0400-\u04FF]/,
    };
    // The table holds exactly the built-in cities, and each row has the twelve languages.
    expect(Object.keys(CITY_NAMES).sort()).toEqual(CITIES.map((x) => x.id).sort());
    for (const x of CITIES) {
      expect(CITY_NAMES[x.id], x.id).toHaveLength(CITY_NAME_LOCALES.length);
      for (const l of SITE_LOCALES) {
        const n = cityName(x, l);
        expect(n.trim(), `${x.id} ${l}`).not.toBe("");
        expect(n, `${x.id} ${l}`).toBe(n.trim());
        expect(n, `${x.id} ${l}`).toMatch(script[l] ?? /./);
        // Latin digits and no stray Latin letters inside a non-Latin script's name.
        expect(!script[l] || !/[A-Za-z]/.test(n), `${x.id} ${l}`).toBe(true);
      }
    }
  });

  it("finds a stored name in any of the fifteen languages and sorts in the language", () => {
    expect(cityByName("AE", "दुबई")?.id).toBe("ae-dubai");
    expect(cityByName("SA", "Dschidda")?.id).toBe("sa-jeddah");
    expect(cityByName("QA", "多哈")?.id).toBe("qa-doha");
    expect(cityByName("AE", "多哈")).toBeNull();
    for (const l of SITE_LOCALES) {
      const list = citiesOf("AE", l);
      expect(list[0]!.capital, l).toBe(true);
      const rest = list.slice(1).map((x) => x.names[l]);
      expect(rest, l).toEqual([...rest].sort((a, b) => a.localeCompare(b, l)));
    }
  });
});
