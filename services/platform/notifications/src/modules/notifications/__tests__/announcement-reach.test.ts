/**
 * @file announcement-reach.test.ts
 * @description "Message all families at once" (ACA-3565): which announcements ask "Confirm it's
 * you" when the academy turned the row on.
 */
import { describe, expect, it } from "vitest";

import { reachesAllFamilies } from "../functions/announcement-reach.function";

describe("reachesAllFamilies", () => {
  it("counts an audience with no persona chosen as every family (resolveAudience reads it so)", () => {
    expect(reachesAllFamilies({ teamIds: [], personas: [] })).toBe(true);
  });

  it("asks for guardians or athletes beyond named teams", () => {
    expect(reachesAllFamilies({ teamIds: [], personas: ["guardian"] })).toBe(true);
    expect(reachesAllFamilies({ teamIds: [], personas: ["athlete", "coach"] })).toBe(true);
  });

  it("doesn't ask for staff only, nor for named teams", () => {
    expect(reachesAllFamilies({ teamIds: [], personas: ["coach", "staff"] })).toBe(false);
    expect(reachesAllFamilies({ teamIds: ["tea_1"], personas: [] })).toBe(false);
    expect(reachesAllFamilies({ teamIds: ["tea_1"], personas: ["guardian"] })).toBe(false);
  });
});
