import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pickTab, tabAddress, tabsFor } from "../reports-home-model";

describe("tabsFor", () => {
  it("keeps the address ids in their order", () => {
    assert.deepEqual(tabsFor({ history: true }), [
      "overview",
      "reports",
      "saved",
      "schedules",
      "exports",
    ]);
  });
  it("hides Exports without audit access", () => {
    assert.deepEqual(tabsFor({ history: false }), ["overview", "reports", "saved", "schedules"]);
  });
});

describe("pickTab", () => {
  it("opens the tab the address names", () => {
    assert.equal(pickTab("saved", { history: false }), "saved");
    assert.equal(pickTab("exports", { history: true }), "exports");
  });
  it("falls back to Overview for nothing, an unknown word or a hidden tab", () => {
    assert.equal(pickTab(null, { history: true }), "overview");
    assert.equal(pickTab("nope", { history: true }), "overview");
    assert.equal(pickTab("exports", { history: false }), "overview");
  });
});

describe("tabAddress", () => {
  it("carries only the tab", () => {
    assert.deepEqual(tabAddress("schedules"), { tab: "schedules" });
  });
});
