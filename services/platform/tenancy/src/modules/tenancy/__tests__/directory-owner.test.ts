import { describe, expect, it } from "vitest";

import { ownerByAccount, type OwnerCandidate } from "../actions/directory-owner";

const row = (o: Partial<OwnerCandidate> & { userId: string }): OwnerCandidate => ({
  accountId: "acc_1",
  role: "owner",
  addedBy: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  ...o,
});

describe("ownerByAccount (ACA-2633 Owner column)", () => {
  it("names the founding owner before an owner someone added, even an earlier one", () => {
    const m = ownerByAccount([
      row({ userId: "usr_added", addedBy: "usr_x", createdAt: new Date("2025-01-01T00:00:00Z") }),
      row({ userId: "usr_founder" }),
    ]);
    expect(m.get("acc_1")).toBe("usr_founder");
  });

  it("takes the earliest owner when none is a founding row, and ignores admins and viewers", () => {
    const m = ownerByAccount([
      row({ userId: "usr_admin", role: "admin", createdAt: new Date("2024-01-01T00:00:00Z") }),
      row({ userId: "usr_late", addedBy: "usr_a", createdAt: new Date("2026-03-01T00:00:00Z") }),
      row({ userId: "usr_early", addedBy: "usr_a", createdAt: new Date("2026-02-01T00:00:00Z") }),
    ]);
    expect(m.get("acc_1")).toBe("usr_early");
  });

  it("answers per organization and leaves one without an owner out", () => {
    const m = ownerByAccount([
      row({ userId: "usr_b", accountId: "acc_2" }),
      row({ userId: "usr_v", accountId: "acc_3", role: "viewer" }),
      row({ userId: "usr_a" }),
    ]);
    expect([...m]).toEqual([
      ["acc_2", "usr_b"],
      ["acc_1", "usr_a"],
    ]);
  });

  it("breaks a tie by user id so the answer never flips", () => {
    const a = ownerByAccount([row({ userId: "usr_z" }), row({ userId: "usr_m" })]);
    const b = ownerByAccount([row({ userId: "usr_m" }), row({ userId: "usr_z" })]);
    expect(a.get("acc_1")).toBe("usr_m");
    expect(b.get("acc_1")).toBe("usr_m");
  });
});
