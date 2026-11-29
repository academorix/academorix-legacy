import { describe, expect, it } from "vitest";

import { SITE_LOCALES, emptySite } from "../site";
import { siteLanguageReadiness } from "../site-language-readiness";
import {
  checkLanguageRead,
  isSiteReadDay,
  siteBetaProblem,
  siteBetaUnconfirmed,
} from "../site-language-reads";
import { SITE_LOCALE_INFO } from "../site-locales";
import { upgradeSite } from "../site-v2";

const TODAY = "2026-11-16";
const ok = { locale: "hi", readerName: "Anjali Verma", readOn: "2026-11-10" };

describe("a native reader's record", () => {
  it("accepts a Beta language, a name and a day that is not in the future", () => {
    expect(checkLanguageRead(ok, TODAY)).toBeNull();
    expect(checkLanguageRead({ ...ok, readOn: TODAY }, TODAY)).toBeNull();
    for (const l of SITE_LOCALES.filter((x) => SITE_LOCALE_INFO[x].beta))
      expect(checkLanguageRead({ ...ok, locale: l }, TODAY), l).toBeNull();
  });

  it("refuses a language that ships, an unknown one, a bad name and a bad or future day", () => {
    for (const l of ["en", "ar", "ru"])
      expect(checkLanguageRead({ ...ok, locale: l }, TODAY), l).toBe("language_not_beta");
    expect(checkLanguageRead({ ...ok, locale: "xx" }, TODAY)).toBe("language_unknown");
    expect(checkLanguageRead({ ...ok, locale: 5 }, TODAY)).toBe("language_unknown");
    for (const readerName of ["", " ", "A", "x".repeat(81), "Anjali\nVerma", 7, null])
      expect(checkLanguageRead({ ...ok, readerName }, TODAY), String(readerName)).toBe(
        "reader_invalid",
      );
    for (const readOn of ["", "10/11/2026", "2026-02-30", "2025-12-31", "2026-13-01", 20261110])
      expect(checkLanguageRead({ ...ok, readOn }, TODAY), String(readOn)).toBe("date_invalid");
    expect(checkLanguageRead({ ...ok, readOn: "2026-11-17" }, TODAY)).toBe("date_future");
    expect(checkLanguageRead({ ...ok, readOn: "2027-01-01" }, TODAY)).toBe("date_future");
  });

  it("knows a real calendar day", () => {
    expect(isSiteReadDay("2028-02-29")).toBe(true);
    expect(isSiteReadDay("2026-02-29")).toBe(false);
    expect(isSiteReadDay("2026-4-1")).toBe(false);
  });
});

describe("the Beta rule at publish", () => {
  const doc = () => {
    const d = upgradeSite(emptySite("Elite", "en"));
    d.locales = ["en", "ar", "hi", "ur"];
    return d;
  };

  it("names the Beta languages a site turns on that nobody confirmed or read", () => {
    const d = doc();
    expect(siteBetaUnconfirmed(d)).toEqual(["hi", "ur"]);
    d.betaConfirmed = ["hi"];
    expect(siteBetaUnconfirmed(d)).toEqual(["ur"]);
    // A native reader's record stands in for the academy's confirmation.
    expect(siteBetaUnconfirmed(d, ["ur"])).toEqual([]);
    d.betaConfirmed = ["hi", "ur"];
    expect(siteBetaUnconfirmed(d)).toEqual([]);
  });

  it("a Beta default language needs the confirmation too, and a language that is off needs none", () => {
    const d = doc();
    d.defaultLocale = "de";
    d.locales = ["de", "en"];
    expect(siteBetaUnconfirmed(d)).toEqual(["de"]);
    d.locales = ["en", "ar"];
    d.defaultLocale = "en";
    d.betaConfirmed = [];
    expect(siteBetaUnconfirmed(d)).toEqual([]);
  });

  it("says it in one plain sentence", () => {
    expect(siteBetaProblem(["hi"])).toBe(
      "betaConfirmed: Hindi is a Beta language not yet read by a native reader; confirm it before publishing",
    );
    expect(siteBetaProblem(["hi", "ur", "fa"])).toMatch(
      /^betaConfirmed: Hindi, Urdu and Persian are Beta/,
    );
  });

  it("readiness: a language a native reader has read is no longer Beta", () => {
    const d = doc();
    const plain = siteLanguageReadiness(d).map((x) => [x.locale, x.beta, x.betaConfirmed]);
    expect(plain).toEqual([
      ["en", false, true],
      ["ar", false, true],
      ["hi", true, false],
      ["ur", true, false],
    ]);
    const read = siteLanguageReadiness(d, d.locales, ["hi"]).map((x) => [
      x.locale,
      x.beta,
      x.betaConfirmed,
    ]);
    expect(read[2]).toEqual(["hi", false, true]);
    expect(read[3]).toEqual(["ur", true, false]);
  });
});
