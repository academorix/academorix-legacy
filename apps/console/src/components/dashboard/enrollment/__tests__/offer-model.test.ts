import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { daysUntil, deadlinePhase, deadlineWords } from "../offer-model";

const now = new Date(2026, 10, 17, 9, 0, 0);

describe("deadlinePhase", () => {
  it("an open offer is open, then its last day, then expired", () => {
    assert.equal(deadlinePhase("sent", new Date(2026, 10, 20, 12).toISOString(), now), "open");
    assert.equal(deadlinePhase("sent", new Date(2026, 10, 17, 18).toISOString(), now), "today");
    assert.equal(deadlinePhase("sent", new Date(2026, 10, 15, 12).toISOString(), now), "expired");
  });
  it("an answered or withdrawn offer is closed; an expired one stays expired", () => {
    assert.equal(deadlinePhase("accepted", "2026-12-01T00:00:00Z", now), "closed");
    assert.equal(deadlinePhase("withdrawn", "2026-12-01T00:00:00Z", now), "closed");
    assert.equal(deadlinePhase("expired", "2026-12-01T00:00:00Z", now), "expired");
  });
});

describe("deadlineWords", () => {
  it("counts calendar days", () => {
    assert.equal(daysUntil(new Date(2026, 10, 19, 1).toISOString(), now), 2);
    assert.equal(deadlineWords(new Date(2026, 10, 18, 12).toISOString(), now, "en"), "tomorrow");
    assert.equal(deadlineWords(new Date(2026, 10, 14, 12).toISOString(), now, "en"), "3 days ago");
  });
});
