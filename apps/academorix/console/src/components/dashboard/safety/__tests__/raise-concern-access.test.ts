import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { TenancyModel } from "@academorix/tenancy";

import { consoleCan } from "../../../../functions/console-can.function";
import { showRaiseConcern } from "../raise-concern-access";

/*
 * ACA-2205: "Raise a concern" follows the server's answer. The rule the console asks (`useCan` through `consoleCan`, the
 * same call `useShowRaiseConcern` makes) is run here on a stub tenancy model for each console role, so a change that puts
 * a role-name check back at either call site (the dashboards' button, the no-access page) changes what this asserts.
 */
const PERMISSION = "safeguarding.concern.raise";

function modelFor(consoleRole: string | null, grantedPaths: string[] = ["/acd_1"]): TenancyModel {
  return { consoleRole, grantedPaths, selectable: [] } as unknown as TenancyModel;
}

const asked = (role: string | null, paths?: string[]) =>
  consoleCan(PERMISSION, null, modelFor(role, paths));

describe("the console's answer to safeguarding.concern.raise (useCan, scope null)", () => {
  it("owner, admin and branch manager get it (they were left out of the console)", () => {
    for (const role of ["owner", "admin", "branch_manager"]) assert.equal(asked(role), true, role);
  });

  it("front desk, finance, head coach and coach keep it", () => {
    for (const role of ["front_desk", "finance", "head_coach", "coach"])
      assert.equal(asked(role), true, role);
  });

  it("a viewer, a caller with no role and a caller with no grants do not", () => {
    assert.equal(asked("viewer"), false);
    assert.equal(asked(null), false);
    assert.equal(asked("owner", []), false);
  });
});

describe("showRaiseConcern", () => {
  it("needs both the module switch and the answer", () => {
    assert.equal(showRaiseConcern({ moduleOn: true, mayRaise: true }), true);
    assert.equal(showRaiseConcern({ moduleOn: false, mayRaise: true }), false);
    assert.equal(showRaiseConcern({ moduleOn: true, mayRaise: false }), false);
    assert.equal(showRaiseConcern({ moduleOn: false, mayRaise: false }), false);
  });
});
