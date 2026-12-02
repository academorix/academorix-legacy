import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { feedState, recipientSummary, templateAudience, weeklyDigests } from "../r183-model";

describe("R1-83 model", () => {
  it("names who a category reaches", () => {
    assert.equal(templateAudience("payments"), "families");
    assert.equal(templateAudience("safeguarding"), "staff");
    assert.equal(templateAudience("account"), "everyone");
  });

  it("keeps weekly digests, active first, by day and hour", () => {
    const rows = [
      { id: "a", cadence: "monthly", active: true, weekday: 0, hour: 7 },
      { id: "b", cadence: "weekly", active: false, weekday: 1, hour: 7 },
      { id: "c", cadence: "weekly", active: true, weekday: 5, hour: 9 },
      { id: "d", cadence: "weekly", active: true, weekday: 1, hour: 8 },
    ];
    assert.deepEqual(
      weeklyDigests(rows).map((r) => r.id),
      ["d", "c", "b"],
    );
  });

  it("summarises recipients", () => {
    const r = [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }];
    assert.equal(recipientSummary(r).more, 1);
    assert.equal(recipientSummary(r, 9).more, 0);
  });

  it("tells a link's state", () => {
    assert.equal(feedState({ revokedAt: "x", lastFetchedAt: "y" }), "revoked");
    assert.equal(feedState({ revokedAt: null, lastFetchedAt: "y" }), "in_use");
    assert.equal(feedState({ revokedAt: null, lastFetchedAt: null }), "not_opened");
  });
});
