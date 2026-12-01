import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { handoffTarget, readHandoff } from "../console-handoff.function";

describe("console handoff", () => {
  it("reads the token and the record path from the fragment", () => {
    assert.deepEqual(readHandoff("#token=abc&to=%2Ffinance%2Finvoices%3Finvoice%3Dinv_9"), {
      token: "abc",
      to: "/finance/invoices?invoice=inv_9",
    });
  });

  it("never redirects off the console", () => {
    for (const bad of ["//evil.test", "https://evil.test", "/a/../b\\c", "javascript:x", "", null])
      assert.equal(handoffTarget(bad), "/");
    assert.equal(handoffTarget("/people/athletes/ath_01"), "/people/athletes/ath_01");
  });

  it("has no token without one", () => {
    assert.equal(readHandoff("").token, null);
  });
});
