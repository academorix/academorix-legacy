import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { WALLET_RULES, walletRuleKeys } from "../wallets-model.ts";

describe("wallet credit rules", () => {
  it("reads the credits group of the payments page at the academy", () => {
    assert.deepEqual(WALLET_RULES.groups, ["credits"]);
    const keys = walletRuleKeys();
    for (const k of ["credits.lowBalanceAt", "credits.expiryDays", "credits.excusedMakeUp"])
      assert.ok(keys.includes(k), k);
  });
});
