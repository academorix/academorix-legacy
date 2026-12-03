/**
 * @file guardian-return-rule.test.ts
 * @description The pure rules of a guardian's return (ACA-2769 b1, guardian-return-rule.ts): the
 * categories, the confirmation's view of the earlier end (a date and a category, never a time or a
 * detail), the gate an invite passes while the person's return is held, and (ACA-2769 k1 ADDITION 2)
 * who may confirm a return by its category.
 * Runtime: plain Vitest (no Encore, no database).
 */
import { academorixIam, roleCan } from "@academorix/iam";
import { describe, expect, it } from "vitest";

import {
  earlierEndView,
  GUARDIAN_END_CAUSES,
  isGuardianEndCause,
  RETURN_CONFIRM_TIER_VIEWS,
  returnConfirmTier,
  returnConfirmTierView,
  returnGateOpen,
  SAFEGUARDING_CONFIRM_PERMISSIONS,
  STANDARD_CONFIRM_CAUSES,
} from "../actions/guardian-return-rule";

describe("categories", () => {
  it("knows the four, in the migration's order", () => {
    expect(GUARDIAN_END_CAUSES).toEqual(["removed", "left", "deprovisioned", "account_deleted"]);
  });

  it("accepts an account deletion as its own category (ACA-2769 c1)", () => {
    expect(isGuardianEndCause("account_deleted")).toBe(true);
    expect(isGuardianEndCause("account deleted")).toBe(false);
  });

  it("accepts a category and nothing else", () => {
    expect(isGuardianEndCause("left")).toBe(true);
    expect(isGuardianEndCause("Removed")).toBe(false);
    expect(isGuardianEndCause("safeguarding concern about the father")).toBe(false);
    expect(isGuardianEndCause(null)).toBe(false);
  });
});

describe("earlierEndView", () => {
  it("shows the day and the category only", () => {
    const view = earlierEndView(new Date("2026-11-20T23:59:59.999Z"), "removed");
    expect(view).toEqual({ on: "2026-11-20", category: "removed" });
    expect(Object.keys(view).sort()).toEqual(["category", "on"]);
  });

  it("never passes on a value that is not a category: it reads as removed", () => {
    expect(earlierEndView(new Date("2026-11-20T08:00:00Z"), "a free-text reason").category).toBe(
      "removed",
    );
    expect(earlierEndView(new Date("2026-11-20T08:00:00Z"), null).category).toBe("removed");
  });

  it("shows an account deletion as that category, never as left or removed", () => {
    expect(earlierEndView(new Date("2026-12-01T12:00:00Z"), "account_deleted")).toEqual({
      on: "2026-12-01",
      category: "account_deleted",
    });
  });
});

describe("returnGateOpen", () => {
  it("is open for a person whose return is not held", () => {
    expect(returnGateOpen({ held: false, confirmedAt: null })).toBe(true);
  });

  it("is shut while held until staff confirm this invite", () => {
    expect(returnGateOpen({ held: true, confirmedAt: null })).toBe(false);
    expect(returnGateOpen({ held: true, confirmedAt: new Date() })).toBe(true);
  });
});

describe("returnConfirmTier (ACA-2769 k1 ADDITION 2)", () => {
  it("a removal needs a safeguarding-capable confirmer", () => {
    expect(returnConfirmTier("removed")).toBe("safeguarding");
  });

  it("left, account deleted and deprovisioned need the normal permission only", () => {
    expect(returnConfirmTier("left")).toBe("standard");
    expect(returnConfirmTier("account_deleted")).toBe("standard");
    expect(returnConfirmTier("deprovisioned")).toBe("standard");
  });

  it("an unknown or missing category is the strictest", () => {
    expect(returnConfirmTier(null)).toBe("safeguarding");
    expect(returnConfirmTier("a free-text reason")).toBe("safeguarding");
    expect(returnConfirmTier()).toBe("safeguarding");
  });

  it("with the invite's category and the open hold's, the strictest wins", () => {
    expect(returnConfirmTier("left", "removed")).toBe("safeguarding");
    expect(returnConfirmTier("removed", "left")).toBe("safeguarding");
    expect(returnConfirmTier("left", "account_deleted")).toBe("standard");
  });

  it("k1v: a held person's own weaker category never hides a removed hold the return also closes", () => {
    // The invite's snapshot, the person's own open hold, then the deleted account's hold the
    // invite's address matches (invites.ts requireReturnConfirmer).
    expect(returnConfirmTier("left", "left", "removed")).toBe("safeguarding");
    expect(returnConfirmTier("left", "left", "account_deleted")).toBe("standard");
  });

  it("k1v: the standard list is exactly every category but removed (the merge reads it too)", () => {
    for (const c of GUARDIAN_END_CAUSES)
      expect(returnConfirmTier(c) === "standard").toBe(
        (STANDARD_CONFIRM_CAUSES as readonly string[]).includes(c),
      );
    expect([...STANDARD_CONFIRM_CAUSES].sort()).toEqual(
      GUARDIAN_END_CAUSES.filter((c) => c !== "removed").sort(),
    );
  });
});

describe("the safeguarding confirm keys", () => {
  it("are existing keys held by the DSL role only (never owner, admin or front desk alone)", () => {
    for (const key of SAFEGUARDING_CONFIRM_PERMISSIONS) {
      expect(academorixIam.rolesWith(key)).toEqual(["dsl"]);
      for (const role of ["owner", "admin", "front_desk", "branch_manager", "coach"] as const)
        expect(roleCan(role, key)).toBe(false);
    }
  });

  it("the normal confirm permission is not enough on its own for a removal", () => {
    expect(roleCan("front_desk", "guardians.manage")).toBe(true);
    expect(SAFEGUARDING_CONFIRM_PERMISSIONS.some((k) => roleCan("front_desk", k))).toBe(false);
  });
});

describe("returnConfirmTierView (ACA-2769 k2 ADDITIONS (1))", () => {
  it("a standard return shows no notice, with or without a lead", () => {
    for (const lead of [true, false, null])
      expect(returnConfirmTierView("standard", lead)).toBe("standard");
  });

  it("a removal says it needs the safeguarding lead while the academy has one", () => {
    expect(returnConfirmTierView("safeguarding", true)).toBe("safeguarding_lead");
  });

  it("a removal in an academy with no safeguarding lead says to assign one first", () => {
    expect(returnConfirmTierView("safeguarding", false)).toBe("no_safeguarding_lead");
  });

  it("an unknown lead state never claims there is no lead", () => {
    expect(returnConfirmTierView("safeguarding", null)).toBe("safeguarding_lead");
  });

  it("knows exactly the three cases, value-free", () => {
    expect([...RETURN_CONFIRM_TIER_VIEWS]).toEqual([
      "standard",
      "safeguarding_lead",
      "no_safeguarding_lead",
    ]);
  });
});
