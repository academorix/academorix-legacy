import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { configureFormats, formatDate, formatDateIn, setFormatLocale } from "../datetime";

/*
 * ACA-3020 (RTL screenshots, i1s): a legal or consent sentence shown in the approved English on an
 * Urdu or Arabic page carries an English date. The page language's date put a right-to-left month
 * name inside the left-to-right sentence and reordered its numbers ("1 2026 ،اکتوبر").
 */

const RTL_LETTER = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

describe("formatDateIn", () => {
  afterEach(() => setFormatLocale("en"));

  it("writes an English date, Western digits, for a text shown in English on an Urdu page", () => {
    configureFormats({ dateFormat: "locale", timeFormat: "locale", timezone: "UTC" });
    setFormatLocale("ur");
    const own = formatDate("2026-10-01T09:00:00Z");
    assert.match(own, RTL_LETTER, "the page's own date is Urdu");
    const english = formatDateIn("2026-10-01T09:00:00Z", "en");
    assert.equal(english, "1 Oct 2026");
    assert.doesNotMatch(english, RTL_LETTER);
  });

  it("an Arabic page with Arabic-Indic digits still gets Western digits in the English text", () => {
    setFormatLocale("ar-u-nu-arab");
    assert.equal(formatDateIn("2026-11-20", "en"), "20 Nov 2026");
  });

  it("a text in the page's own language (langOf null) keeps the page's date", () => {
    setFormatLocale("ur");
    assert.equal(formatDateIn("2026-10-01", null), formatDate("2026-10-01"));
  });

  it("a timestamp is read in the person's zone", () => {
    configureFormats({ dateFormat: "locale", timeFormat: "locale", timezone: "Asia/Dubai" });
    // 22:30 UTC on 30 Sep is 02:30 on 1 Oct in Dubai.
    assert.equal(formatDateIn("2026-09-30T22:30:00Z", "en"), "1 Oct 2026");
  });
});
