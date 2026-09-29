import { describe, expect, it } from "vitest";

import { academyPlanLimits, planLimitFailure } from "./academy-plans";
import { suggestWorkspaceSlug, validateAcademySignup, workspaceSlugProblem } from "./signup";

describe("workspace slugs", () => {
  it("accepts lowercase letters, digits and single hyphens", () => {
    expect(workspaceSlugProblem("al-noor-fc")).toBeNull();
    expect(workspaceSlugProblem("ace2")).toBeNull();
  });

  it("rejects bad formats", () => {
    for (const s of ["ab", "Elite", "-elite", "elite-", "el--ite", "9ers", "el ite", "é-lite"])
      expect(workspaceSlugProblem(s)).toBe("invalid");
    expect(workspaceSlugProblem("a".repeat(41))).toBe("invalid");
  });

  it("blocks reserved words", () => {
    for (const s of ["admin", "api", "app", "www", "academorix", "sign-in"])
      expect(workspaceSlugProblem(s)).toBe("reserved");
  });

  it("suggests a slug from a name", () => {
    expect(suggestWorkspaceSlug("Al Noor FC")).toBe("al-noor-fc");
    expect(suggestWorkspaceSlug("  Élite Sports!! ")).toBe("elite-sports");
    expect(suggestWorkspaceSlug("7 Stars")).toBe("academy-7-stars");
    expect(suggestWorkspaceSlug("أكاديمية")).toBe("");
  });

  it("validates the academy step", () => {
    expect(
      validateAcademySignup({
        name: "Al Noor",
        sports: ["football"],
        country: "AE",
        language: "ar",
        slug: "al-noor",
      }),
    ).toEqual([]);
    const errors = validateAcademySignup({
      name: "",
      sports: [],
      country: "US",
      language: "fr",
      slug: "admin",
    });
    expect(errors.map((e) => e.field)).toEqual(["name", "sports", "country", "language", "slug"]);
  });
});

describe("academy plan limits", () => {
  it("Free stops at 5 athletes, 1 branch and 1 staff login", () => {
    expect(academyPlanLimits("free")).toMatchObject({ athletes: 5, branches: 1, staffLogins: 1 });
    expect(planLimitFailure("free", "athletes", 4)).toBeNull();
    expect(planLimitFailure("free", "athletes", 5)).toMatch(/upgrade to add more/i);
    expect(planLimitFailure("free", "branches", 1)).toMatch(/1 branch\b/);
    expect(planLimitFailure("free", "staffLogins", 1)).toMatch(/1 staff login\b/);
  });

  it("paid athlete allowances are billed, never blocked; branches still are", () => {
    expect(planLimitFailure("starter", "athletes", 500)).toBeNull();
    expect(planLimitFailure("pro", "branches", 2)).not.toBeNull();
    expect(planLimitFailure("enterprise", "branches", 99)).toBeNull();
  });

  it("an unknown plan is treated as Free", () => {
    expect(planLimitFailure("mystery", "athletes", 5)).not.toBeNull();
  });
});
