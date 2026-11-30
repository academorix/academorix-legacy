import { describe, expect, it } from "vitest";

import { namesAny, splitByConsent, withoutNames } from "../functions/ai-consent-rule.function";

describe("per-child AI consent (C9)", () => {
  const marks = [
    { athleteId: "ath_a", firstName: "Maya", status: "present" },
    { athleteId: "ath_b", firstName: "Omar", status: "absent" },
    { athleteId: "ath_c", firstName: "Lina", status: "late" },
  ];

  it("no consent: the child's data is held back and only counted", () => {
    const r = splitByConsent(marks, (m) => m.athleteId, new Set(["ath_a"]));
    expect(r.kept.map((m) => m.firstName)).toEqual(["Maya"]);
    expect(r.withheld).toBe(2);
    expect(JSON.stringify(r)).not.toContain("Omar");
  });

  it("consent: the data is present; withdrawal (no longer in the set) removes it next time", () => {
    expect(
      splitByConsent(marks, (m) => m.athleteId, new Set(["ath_a", "ath_b", "ath_c"])).kept,
    ).toHaveLength(3);
    expect(
      splitByConsent(marks, (m) => m.athleteId, new Set(["ath_a", "ath_c"])).kept.map(
        (m) => m.firstName,
      ),
    ).toEqual(["Maya", "Lina"]);
  });

  it("no id at all counts as no consent", () => {
    expect(splitByConsent([{ id: null }], (x) => x.id, new Set(["ath_a"]))).toEqual({
      kept: [],
      withheld: 1,
    });
  });

  it("matches names in any letter case (review R3)", () => {
    expect(withoutNames("Kit for OMAR, and omar's bag", ["Omar"])).toBe(
      "Kit for a child, and a child's bag",
    );
    expect(namesAny("Kit — OMAR KHALID", ["Omar Khalid"])).toBe(true);
    expect(namesAny("Family registration", ["Omar"])).toBe(false);
    // A name is matched as text, never as a pattern.
    expect(withoutNames("Fee (a.b) and axb", ["a.b"])).toBe("Fee (a child) and axb");
  });

  it("removes held-back children's names from free text, full name first", () => {
    expect(withoutNames("Term fee: Omar Khalid (U12), Omar's kit", ["Omar Khalid", "Omar"])).toBe(
      "Term fee: a child (U12), a child's kit",
    );
  });
});
