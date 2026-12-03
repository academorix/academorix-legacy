/**
 * @file sso-privileged-mapping.test.ts
 * @description Unit tests for `ssoPrivilegedMappingChanges` (CTO ruling 3 Dec, ACA-3565): setting
 * or changing a directory-group mapping that gives organization admin is always asked; keeping,
 * removing or narrowing one is not. Pure: runs without Encore.
 */
import { describe, expect, it } from "vitest";

import {
  SSO_PRIVILEGED_ORG_ROLES,
  ssoPrivilegedMappingChanges,
} from "../functions/sso-privileged-mapping.function";

const all = { academyIds: null };
const some = (...ids: string[]) => ({ academyIds: ids });

describe("ssoPrivilegedMappingChanges", () => {
  it("only admin is privileged among the roles a group may give", () => {
    expect(SSO_PRIVILEGED_ORG_ROLES).toEqual(["admin"]);
  });

  it("a new admin mapping is a change; a new viewer mapping is not", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [],
        [
          { group: "Heads", role: "admin", reach: all },
          { group: "Staff", role: "viewer", reach: all },
        ],
      ),
    ).toEqual(["Heads"]);
  });

  it("a group raised from viewer to admin is a change", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Staff", role: "viewer", reach: all }],
        [{ group: "Staff", role: "admin", reach: all }],
      ),
    ).toEqual(["Staff"]);
  });

  it("an admin group's reach changed (wider or narrower) is a change", () => {
    const saved = [{ group: "Heads", role: "admin", reach: some("ten_a") }];
    expect(
      ssoPrivilegedMappingChanges(saved, [{ group: "Heads", role: "admin", reach: all }]),
    ).toEqual(["Heads"]);
    expect(
      ssoPrivilegedMappingChanges(saved, [
        { group: "Heads", role: "admin", reach: some("ten_a", "ten_b") },
      ]),
    ).toEqual(["Heads"]);
  });

  it("the same admin mapping saved again asks nothing, the academies in any order", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Heads", role: "admin", reach: some("ten_a", "ten_b") }],
        [{ group: "Heads", role: "admin", reach: some("ten_b", "ten_a") }],
      ),
    ).toEqual([]);
    // A reach stored as JSON text (rows written before ACA-2640) reads the same.
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Heads", role: "admin", reach: JSON.stringify(all) }],
        [{ group: "Heads", role: "admin", reach: all }],
      ),
    ).toEqual([]);
  });

  it("removing an admin mapping or narrowing it to viewer asks nothing", () => {
    const saved = [{ group: "Heads", role: "admin", reach: all }];
    expect(ssoPrivilegedMappingChanges(saved, [])).toEqual([]);
    expect(
      ssoPrivilegedMappingChanges(saved, [{ group: "Heads", role: "viewer", reach: all }]),
    ).toEqual([]);
  });

  it("a renamed admin group is a new mapping", () => {
    expect(
      ssoPrivilegedMappingChanges(
        [{ group: "Heads", role: "admin", reach: all }],
        [{ group: "Leads", role: "admin", reach: all }],
      ),
    ).toEqual(["Leads"]);
  });
});
