import assert from "node:assert/strict";
import { test } from "node:test";

import { hasOverride, publishNeedsConfirm, somethingShowing } from "../platform.function.ts";

test("'use default' is offered only for a flag with an override", () => {
  assert.equal(hasOverride({ override: null }), false);
  assert.equal(hasOverride({ override: undefined }), false);
  assert.equal(hasOverride(null), false);
  assert.equal(hasOverride({ override: false }), true);
  assert.equal(hasOverride({ override: 0 }), true);
  assert.equal(hasOverride({ override: "" }), true);
});

test("'remove banner' is offered only while something is showing", () => {
  assert.equal(somethingShowing({ state: "operational", message: null }), false);
  assert.equal(somethingShowing({ state: "operational", message: "  " }), false);
  assert.equal(somethingShowing({ state: "operational", message: "Release tonight" }), true);
  assert.equal(somethingShowing({ state: "maintenance", message: null }), true);
});

test("turning maintenance on asks first; a banner or a maintenance edit does not", () => {
  const off = { state: "operational" as const, message: null };
  const on = { state: "maintenance" as const, message: "Upgrading" };
  assert.equal(publishNeedsConfirm(off, on), true);
  assert.equal(publishNeedsConfirm(on, { ...on, message: "Back at 10:00" }), false);
  assert.equal(publishNeedsConfirm(off, { state: "operational", message: "Hi" }), false);
  assert.equal(publishNeedsConfirm(on, off), false);
});
