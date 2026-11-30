#!/usr/bin/env node
/* Backlog S6, S7, S8: Academorix Pay states, status tones and the true-message decisions. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  connectStateView,
  heroOf,
  HERO_VIEW,
  isBusinessVerified,
  isProviderUnavailable,
  needsBusinessCheck,
  onOffView,
  payoutView,
} from "../../src/components/dashboard/settings/pay-model.ts";

const s = (state, paused = false, due = 0) => ({
  state,
  paused,
  currentlyDue: Array.from({ length: due }),
});

describe("heroOf", () => {
  it("reads the four states", () => {
    assert.equal(heroOf(s("not_started")), "not_started");
    assert.equal(heroOf(s("active")), "live");
    assert.equal(heroOf(s("active", true, 2)), "needs_info");
    assert.equal(heroOf(s("onboarding", false, 3)), "needs_info");
    assert.equal(heroOf(s("onboarding")), "in_review");
    assert.equal(heroOf(s("restricted", true)), "in_review");
  });
});

describe("status views", () => {
  it("never leaves a not-started state grey", () => {
    assert.equal(HERO_VIEW.not_started.tone, "warning");
    assert.equal(connectStateView("not_started").tone, "warning");
    for (const h of Object.values(HERO_VIEW)) assert.notEqual(h.tone, "default");
  });
  it("marks a connected account as success and others as warning", () => {
    assert.deepEqual(connectStateView("active"), { tone: "success", icon: "check" });
    assert.equal(connectStateView("restricted").tone, "warning");
  });
  it("shows off as a warning with an icon", () => {
    assert.deepEqual(onOffView(true), { tone: "success", icon: "check" });
    assert.deepEqual(onOffView(false), { tone: "warning", icon: "alert" });
  });
  it("keeps a cancelled payout neutral, a failed one danger", () => {
    assert.equal(payoutView("canceled").tone, "default");
    assert.equal(payoutView("failed").tone, "danger");
    assert.equal(payoutView("in_transit").tone, "warning");
    assert.equal(payoutView("paid").tone, "success");
  });
});

describe("isProviderUnavailable", () => {
  it("is true for an unavailable answer the server gave", () => {
    assert.equal(
      isProviderUnavailable({ code: "unavailable", encoreCode: "unavailable", status: 503 }),
      true,
    );
    assert.equal(isProviderUnavailable({ code: "unavailable" }), true);
  });
  it("is false for no answer at all, a switched-off service and other codes", () => {
    assert.equal(
      isProviderUnavailable({ code: "unavailable", encoreCode: "network", status: 0 }),
      false,
    );
    assert.equal(isProviderUnavailable({ code: "unavailable", name: "NotAvailableError" }), false);
    assert.equal(isProviderUnavailable({ code: "failed_precondition" }), false);
    assert.equal(isProviderUnavailable(null), false);
    assert.equal(isProviderUnavailable(new Error("x")), false);
  });
});

describe("needsBusinessCheck", () => {
  it("needs a precondition refusal and a business known not to be verified", () => {
    assert.equal(needsBusinessCheck({ code: "failed_precondition" }, false), true);
    assert.equal(needsBusinessCheck({ code: "failed_precondition" }, true), false);
    assert.equal(needsBusinessCheck({ code: "failed_precondition" }, null), false);
    assert.equal(needsBusinessCheck({ code: "unavailable" }, false), false);
  });
  it("counts only a verified case as verified", () => {
    assert.equal(isBusinessVerified("verified"), true);
    assert.equal(isBusinessVerified("not_started"), false);
    assert.equal(isBusinessVerified(undefined), false);
  });
});
