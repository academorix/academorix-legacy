import assert from "node:assert/strict";
import { test } from "node:test";

import { formatAuditMoney } from "../audit-money";

test("formats integer minor units with the currency's own digits", () => {
  assert.match(formatAuditMoney(1250, "AED"), /12\.50/);
  // A three-digit currency: 1250 fils is 1.250 BHD, never 12.50 (the old "/ 100" fault).
  assert.match(formatAuditMoney(1250, "BHD"), /1\.250/);
  assert.doesNotMatch(formatAuditMoney(1250, "BHD"), /12\.50/);
});

test("an unknown currency code shows the minor units, never a guessed decimal", () => {
  assert.equal(formatAuditMoney(1250, "not-a-code"), "1250 not-a-code (minor units)");
});
