#!/usr/bin/env node
/* M13: when the logo handover plays — once per academy per device, never on the baseline. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  handoverKey,
  handoverSeen,
  markHandoverSeen,
  resetHandoverMemory,
  shouldPlayHandover,
} from "../../src/functions/logo-handover.function.ts";

const fake = () => {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
};
const broken = {
  getItem() {
    throw new Error("denied");
  },
  setItem() {
    throw new Error("denied");
  },
};
const base = { tenantId: "ten_1", themeLoaded: true, branded: true };

beforeEach(() => resetHandoverMemory());

test("the key includes the tenant id", () => {
  assert.match(handoverKey("ten_1"), /ten_1$/);
  assert.notEqual(handoverKey("ten_1"), handoverKey("ten_2"));
});

test("a branded academy plays once, then never again on this device", () => {
  const storage = fake();
  assert.equal(shouldPlayHandover({ ...base, storage }), true);
  markHandoverSeen("ten_1", storage);
  assert.equal(storage.map.get(handoverKey("ten_1")), "1");
  assert.equal(shouldPlayHandover({ ...base, storage }), false);
  // A fresh page load on the same device reads the stored flag.
  resetHandoverMemory();
  assert.equal(shouldPlayHandover({ ...base, storage }), false);
  // Another academy still plays.
  assert.equal(shouldPlayHandover({ ...base, tenantId: "ten_2", storage }), true);
});

test("nothing to hand over to: baseline theme, no tenant, theme not loaded", () => {
  const storage = fake();
  assert.equal(shouldPlayHandover({ ...base, branded: false, storage }), false);
  assert.equal(shouldPlayHandover({ ...base, tenantId: null, storage }), false);
  assert.equal(shouldPlayHandover({ ...base, themeLoaded: false, storage }), false);
});

test("unavailable storage: at most once per page load", () => {
  assert.equal(shouldPlayHandover({ ...base, storage: broken }), true);
  markHandoverSeen("ten_1", broken);
  assert.equal(handoverSeen("ten_1", broken), true);
  assert.equal(shouldPlayHandover({ ...base, storage: broken }), false);
  assert.equal(shouldPlayHandover({ ...base, storage: null }), false);
});
