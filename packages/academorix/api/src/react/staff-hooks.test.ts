import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { staffKeys, staffPhotoKeys } from "./staff";

/*
 * F15 (C7): the invite list and six staff writes come from the generator. This pins what the screens and the
 * official staff photo review flow rely on: the roots each write refreshes (the same ones the hand-written
 * hooks refreshed), the invite list key under "admin", and the photo reads that stay hand-written.
 */

const S = endpointSpecs.staff;
const roots = (spec: Parameters<typeof invalidationKeys>[0]) =>
  invalidationKeys(spec).map((k) => k[0]);

describe("staff", () => {
  it("the invite list keeps its place under the admin root", () => {
    expect(endpointKey(S.staffInvites)[0]).toBe("admin");
    expect(endpointKey(S.staffInvites).slice(0, 2)).toEqual([...staffKeys.invites]);
  });

  it("the official photo writes refresh the admin reads and every staff photo link", () => {
    for (const w of [S.setStaffPhoto, S.submitMyStaffPhoto, S.reviewStaffPhoto]) {
      expect(roots(w)).toEqual(expect.arrayContaining(["admin", ...staffPhotoKeys.all]));
      expect(w.idempotent).toBe(true);
    }
  });

  it("the other staff writes refresh what they refreshed before", () => {
    expect(roots(S.updateStaff)).toEqual(expect.arrayContaining(["admin", "team"]));
    expect(roots(S.revokeStaffInvite)).toContain("admin");
    expect(roots(S.importStaffInvites)).toEqual(
      expect.arrayContaining(["admin", "notifications", "audit"]),
    );
  });

  it("the photo reads stay hand-written: they key by academy and never sit under the generated specs", () => {
    expect(S).not.toHaveProperty("myStaffPhoto");
    expect(S).not.toHaveProperty("staffPhotoQueue");
    expect(S).not.toHaveProperty("staffPhotoLinks");
    expect(staffPhotoKeys.mine("t1")).toEqual(["staffPhoto", "t1", "mine"]);
    expect(staffPhotoKeys.queue("t1", "needed")[0]).toBe("admin");
  });
});
