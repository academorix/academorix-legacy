#!/usr/bin/env node
/*
 * Spec 051 (design.md D4): the preference model and the formatters it drives.
 *   node --test scripts/*.test.mjs    (= `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { configureFormats, formatDate, formatTime } from "../src/components/dashboard/datetime.ts";
import {
  DEFAULT_PREFERENCES,
  PREFERENCE_KEYS,
  fromEntries,
  resolveSidebarOpen,
  sanitizePreferences,
} from "../src/components/platform/preferences-model.ts";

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
