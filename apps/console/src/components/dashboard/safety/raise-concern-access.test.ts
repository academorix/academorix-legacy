import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { roleMayHave } from "@academorix/iam";

import { showRaiseConcern } from "./raise-concern-access";

/*
 * ACA-2205: "Raise a concern" follows the server's answer. The server's own role table (iam) is the oracle here:
 * every console role that holds `safeguarding.concern.raise` there is shown the button by the console's rule, and one
 * that does not is not. The console keeps no role list of its own.
 */
describe("showRaiseConcern", () => {
  it("is shown when the module is on and the grants carry the permission", () => {
    assert.equal(showRaiseConcern({ moduleOn: true, mayRaise: true }), true);
  });

  it("is hidden when the module is off, or the server would refuse the caller", () => {
    assert.equal(showRaiseConcern({ moduleOn: false, mayRaise: true }), false);
    assert.equal(showRaiseConcern({ moduleOn: true, mayRaise: false }), false);
    assert.equal(showRaiseConcern({ moduleOn: false, mayRaise: false }), false);
  });

  it("owner, admin and branch manager hold the permission on the server (they were left out of the console)", () => {
    for (const role of ["owner", "admin", "branch_manager"])
      assert.equal(roleMayHave(role, "safeguarding.concern.raise"), true, role);
  });

  it("the server's matrix: front desk, finance, head coach and coach hold it, a viewer does not", () => {
    for (const role of ["front_desk", "finance", "head_coach", "coach"])
      assert.equal(roleMayHave(role, "safeguarding.concern.raise"), true, role);
    assert.equal(roleMayHave("viewer", "safeguarding.concern.raise"), false);
  });
});
