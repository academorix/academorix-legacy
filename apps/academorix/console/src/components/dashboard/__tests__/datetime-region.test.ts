import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import {
  configureFormats,
  formatDate,
  formatDateTime,
  formatTime,
  setFormatLocale,
} from "../datetime";

/*
 * ACA-2646: an en-GB session reads British dates and the 24-hour clock through the shared
 * formatters, and every other locale writes what it wrote before. The tags are the ones the console's
 * i18n builds (language + region + digits; `lib/format-region.ts` adds the region for English).
 */

const prefs = (timeFormat: "locale" | "h12" | "h24" = "locale") =>
  configureFormats({ dateFormat: "locale", timeFormat, timezone: "UTC" });

afterEach(() => {
  setFormatLocale("en");
  configureFormats({ dateFormat: "locale", timeFormat: "locale", timezone: "academy" });
});

describe("the shared date and time formatters", () => {
  it("write en-GB dates and the 24-hour clock in an en-GB session", () => {
    prefs();
    setFormatLocale("en-GB-u-nu-latn");
    assert.equal(formatDate("2026-11-14"), "14 Nov 2026");
    assert.equal(formatTime("2026-11-14T16:40:00Z"), "16:40");
    assert.equal(formatTime("2026-11-14T00:05:00Z"), "00:05");
    assert.equal(formatDateTime("2026-11-14T16:40:00Z"), "14 Nov 2026, 16:40");
  });

  it("leave US English and Arabic as they were", () => {
    prefs();
    setFormatLocale("en-u-nu-latn");
    assert.equal(formatDate("2026-11-14"), "Nov 14, 2026");
    assert.equal(formatTime("2026-11-14T16:40:00Z"), "16:40");
    setFormatLocale("ar-u-nu-latn");
    const arabic = new Intl.DateTimeFormat("ar-u-nu-latn", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date("2026-11-14T12:00:00"));
    assert.equal(formatDate("2026-11-14"), arabic);
  });

  it("midnight is 00:00 on the 24-hour clock, never 24:00", () => {
    prefs();
    setFormatLocale("en-u-nu-latn");
    assert.equal(formatTime("2026-11-14T00:00:00Z"), "00:00");
  });

  it("still honour a person who chose the 12-hour clock", () => {
    prefs("h12");
    setFormatLocale("en-GB-u-nu-latn");
    assert.match(formatTime("2026-11-14T16:40:00Z"), /^0?4:40\s?pm$/i);
  });
});
