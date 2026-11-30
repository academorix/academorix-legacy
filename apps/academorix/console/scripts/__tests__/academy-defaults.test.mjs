#!/usr/bin/env node
/*
 * TASKLIST S.32 / S.33: one resolver for the academy's zone and currency, and the "academy"
 * time-zone preference following it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  configureFormats,
  formatTime,
  setAcademyZone,
} from "../../src/components/dashboard/datetime.ts";
import {
  academyDefaults,
  PLATFORM_DEFAULTS,
} from "../../src/functions/academy-defaults.function.ts";

const member = (academy, currencies = []) => ({ academy, payments: { currencies } });

test("the academy's own settings win", () => {
  assert.deepEqual(academyDefaults(member({ timezone: "Asia/Riyadh", currency: "SAR" }, ["AED"])), {
    timezone: "Asia/Riyadh",
    currency: "SAR",
  });
});

test("no academy currency: the first currency payments accepts", () => {
  assert.equal(
    academyDefaults(member({ timezone: null, currency: null }, ["BHD"])).currency,
    "BHD",
  );
});

test("before any Member Config: the launch region", () => {
  assert.deepEqual(academyDefaults(undefined), PLATFORM_DEFAULTS);
  assert.deepEqual(academyDefaults(member(null)), PLATFORM_DEFAULTS);
});

test('"academy" formats in the academy\'s zone once it is known', () => {
  configureFormats({ dateFormat: "locale", timeFormat: "h24", timezone: "academy" });
  const iso = "2026-10-12T09:00:00.000Z";
  setAcademyZone("Asia/Riyadh");
  assert.equal(formatTime(iso), "12:00");
  setAcademyZone("Asia/Bahrain");
  assert.equal(formatTime(iso), "12:00");
  setAcademyZone("Europe/London");
  assert.equal(formatTime(iso), "10:00");
  setAcademyZone(null);
});
