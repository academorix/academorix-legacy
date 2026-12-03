import assert from "node:assert/strict";
import { test } from "node:test";

import { REVEAL_REASON_MIN, revealReasonMissing } from "../reveal-model";

// ACA-3192: the reveal dialog asks the same minimum the server's revealAuditEvent applies.
test("a reason under 3 characters after trimming is missing", () => {
  assert.equal(REVEAL_REASON_MIN, 3);
  for (const r of ["", " ", "ab", "  ab  ", "\n\t"]) assert.equal(revealReasonMissing(r), true, r);
});

test("3 or more characters is a reason", () => {
  for (const r of ["abc", "  Guardian asked  ", "طلب"])
    assert.equal(revealReasonMissing(r), false, r);
});
