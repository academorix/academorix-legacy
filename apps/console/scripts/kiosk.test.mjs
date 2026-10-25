#!/usr/bin/env node
/* Spec 057 V.28: the check-in station's idle sign-out follows frontDesk.kiosk.autoSignOutMinutes. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { SETTINGS_FORM } from "../../../packages/academorix/api/src/generated/settings.ts";
import { kioskIdleMs } from "../src/lib/kiosk.ts";
import { settingsRouteOf } from "../src/components/dashboard/settings/framework/sales-sections.ts";

const meta = SETTINGS_FORM["frontDesk.kiosk.autoSignOutMinutes"];

test("the academy's minutes become the idle limit", () => {
  assert.equal(kioskIdleMs(5, meta), 5 * 60_000);
  assert.equal(kioskIdleMs(meta.max, meta), meta.max * 60_000);
});

test("a missing or out-of-bounds value falls back to the registry default", () => {
  assert.equal(meta.default, 15);
  for (const v of [undefined, null, 0, -3, 2.5, "10", meta.max + 1])
    assert.equal(kioskIdleMs(v, meta), 15 * 60_000, String(v));
});

test("the front-desk settings page has its own route", () => {
  assert.equal(settingsRouteOf("frontDesk"), "front-desk");
});
