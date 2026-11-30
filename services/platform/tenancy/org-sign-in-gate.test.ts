/**
 * @file org-sign-in-gate.test.ts
 * @description An organization's endpoints refuse a session its single sign-on rule refuses
 * (ACA-2778), and only that organization's.
 */
import { describe, expect, it } from "vitest";

import { authAs } from "../../lib/testing";
import { refuseUntilOrgSignIn } from "./org-sign-in-gate";

describe("the organization sign-in gate", () => {
  it("refuses only the organizations the session's rule refuses", () => {
    const refused = { ...authAs({ tenantID: null }), orgSignInRequired: ["acc_a"] };
    expect(() => refuseUntilOrgSignIn(refused, "acc_a")).toThrow(/single sign-on/);
    expect(() => refuseUntilOrgSignIn(refused, "acc_b")).not.toThrow();
    expect(() => refuseUntilOrgSignIn(authAs({ tenantID: null }), "acc_a")).not.toThrow();
  });
});
