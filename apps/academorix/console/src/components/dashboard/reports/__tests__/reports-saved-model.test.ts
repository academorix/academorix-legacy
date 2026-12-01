import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { removalBody, savedDay, savedHref } from "../reports-saved-model";

describe("savedHref", () => {
  it("opens a report with its saved filters", () => {
    assert.equal(savedHref({ id: "srp_1", key: "revenue" }), "/reports/revenue?saved=srp_1");
  });
  it("opens attendance in its own analytics page", () => {
    assert.equal(savedHref({ id: "srp_2", key: "attendance" }), "/attendance/analytics");
  });
});

describe("savedDay", () => {
  it("is the day of the timestamp", () => {
    assert.equal(savedDay({ createdAt: "2026-11-02T08:30:00.000Z" }), "2026-11-02");
  });
});

describe("removalBody", () => {
  it("names what goes with the saved report", () => {
    assert.equal(removalBody({ shared: false, schedules: 0 }), "plain");
    assert.equal(removalBody({ shared: true, schedules: 0 }), "shared");
    assert.equal(removalBody({ shared: false, schedules: 2 }), "schedules");
    assert.equal(removalBody({ shared: true, schedules: 1 }), "both");
  });
});
