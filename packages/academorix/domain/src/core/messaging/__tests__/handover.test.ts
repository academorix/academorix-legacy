import { describe, expect, it } from "vitest";

import { handoverMemberChanges } from "../threads";

/*
 * ACA-2775: when an athlete takes over at 18, the guardian copy on their threads ends. Only a
 * guardian the system copied in for them, who is now a former guardian, leaves; a guardian who was
 * a party in their own right stays, and so does the copy while a sibling in the thread is a minor.
 */

const athlete = (userId: string, minor: boolean) => ({
  userId,
  kind: "athlete",
  addedBy: "creator",
  minor,
});
const guardian = (userId: string, addedBy: "creator" | "system") => ({
  userId,
  kind: "guardian",
  addedBy,
  minor: false,
});
const staff = { userId: "usr_coach", kind: "staff", addedBy: "creator", minor: false };

describe("handoverMemberChanges", () => {
  it("drops the system copy of a former guardian and marks the athlete an adult", () => {
    const members = [staff, athlete("usr_lina", true), guardian("usr_mum", "system")];
    expect(handoverMemberChanges(members, "usr_lina", ["usr_mum"])).toEqual({
      adultAthlete: true,
      dropGuardians: ["usr_mum"],
    });
  });

  it("keeps a guardian the athlete re-shared with (not former) and one who was a party", () => {
    const members = [
      staff,
      athlete("usr_lina", true),
      guardian("usr_mum", "system"),
      guardian("usr_dad", "creator"),
    ];
    expect(handoverMemberChanges(members, "usr_lina", ["usr_dad"])).toEqual({
      adultAthlete: true,
      dropGuardians: [],
    });
  });

  it("keeps the copy while a sibling in the thread is still a minor", () => {
    const members = [
      staff,
      athlete("usr_lina", true),
      athlete("usr_omar", true),
      guardian("usr_mum", "system"),
    ];
    expect(handoverMemberChanges(members, "usr_lina", ["usr_mum"])).toEqual({
      adultAthlete: true,
      dropGuardians: [],
    });
  });

  it("does nothing in a thread the athlete is not a member of", () => {
    const members = [staff, guardian("usr_mum", "creator")];
    expect(handoverMemberChanges(members, "usr_lina", ["usr_mum"])).toEqual({
      adultAthlete: false,
      dropGuardians: [],
    });
  });

  it("is idempotent: a second run finds nothing to change", () => {
    const members = [staff, athlete("usr_lina", false)];
    expect(handoverMemberChanges(members, "usr_lina", ["usr_mum"])).toEqual({
      adultAthlete: false,
      dropGuardians: [],
    });
  });
});
