import { ACADEMORIX_SCOPE_TYPES, SPORTS, TERMINOLOGY_KEYS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import config from "../../../../check.config.json";
import ar from "../../../../assets/lang/ar.json";
import en from "../../../../assets/lang/en.json";
import ru from "../../../../assets/lang/ru.json";

/*
 * ACA-2154: an Arabic reader saw "Regions" in English on /academy/regions and /settings/structure.
 * Every scope level word and every sport term the console or the app shows is read from the
 * catalogue, so each must exist in en, ar and ru, and the ar / ru word must not be the English one
 * left in place.
 */

// Words the i18n check already allows to match English (e.g. Russian "MVP").
const allowIdentical = new Set<string>(config.allowIdentical);
const catalogs = { en, ar, ru } as Record<string, Record<string, string>>;

const levelKeys = ACADEMORIX_SCOPE_TYPES.keys.flatMap((k) => [
  `scope.${k}.one`,
  `scope.${k}.other`,
]);
const termKeys = [
  ...TERMINOLOGY_KEYS.map((k) => `console.sportsSettings.term.${k}`),
  ...Object.keys(SPORTS).flatMap((s) =>
    TERMINOLOGY_KEYS.map((k) => `mobile.sport.terms.${s}.${k}`),
  ),
];

describe("level and term words (ACA-2154)", () => {
  it.each(["en", "ar", "ru"])("every level and term key has a %s word", (lang) => {
    const missing = [...levelKeys, ...termKeys].filter((k) => !catalogs[lang]![k]?.trim());
    expect(missing).toEqual([]);
  });

  it.each(["ar", "ru"])("no %s level or term word is the English one left in place", (lang) => {
    const same = [...levelKeys, ...termKeys].filter(
      (k) => !allowIdentical.has(k) && catalogs[lang]![k] === en[k as keyof typeof en],
    );
    expect(same).toEqual([]);
  });
});
