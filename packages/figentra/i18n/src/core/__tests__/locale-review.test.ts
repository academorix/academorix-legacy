import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  ACADEMORIX_LOCALE_DEFINITIONS,
  ACADEMORIX_LOCALES,
  type AcademorixLocale,
} from "../definitions/locales";
import { translatedLegalTexts, type LegalTexts } from "../check/check";
import { defineLocales, legalTextWords, machineTranslatedLocales } from "../define-locales";

/*
 * CTO rulings of 29 Nov 2026. German, Turkish, Persian and Filipino are full targets of the
 * catalogue check, marked machine-translated with native review pending. Legal and consent text
 * fails closed: a catalogue shows its own words for it only with a native review on record, so
 * every language but English and Arabic shows the approved English for those keys. Arabic is
 * recorded explicitly, with its source, never by default.
 */
const PKG = fileURLToPath(new URL("../../../", import.meta.url));
const isCatalog = (v: unknown): v is Record<string, string> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((s) => typeof s === "string");
const catalog = (code: string): Record<string, string> => {
  const v: unknown = JSON.parse(readFileSync(join(PKG, "assets", "lang", `${code}.json`), "utf8"));
  if (!isCatalog(v)) throw new Error(`${code}.json is not a flat catalogue`);
  return v;
};
const isLegalTexts = (v: unknown): v is { legalTexts: LegalTexts } =>
  typeof v === "object" && v !== null && "legalTexts" in v;
const config: unknown = JSON.parse(readFileSync(join(PKG, "check.config.json"), "utf8"));
if (!isLegalTexts(config)) throw new Error("check.config.json has no legalTexts");
const legal = config.legalTexts;

const PENDING: readonly AcademorixLocale[] = [
  "ru",
  "fr",
  "es",
  "pt-BR",
  "hi",
  "ur",
  "bn",
  "ml",
  "zh-Hans",
];
const MACHINE: readonly AcademorixLocale[] = ["de", "tr", "fa", "fil"];

describe("the locale review mark", () => {
  it("German, Turkish, Persian and Filipino carry the machine-translated mark", () => {
    for (const code of MACHINE) {
      const l = ACADEMORIX_LOCALES.get(code);
      expect(l.review, code).toBe("machine");
      expect(l.reviewNote, code).toContain("native review pending");
    }
  });

  it("the languages translated before the mark are recorded machine for legal text, owner queue", () => {
    for (const code of PENDING) {
      const l = ACADEMORIX_LOCALES.get(code);
      expect(l.review, code).toBe("machine");
      expect(l.reviewNote, code).toContain("native review pending");
      expect(l.reviewNote, code).toContain("owner queue");
    }
  });

  it("Arabic is recorded native explicitly, naming its source; English is the source", () => {
    expect(ACADEMORIX_LOCALE_DEFINITIONS.ar.review).toBe("native");
    expect(ACADEMORIX_LOCALES.get("ar").reviewNote).toContain("Owner-approved legal bundle v1.0.x");
    expect(ACADEMORIX_LOCALES.get("en").review).toBe("native");
    expect(ACADEMORIX_LOCALES.get("en").reviewNote).toContain("source catalogue");
  });

  it("only English and Arabic show their own words for legal and consent text", () => {
    const own = ACADEMORIX_LOCALES.list().filter((l) => legalTextWords(l) === "own");
    expect(own.map((l) => l.code).sort()).toEqual(["ar", "en"]);
    expect([...machineTranslatedLocales(ACADEMORIX_LOCALES)].sort()).toEqual(
      [...MACHINE, ...PENDING].sort(),
    );
  });

  it("fails closed: nothing recorded reads as the approved language, like machine", () => {
    const set = defineLocales(
      {
        en: { label: "English", nativeLabel: "English", review: "native" },
        xx: {
          label: "X",
          nativeLabel: "X",
          review: "native",
          reviewNote: "read by a native reader",
        },
        yy: { label: "Y", nativeLabel: "Y", review: "machine" },
        zz: { label: "Z", nativeLabel: "Z" },
        "en-XA": { label: "P", nativeLabel: "P", catalog: "en", pseudo: "accent", qa: true },
      },
      { defaultLocale: "en" },
    );
    expect(set.get("zz").review).toBeNull();
    expect(set.get("yy").reviewNote).toBeNull();
    expect(legalTextWords(set.get("xx"))).toBe("own");
    expect(legalTextWords(set.get("yy"))).toBe("approved");
    expect(legalTextWords(set.get("zz"))).toBe("approved");
    // A pseudo-locale transforms the source catalogue and is never listed.
    expect(machineTranslatedLocales(set)).toEqual(["yy", "zz"]);
  });

  it("mutation: dropping Arabic's record makes the legal check demand English for Arabic", () => {
    const { review: _review, reviewNote: _note, ...unrecorded } = ACADEMORIX_LOCALE_DEFINITIONS.ar;
    const without = defineLocales(
      { ...ACADEMORIX_LOCALE_DEFINITIONS, ar: unrecorded },
      { defaultLocale: "en" },
    );
    expect(without.get("ar").review).toBeNull();
    expect(legalTextWords(without.get("ar"))).toBe("approved");
    expect(machineTranslatedLocales(without)).toContain("ar");
    // The Arabic catalogue carries its own legal words, so as an unrecorded catalogue it would
    // fail legal-texts.test.ts (which takes its targets from machineTranslatedLocales).
    expect(translatedLegalTexts(catalog("en"), catalog("ar"), legal).length).toBeGreaterThan(100);
    // With the record, Arabic keeps them.
    expect(machineTranslatedLocales(ACADEMORIX_LOCALES)).not.toContain("ar");
  });
});
