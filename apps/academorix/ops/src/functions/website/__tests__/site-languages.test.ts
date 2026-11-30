import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { WebsitePageLanguages } from "@academorix/api";

import { draftAhead } from "../page-detail.function.ts";
import { missingAcross } from "../pages.function.ts";
import {
  asSiteLanguage,
  isBetaLanguage,
  isRtlLanguage,
  LANGUAGE_NATIVE_NAME,
  LANGUAGE_ORDER,
  languageCode,
  languagesIn,
  missingSummary,
  MORE_LANGUAGES,
  PRIMARY_LANGUAGES,
  shortList,
  SITE_LANGUAGE_IDS,
  tallyLanguages,
} from "../site-languages.function.ts";

const row = (over: Partial<WebsitePageLanguages> = {}): WebsitePageLanguages =>
  ({
    ...Object.fromEntries(SITE_LANGUAGE_IDS.map((l) => [l, "published"])),
    ...over,
  }) as WebsitePageLanguages;

test("fifteen languages, English first, primary three then the other twelve", () => {
  assert.equal(SITE_LANGUAGE_IDS.length, 15);
  assert.deepEqual(PRIMARY_LANGUAGES, ["en", "ar", "ru"]);
  assert.equal(MORE_LANGUAGES.length, 12);
  assert.deepEqual(LANGUAGE_ORDER.slice(0, 3), ["en", "ar", "ru"]);
  assert.equal(new Set(LANGUAGE_ORDER).size, 15);
  assert.deepEqual(
    SITE_LANGUAGE_IDS.filter((l) => !isBetaLanguage(l)),
    ["en", "ar"],
  );
  assert.equal(isBetaLanguage("ru"), true);
});

test("the landing's list is the same: ids, order, own-script names, direction, Beta", () => {
  const src = readFileSync(
    new URL("../../../../../landing/src/functions/i18n/locale.function.ts", import.meta.url),
    "utf8",
  );
  const list = src.slice(src.indexOf("export const LOCALES = ["), src.indexOf("] as const;"));
  const ids = [...list.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, SITE_LANGUAGE_IDS);
  const meta = src.slice(src.indexOf("export const LOCALE_META"));
  for (const id of ids) {
    const at = meta.search(new RegExp(`\\n  "?${id}"?: \\{`));
    const block = meta.slice(at, at + 400);
    assert.equal(/label: "([^"]+)"/.exec(block)?.[1], LANGUAGE_NATIVE_NAME[id as "en"], id);
    assert.equal(/dir: "(ltr|rtl)"/.exec(block)?.[1] === "rtl", isRtlLanguage(id as "en"), id);
    assert.equal(/beta: (true|false)/.exec(block)?.[1] === "true", isBetaLanguage(id as "en"), id);
  }
});

test("tallies and lists by state", () => {
  const l = row({ hi: "draft", fr: "missing", tr: "missing", ru: "draft" });
  assert.deepEqual(tallyLanguages(l), { published: 11, draft: 2, missing: 2 });
  assert.deepEqual(tallyLanguages(l, MORE_LANGUAGES), { published: 9, draft: 1, missing: 2 });
  assert.deepEqual(languagesIn(l, "missing"), ["fr", "tr"]);
  assert.deepEqual(languagesIn(l, "draft"), ["ru", "hi"]);
});

test("a short list names three and counts the rest, in Ops order", () => {
  assert.deepEqual(shortList(["tr", "hi", "en"]), { shown: ["en", "hi", "tr"], more: 0 });
  const many = LANGUAGE_ORDER.filter((x) => x !== "en");
  assert.deepEqual(shortList(many), { shown: ["ar", "ru", "hi"], more: 11 });
});

test("pages: the languages missing across rows come back in Ops order", () => {
  const rows = [
    { missingLocales: ["tr", "ar"] },
    { missingLocales: ["hi", "ru"] },
  ] as unknown as Parameters<typeof missingAcross>[0];
  assert.deepEqual(missingAcross(rows), ["ar", "ru", "hi", "tr"]);
});

test("page detail: a draft in any of the fifteen shows how many sections are ahead", () => {
  const sections = [
    { draftLocales: ["hi", "ru"] },
    { draftLocales: ["hi"] },
  ] as unknown as Parameters<typeof draftAhead>[0];
  assert.deepEqual(draftAhead(sections), [
    { locale: "ru", sections: 1 },
    { locale: "hi", sections: 2 },
  ]);
});

test("overview: the three primary languages by count, the other twelve summed", () => {
  const s = missingSummary({ ar: 2, ru: 1, en: 0, hi: 4, tr: 4, fr: 0 });
  assert.deepEqual(s.primary, [
    { locale: "en", count: 0 },
    { locale: "ar", count: 2 },
    { locale: "ru", count: 1 },
  ]);
  assert.equal(s.more.length, 12);
  assert.equal(s.moreMax, 4);
  assert.equal(s.moreWithGaps, 2);
  assert.equal(missingSummary({}).moreWithGaps, 0);
});

test("filters and chips: ids are checked, codes are short", () => {
  assert.equal(asSiteLanguage("zh-hans"), "zh-hans");
  assert.equal(asSiteLanguage("xx"), null);
  assert.equal(asSiteLanguage(null), null);
  assert.equal(languageCode("zh-hans"), "ZH");
  assert.equal(languageCode("pt-br"), "PT");
  assert.equal(languageCode("fil"), "FIL");
});
