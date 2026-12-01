import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { staffKeys } from "../staff";

/*
 * ACA-183: the staff invite reads and the team, staff and photo writes are generated. The reads
 * keep the "admin" and "invite" key roots; a write refreshes "staffAdmin" and the roots it refreshed
 * before; accepting an invite refreshes every read.
 */

const E = endpointSpecs.staffAdmin;
const src = readFileSync(new URL("../staff.tsx", import.meta.url), "utf8");

describe("generated staff hooks", () => {
  it("the reads keep their key roots, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(3);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(endpointKey(E.staffInvites, {})[0]).toBe("admin");
    expect(endpointKey(E.pendingStaffInvite, {}).slice(0, 2)).toEqual(["invite", "pending"]);
  });

  it("staffKeys are the generated keys", () => {
    expect(staffKeys.invites).toEqual(endpointKey(E.staffInvites, {}));
    expect(staffKeys.pendingInvite).toEqual(endpointKey(E.pendingStaffInvite, {}));
  });

  it("a write refreshes the staff roots, a photo write the photo links, an import the inbox", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(9);
    for (const w of writes.filter((x) => x !== E.acceptStaffInvite))
      expect(invalidationKeys(w)[0]).toEqual(["staffAdmin"]);
    expect(invalidationKeys(E.submitMyStaffPhoto)).toContainEqual(["staffPhoto"]);
    expect(invalidationKeys(E.reviewStaffPhoto)).toContainEqual(["staffPhoto"]);
    expect(invalidationKeys(E.saveTeam)).toEqual(
      expect.arrayContaining([["admin"], ["myTeams"], ["team"]]),
    );
    expect(invalidationKeys(E.importStaffInvites)).toContainEqual(["notifications"]);
  });

  it("accepting an invite refreshes every read, as before", () => {
    expect(invalidationKeys(E.acceptStaffInvite)).toEqual([[]]);
  });

  it("the hand file keeps the scoped invite, the single-use exchange and the photo reads", () => {
    expect(src).toContain("Stays here, with its reason");
    for (const name of ["useCreateStaffInvite", "useExchangeStaffInvite", "useImportTeams"])
      expect(src).toContain(`export const ${name}`);
  });
});
