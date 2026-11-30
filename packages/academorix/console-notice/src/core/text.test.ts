import { describe, expect, it } from "vitest";

import { NOTICE_TEXT } from "#core/notice.generated";
import { resolveNoticeText } from "#core/text";

describe("resolveNoticeText", () => {
  it("has real English, Arabic and Russian words from the catalogues", () => {
    expect(NOTICE_TEXT.en.stop).toBe("STOP.");
    expect(NOTICE_TEXT.ar?.stop).toBeTruthy();
    expect(NOTICE_TEXT.ar?.warning).toBeTruthy();
    expect(NOTICE_TEXT.ru?.stop).toBeTruthy();
    expect(NOTICE_TEXT.ru?.warning).toBeTruthy();
    expect(NOTICE_TEXT.ar?.warning).not.toBe(NOTICE_TEXT.en.warning);
    expect(NOTICE_TEXT.ru?.warning).not.toBe(NOTICE_TEXT.en.warning);
  });

  it("falls back to English for an unknown, empty or missing locale", () => {
    for (const locale of ["xx-YY", "klingon", "", "  ", null, undefined])
      expect(resolveNoticeText(locale)).toEqual(NOTICE_TEXT.en);
  });

  it("falls back to English for a language without its own words", () => {
    expect(resolveNoticeText("fr")).toEqual(NOTICE_TEXT.en);
    expect(resolveNoticeText("zh-Hans")).toEqual(NOTICE_TEXT.en);
  });

  it("matches the exact catalogue, then its language, in any case", () => {
    const ar = { ...NOTICE_TEXT.en, ...NOTICE_TEXT.ar };
    expect(resolveNoticeText("ar")).toEqual(ar);
    expect(resolveNoticeText("ar-EG")).toEqual(ar);
    expect(resolveNoticeText("AR_ae")).toEqual(ar);
    expect(resolveNoticeText("ru-RU")).toEqual({ ...NOTICE_TEXT.en, ...NOTICE_TEXT.ru });
  });
});
