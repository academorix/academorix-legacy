/**
 * @file guardian-return-rule.test.ts
 * @description The pure rules of a guardian's return (ACA-2769 b1, guardian-return-rule.ts): the
 * categories, the confirmation's view of the earlier end (a date and a category, never a time or a
 * detail), and the gate an invite passes while the person's return is held.
 * Runtime: plain Vitest (no Encore, no database).
 */
import { describe, expect, it } from "vitest";

import {
  earlierEndView,
  GUARDIAN_END_CAUSES,
  isGuardianEndCause,
  returnGateOpen,
} from "./guardian-return-rule";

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
