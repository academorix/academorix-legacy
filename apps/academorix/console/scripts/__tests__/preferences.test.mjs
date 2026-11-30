#!/usr/bin/env node
/*
 * Spec 051 (design.md D4): the preference model and the formatters it drives.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  configureFormats,
  formatBps,
  formatDate,
  formatNumber,
  formatTime,
  setFormatLocale,
} from "../../src/components/dashboard/datetime.ts";
import {
  DEFAULT_PREFERENCES,
  LOCAL_PREFERENCES,
  PREFERENCE_KEYS,
  fromEntries,
  resolveSidebarOpen,
  sanitizePreferences,
} from "../../src/components/platform/preferences-model.ts";

test("sidebar mode: auto follows the width, the explicit modes do not", () => {
  assert.equal(resolveSidebarOpen("auto", true), true);
  assert.equal(resolveSidebarOpen("auto", false), false);
  assert.equal(resolveSidebarOpen("expanded", false), true);
  assert.equal(resolveSidebarOpen("collapsed", true), false);
});

test("unknown fields and values fall back to the defaults", () => {
  assert.deepEqual(sanitizePreferences(null), DEFAULT_PREFERENCES);
  assert.deepEqual(
    sanitizePreferences({ density: "huge", sidebar: "collapsed", evil: "x", timezone: "" }),
    { ...DEFAULT_PREFERENCES, sidebar: "collapsed" },
  );
});

test("server entries map onto preference fields", () => {
  const p = fromEntries([
    { key: PREFERENCE_KEYS.density, value: "dense" },
    { key: PREFERENCE_KEYS.timezone, value: "Asia/Dubai" },
    { key: "appearance.locale", value: "ar" },
  ]);
  assert.equal(p.density, "dense");
  assert.equal(p.timezone, "Asia/Dubai");
  assert.equal(p.sidebar, "auto");
});

test("auto-close is a server key: it follows the person and is read from entries", () => {
  assert.equal(PREFERENCE_KEYS.autoClose, "console.autoClose");
  assert.ok(!LOCAL_PREFERENCES.includes("autoClose"));
  assert.equal(fromEntries([{ key: "console.autoClose", value: "off" }]).autoClose, "off");
  assert.equal(fromEntries([{ key: "console.autoClose", value: "15" }]).autoClose, "10");
  assert.equal(fromEntries([{ key: "ui.autoClose", value: "off" }]).autoClose, "10");
});

test("single-key shortcuts default on, keep only on / off, and are a server key", () => {
  assert.equal(DEFAULT_PREFERENCES.singleKeyShortcuts, "on");
  assert.equal(sanitizePreferences({ singleKeyShortcuts: "off" }).singleKeyShortcuts, "off");
  assert.equal(sanitizePreferences({ singleKeyShortcuts: "no" }).singleKeyShortcuts, "on");
  assert.equal(PREFERENCE_KEYS.singleKeyShortcuts, "console.singleKeyShortcuts");
  assert.equal(
    fromEntries([{ key: "console.singleKeyShortcuts", value: "off" }]).singleKeyShortcuts,
    "off",
  );
});

test("every preference now has a server key: nothing is browser-only", () => {
  assert.deepEqual(LOCAL_PREFERENCES, []);
});

test("date format preference changes how calendar dates are written", () => {
  configureFormats({ dateFormat: "locale", timeFormat: "locale", timezone: "academy" });
  assert.equal(formatDate("2026-12-31"), "Dec 31, 2026");
  configureFormats({ dateFormat: "ymd", timeFormat: "locale", timezone: "academy" });
  assert.equal(formatDate("2026-12-31"), "2026-12-31");
  configureFormats({ dateFormat: "dmy", timeFormat: "locale", timezone: "academy" });
  assert.equal(formatDate("2026-01-05"), "05/01/2026");
  configureFormats({ dateFormat: "mdy", timeFormat: "locale", timezone: "academy" });
  assert.equal(formatDate("2026-01-05"), "01/05/2026");
});

test("time format and zone apply to timestamps", () => {
  configureFormats({ dateFormat: "locale", timeFormat: "h24", timezone: "Asia/Dubai" });
  assert.equal(formatTime("2026-10-08T10:30:00Z"), "14:30");
  configureFormats({ dateFormat: "locale", timeFormat: "h12", timezone: "Asia/Dubai" });
  assert.match(formatTime("2026-10-08T10:30:00Z"), /^0?2:30\s?PM$/);
  configureFormats({ dateFormat: "locale", timeFormat: "locale", timezone: "academy" });
});

test("numbers, percentages and dates follow the UI locale, not English", () => {
  try {
    setFormatLocale("en");
    assert.equal(formatNumber(1234.5), "1,234.5");
    assert.equal(formatBps(1250), "12.5%");
    configureFormats({ dateFormat: "locale", timeFormat: "locale", timezone: "academy" });
    assert.equal(formatDate("2026-12-31"), "Dec 31, 2026");
    setFormatLocale("de");
    assert.equal(formatNumber(1234.5), "1.234,5");
    assert.match(formatBps(1250), /^12,5\s%$/);
    assert.equal(formatDate("2026-12-31"), "31. Dez. 2026");
    // Arabic-Indic digits when the digits preference says so (the tag carries `-u-nu-arab`).
    setFormatLocale("ar-u-nu-arab");
    assert.equal(formatNumber(1234), "١٬٢٣٤");
  } finally {
    setFormatLocale("en");
  }
});
