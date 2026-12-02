import { describe, expect, it } from "vitest";

import {
  AI_ACCESS_SOURCES,
  aiAccessLine,
  aiAccessTargets,
  isAiAccessSource,
} from "../functions/ai-access.function";

/* The family access-log line for Academorix AI (plan ai-full-scope §11), the pure part. */

describe("aiAccessLine", () => {
  it("names the source and the member", () => {
    expect(aiAccessLine("attendance", "Coach Omar")).toBe(
      "Academorix AI drafted from attendance for Coach Omar",
    );
    expect(aiAccessLine("profile", "  Lina \n Assist ")).toBe(
      "Academorix AI drafted from the profile for Lina Assist",
    );
  });

  it("has no safeguarding or medical source", () => {
    for (const s of ["safeguarding", "safeguarding_case", "medical", "medical_card", "messages"])
      expect(isAiAccessSource(s)).toBe(false);
    expect(AI_ACCESS_SOURCES.join(" ")).not.toMatch(/safeguard|medic|message/);
  });
});

describe("aiAccessTargets", () => {
  it("leaves out the member's own children and their own athlete record", () => {
    expect(
      aiAccessTargets(["ath_a", "ath_b", "ath_c", "ath_a"], {
        childIds: new Set(["ath_b"]),
        selfAthleteId: "ath_c",
      }),
    ).toEqual(["ath_a"]);
  });
});
