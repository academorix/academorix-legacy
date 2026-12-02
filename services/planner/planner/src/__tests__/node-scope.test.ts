import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../../../platform/service-kit/testing";
import { assertPlansOn } from "../modules/planner/functions/venue-link.function";

/*
 * A stored plan changes on its own node (ACA-2649, CTO 28 Nov): its venue's branch, or the
 * academy root for a plan of a new venue. A branch admin on North never archives a root plan (or
 * South's: that path reads the venue from scheduling); an owner does.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const as = (role: string, path: string) => ({
  ...authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` }),
  tenantID: TENANT,
});
const notFound = () => new Error("not found");

describe("assertPlansOn", () => {
  it("a plan of a new venue is the academy root's", async () => {
    await expect(assertPlansOn(as("owner", ROOT), null, notFound)).resolves.toBeUndefined();
    await expect(assertPlansOn(as("admin", NORTH), null, notFound)).rejects.toThrow("not found");
  });
});
