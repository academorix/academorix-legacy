import { resolvePermissions, type AcademorixGrant } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import { computeVenueReach, inReach, type ReachVenue } from "../functions/rules-reach.function";

/*
 * The pure part of the venue reach (`workforce.rota.branchManagersSeeAll`): which venue ids a
 * manager or viewer reaches, from fake grants. No I/O, no Encore.
 */

const ROOT = "elite";
const VENUES: ReachVenue[] = [
  { id: "res_jbr", scopePath: "elite.fc.jbr" },
  { id: "res_jbr_pitch", scopePath: "elite.fc.jbr.pitch1" },
  { id: "res_marina", scopePath: "elite.fc.marina" },
  { id: "res_no_path", scopePath: "" },
];

const grant = (role: string, scopePath: string) =>
  ({ id: `g_${scopePath}`, subjectId: "usr_x", role, scopePath }) as unknown as AcademorixGrant;

/** `canAt` for a caller holding any of `keys` through `grants`. */
const canAt =
  (grants: AcademorixGrant[], keys: string[] = ["workforce.manage"]) =>
  (path: string) => {
    const held = resolvePermissions(grants, path);
    return keys.some((k) => held.has(k as never));
  };

const reach = (grants: AcademorixGrant[], seeAll: boolean, keys?: string[]) =>
  computeVenueReach({
    branchManagersSeeAll: seeAll,
    rootPath: ROOT,
    venues: VENUES,
    canAt: canAt(grants, keys),
  });

describe("computeVenueReach", () => {
  const branchManager = [grant("branch_manager", "elite.fc.jbr")];

  it("with the setting on (the default) every caller reaches every venue", () => {
    expect(reach(branchManager, true)).toBeNull();
  });

  it("with it off, a branch manager reaches the venues inside their branch only", () => {
    const r = reach(branchManager, false);
    expect(r).not.toBeNull();
    expect([...r!].sort()).toEqual(["res_jbr", "res_jbr_pitch"]);
  });

  it("with it off, an academy-wide grant still reaches everything (null)", () => {
    expect(reach([grant("owner", ROOT)], false)).toBeNull();
    expect(reach([grant("admin", ROOT)], false)).toBeNull();
  });

  it("with it off, a grant at a deeper node reaches only what is inside it", () => {
    const r = reach([grant("branch_manager", "elite.fc.jbr.pitch1")], false);
    expect([...r!]).toEqual(["res_jbr_pitch"]);
  });

  it("with it off, two branches add up", () => {
    const r = reach(
      [grant("branch_manager", "elite.fc.jbr"), grant("branch_manager", "elite.fc.marina")],
      false,
    );
    expect([...r!].sort()).toEqual(["res_jbr", "res_jbr_pitch", "res_marina"]);
  });

  it("with it off, a role without the permission reaches nothing (an empty set, not null)", () => {
    const r = reach([grant("coach", "elite.fc.jbr")], false);
    expect(r).not.toBeNull();
    expect(r!.size).toBe(0);
  });

  it("a venue with no scope path counts as the academy root: a branch grant doesn't reach it", () => {
    expect(reach(branchManager, false)!.has("res_no_path")).toBe(false);
  });

  it("with no academy root among the granted paths, a venue with no scope path is never reached", () => {
    const r = computeVenueReach({
      branchManagersSeeAll: false,
      rootPath: "",
      venues: VENUES,
      canAt: () => true,
    });
    expect([...r!]).toEqual(["res_jbr", "res_jbr_pitch", "res_marina"]);
  });

  it("any of several keys counts (view or manage)", () => {
    const r = reach([grant("branch_manager", "elite.fc.marina")], false, [
      "workforce.view",
      "workforce.manage",
    ]);
    expect([...r!]).toEqual(["res_marina"]);
  });
});

describe("inReach", () => {
  it("a null reach reaches every venue and an event with no venue", () => {
    expect(inReach(null, "res_jbr")).toBe(true);
    expect(inReach(null, null)).toBe(true);
  });

  it("a set reaches its venues only, and never 'no venue'", () => {
    const set = new Set(["res_jbr"]);
    expect(inReach(set, "res_jbr")).toBe(true);
    expect(inReach(set, "res_marina")).toBe(false);
    expect(inReach(set, null)).toBe(false);
    expect(inReach(new Set(), "res_jbr")).toBe(false);
  });
});
