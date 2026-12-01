import { describe, expect, it } from "vitest";

import { can } from "../../../../platform/service-kit/authz";
import { authAs, grant } from "../../../../platform/service-kit/testing";

/*
 * Signature requests on the athlete's own node (ACA-2649, CTO 28 Nov): staff reach a request
 * (`requestOr404`: decline, cancel, sign as staff) through `documents.signatures.send` on the
 * athlete's scope path, never held anywhere; another branch's request is not found. Named
 * signers keep theirs.
 */

const TENANT = "ten_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) =>
  authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` });

describe("the athlete's node", () => {
  it("a North branch manager reaches North's requests, not South's", () => {
    const north = as("branch_manager", NORTH);
    expect(can(north, "documents.signatures.send", `${NORTH}.u10`)).toBe(true);
    expect(can(north, "documents.signatures.send", `${SOUTH}.u10`)).toBe(false);
    expect(can(as("owner", ROOT), "documents.signatures.send", SOUTH)).toBe(true);
  });
});
