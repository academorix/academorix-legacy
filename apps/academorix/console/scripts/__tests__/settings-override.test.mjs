#!/usr/bin/env node
/* Row 20.25: the Override switch on scoped settings. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { overrideMode } from "../../src/components/dashboard/settings/framework/override.ts";

const entry = (over = {}) => ({
  source: "tenant",
  overridden: false,
  locked: null,
  clamped: false,
  editable: true,
  ...over,
});
const plain = { sensitivity: "internal", customPage: null };

test("top scopes edit directly, no switch", () => {
  assert.equal(overrideMode(entry(), "tenant", plain), "none");
  assert.equal(overrideMode(entry(), "platform", plain), "none");
});

test("an inherited value at a lower scope is held behind Override", () => {
  assert.equal(overrideMode(entry(), "node", plain), "off");
  assert.equal(overrideMode(entry({ source: "default" }), "user", plain), "off");
});

test("a value stored here shows Override on", () => {
  assert.equal(overrideMode(entry({ source: "node", overridden: true }), "node", plain), "on");
});

test("locked, read-only, secret and custom-page settings get no switch", () => {
  assert.equal(
    overrideMode(entry({ locked: { scope: "tenant", ref: null } }), "node", plain),
    "none",
  );
  assert.equal(overrideMode(entry({ editable: false }), "node", plain), "none");
  assert.equal(overrideMode(entry(), "node", { sensitivity: "secret", customPage: null }), "none");
  assert.equal(
    overrideMode(entry(), "node", { sensitivity: "internal", customPage: "/x" }),
    "none",
  );
});
