import { describe, expect, it } from "vitest";

import { registerFacts } from "../functions/context.function";

/*
 * Per-child AI consent (C9) in the context builders that send several children at once. The
 * athlete builder, the chat and the MCP tools are tested end to end (run.test.ts, mcp.test.ts);
 * billing in billing.test.ts.
 */

describe("register facts (C9)", () => {
  const marks = [
    { athleteId: "ath_yes", firstName: "Maya", status: "present", minutesLate: null },
    { athleteId: "ath_no", firstName: "Omar", status: "late", minutesLate: 7 },
    { athleteId: "ath_also", firstName: "Lina", status: "late", minutesLate: 3 },
  ];

  it("sends only athletes with AI consent and counts the rest", () => {
    const r = registerFacts(marks, new Set(["ath_yes", "ath_also"]));
    expect(r.register).toEqual([
      { firstName: "Maya", status: "present", minutesLate: null },
      { firstName: "Lina", status: "late", minutesLate: 3 },
    ]);
    expect(r.withheld).toBe(1);
    expect(JSON.stringify(r)).not.toContain("Omar");
  });

  it("no consent at all: an empty register and a count, never a name or an id", () => {
    const r = registerFacts(marks, new Set());
    expect(r).toEqual({ register: [], withheld: 3 });
  });
});
