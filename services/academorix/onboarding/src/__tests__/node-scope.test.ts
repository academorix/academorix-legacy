import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../platform/service-kit/testing";
import { assertMayStart } from "../modules/onboarding/services/journey-runs.service";

/*
 * The academy journey is the academy's (ACA-2649, CTO 28 Nov): starting or continuing it needs
 * `settings.tenant.edit` on the academy root, so an admin of one branch never sets the academy up.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) => ({
  ...authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` }),
  tenantID: TENANT,
});

describe("assertMayStart", () => {
  it("an admin on the root starts the academy journey; a branch admin is refused", () => {
    expect(() => assertMayStart(as("admin", ROOT), "academy")).not.toThrow();
    expect(() => assertMayStart(as("admin", NORTH), "academy")).toThrow();
  });
});
