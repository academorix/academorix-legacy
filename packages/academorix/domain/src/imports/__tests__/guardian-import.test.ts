import { describe, expect, it } from "vitest";

import {
  guardianImportDisplayIds,
  validateGuardianImport,
  type GuardianImportContext,
} from "../guardian-import";

const ctx: GuardianImportContext = {
  athletes: [
    { id: "ath_1", name: "Lina Haddad" },
    { id: "ath_2", name: "Adam Nour" },
    { id: "ath_3", name: "Adam Nour" },
  ],
  displayIds: new Map([["ATH-000001", "ath_1"]]),
  linked: [{ athleteId: "ath_1", email: "taken@example.com" }],
};
const HEAD = "athlete,first_name,last_name,email,phone,relationship,primary,can_pick_up";

describe("validateGuardianImport", () => {
  it("finds the athlete by display id, public id or unique name; defaults the flags", () => {
    const r = validateGuardianImport(
      `${HEAD}\nATH-1,Sara,Haddad,Sara@Example.com,,Mother,yes,\nath_1,Omar,Haddad,o@example.com,,,,no\nlina haddad,Rana,Haddad,r@example.com,,legal guardian,,`,
      ctx,
    );
    expect(r.valid).toBe(3);
    expect(r.rows[0]!.row).toEqual({
      athleteId: "ath_1",
      firstName: "Sara",
      lastName: "Haddad",
      email: "sara@example.com",
      phone: null,
      relationship: "mother",
      isPrimary: true,
      canPickUp: true,
    });
    expect(r.rows[1]!.row).toMatchObject({ relationship: "other", canPickUp: false });
    expect(r.rows[2]!.row).toMatchObject({ athleteId: "ath_1", relationship: "guardian" });
  });

  it("refuses an ambiguous name, an unknown athlete and an unknown display id", () => {
    const r = validateGuardianImport(
      `${HEAD}\nAdam Nour,A,B,a@example.com\nNobody,A,B,b@example.com\nATH-000777,A,B,c@example.com`,
      ctx,
    );
    expect(r.valid).toBe(0);
    expect(r.rows[0]!.errors[0]!.message).toMatch(/2 athletes/);
    expect(r.rows.every((x) => x.errors[0]!.field === "athlete")).toBe(true);
  });

  it("rejects an existing link, a duplicate in the file, two primaries and bad cells", () => {
    const r = validateGuardianImport(
      `${HEAD}\nath_1,A,B,taken@example.com\nath_1,A,B,n@example.com,,,yes\nath_1,A,B,n@example.com,,,no\nath_1,C,D,m@example.com,,,yes\nath_1,E,F,bad,12,,maybe`,
      ctx,
    );
    expect(r.rows.map((x) => x.errors.map((e) => e.field))).toEqual([
      ["email"],
      [],
      ["email"],
      ["primary"],
      ["email", "phone", "primary"],
    ]);
  });

  it("flags missing columns and empty files", () => {
    expect(validateGuardianImport("athlete,email\nath_1,a@example.com", ctx).fileErrors[0]).toMatch(
      /first_name, last_name/,
    );
    expect(validateGuardianImport("", ctx).fileErrors).toEqual(["The file is empty"]);
  });
});

describe("guardianImportDisplayIds", () => {
  it("normalises the athlete display ids in the file", () => {
    expect(guardianImportDisplayIds("Athlete,email\nath-12,a\nath_1,b\nATH-000012,c")).toEqual([
      "ATH-000012",
    ]);
  });
});
