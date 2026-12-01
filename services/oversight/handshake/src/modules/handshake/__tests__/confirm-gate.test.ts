import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { mayConfirmVisit } from "../actions/api";

/*
 * Confirming an inspector in the academy's app (ACA-859) asks `inspections.confirm` on the caller's
 * own node (ACA-2649, train 22d), never "held anywhere": the front desk and managers confirm at
 * their own grant, and a member who does not hold the key (a guardian, a coach) is refused.
 */

const TENANT = "ten_hs_confirm";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("mayConfirmVisit", () => {
  it("the front desk of a branch confirms at their own grant", () => {
    expect(mayConfirmVisit(as("front_desk", "acad.north"))).toBe(true);
  });

  it("an owner on the academy root confirms", () => {
    expect(mayConfirmVisit(as("owner", "acad"))).toBe(true);
  });

  it("a member without inspections.confirm is refused", () => {
    expect(mayConfirmVisit(as("guardian", "acad"))).toBe(false);
    expect(mayConfirmVisit(authAs({ tenantID: TENANT, grants: [], name: "Nobody" }))).toBe(false);
  });
});
