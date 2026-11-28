import { describe, expect, it } from "vitest";

import { authAs, grant } from "../../lib/testing";
import { assertStaffWrite, assertVenueWrite } from "./authz";

/*
 * Workforce writes on the record's own node (ACA-2649, CTO 28 Nov): a branch manager on North
 * creates, assigns, cancels and decides only on North's venues, whatever
 * `workforce.rota.branchManagersSeeAll` says (it widens what they see, never what they change);
 * South's records are not found. An academy-wide grant reaches every venue.
 */

const TENANT = "ten_wf_node";
const ROOT = "acad";
const NORTH = "acad.north";
const SOUTH = "acad.south";
const as = (role: string, path: string) => ({
  ...authAs({ tenantID: TENANT, grants: [grant(role, path)], name: `A ${role}` }),
  tenantID: TENANT,
});
const venues = new Map([
  ["res_north", { scopePath: `${NORTH}.pitch1` }],
  ["res_south", { scopePath: `${SOUTH}.pitch1` }],
  ["res_root", { scopePath: "" }],
]);
const notFound = () => new Error("workforce_shift_not_found");

describe("assertVenueWrite", () => {
  const north = as("branch_manager", NORTH);

  it("a North manager writes on North's venue", () => {
    expect(() =>
      assertVenueWrite(north, "workforce.manage", venues, "res_north", notFound),
    ).not.toThrow();
  });

  it("a North manager acting on South's venue is not found", () => {
    expect(() =>
      assertVenueWrite(north, "workforce.manage", venues, "res_south", notFound),
    ).toThrow("workforce_shift_not_found");
  });

  it("a venue with no scope path is the academy root's: a branch grant is refused there", () => {
    expect(() => assertVenueWrite(north, "workforce.manage", venues, "res_root", notFound)).toThrow(
      "workforce_shift_not_found",
    );
    expect(() =>
      assertVenueWrite(as("owner", ROOT), "workforce.manage", venues, "res_root", notFound),
    ).not.toThrow();
  });

  it("an unknown venue is not found, and no venue is the academy root's", () => {
    expect(() =>
      assertVenueWrite(north, "workforce.manage", venues, "res_gone", notFound),
    ).toThrow();
    expect(() => assertVenueWrite(north, "workforce.manage", venues, null, notFound)).toThrow();
  });

  it("an academy-wide grant reaches every venue", () => {
    const owner = as("owner", ROOT);
    for (const id of ["res_north", "res_south", "res_root"])
      expect(() => assertVenueWrite(owner, "workforce.manage", venues, id, notFound)).not.toThrow();
  });

  it("taking a shift needs workforce.self on its venue: a North staff member can't take South's", () => {
    expect(() =>
      assertVenueWrite(north, "workforce.self", venues, "res_north", notFound),
    ).not.toThrow();
    expect(() =>
      assertVenueWrite(north, "workforce.self", venues, "res_south", notFound),
    ).toThrow();
  });
});

describe("assertStaffWrite", () => {
  it("an academy-wide manager decides anyone's leave (on the root, before any lookup)", async () => {
    await expect(
      assertStaffWrite(as("owner", ROOT), "workforce.manage", "usr_anyone", notFound),
    ).resolves.toBeUndefined();
  });

  it("a caller holding the key on no node is not found", async () => {
    await expect(
      assertStaffWrite(as("guardian", ROOT), "workforce.manage", "usr_anyone", notFound),
    ).rejects.toThrow("workforce_shift_not_found");
  });
});
