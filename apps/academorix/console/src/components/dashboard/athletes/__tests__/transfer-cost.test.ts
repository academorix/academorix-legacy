import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { countByState, linkStateWords } from "#components/dashboard/facilities/global-id-links-model";
import { transferAudience, transferCost } from "../transfer-cost";

describe("transferCost", () => {
  it("a plain request can be cancelled, so it costs nothing", () => {
    assert.equal(transferCost("request"), "reversible");
  });
  it("approving, completing and approving at once reach the family", () => {
    for (const m of ["approve", "complete", "request-approve"] as const)
      assert.equal(transferCost(m), "people");
  });
  it("rejecting reaches people only once approved", () => {
    assert.equal(transferCost("reject", "requested"), "reversible");
    assert.equal(transferCost("reject", "approved"), "people");
    assert.equal(transferCost("cancel", "approved"), "people");
  });
  it("always reaches at least one person", () => {
    assert.equal(transferAudience(0), 1);
    assert.equal(transferAudience(3), 3);
  });
});

describe("global id link states", () => {
  it("has a sentence for every state in both directions", () => {
    assert.match(linkStateWords("received", "pending"), /received\.pending$/);
    assert.match(linkStateWords("sent", "revoked"), /sent\.revoked$/);
  });
  it("counts by state", () => {
    const c = countByState([{ status: "pending" }, { status: "pending" }, { status: "expired" }]);
    assert.equal(c.pending, 2);
    assert.equal(c.expired, 1);
    assert.equal(c.approved, 0);
  });
});
