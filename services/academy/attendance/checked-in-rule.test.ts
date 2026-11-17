import { describe, expect, it } from "vitest";

import { checkedInCounts } from "./checked-in-rule";

const mark = (eventId: string, athleteId: string, status: string) => ({
  eventId,
  athleteId,
  status,
});

describe("checkedInCounts (L1)", () => {
  it("counts present and late, per session, and nothing else", () => {
    const counts = checkedInCounts([
      mark("e1", "a1", "present"),
      mark("e1", "a2", "late"),
      mark("e1", "a3", "absent"),
      mark("e1", "a4", "excused"),
      mark("e2", "a1", "present"),
    ]);
    expect(counts).toEqual({ e1: 2, e2: 1 });
  });

  it("counts an athlete once per session, however many marks there are", () => {
    expect(checkedInCounts([mark("e1", "a1", "present"), mark("e1", "a1", "late")])).toEqual({
      e1: 1,
    });
  });

  it("leaves a session with nobody in out of the answer, and an empty list is empty", () => {
    expect(checkedInCounts([mark("e1", "a1", "absent")])).toEqual({});
    expect(checkedInCounts([])).toEqual({});
  });

  it("holds nothing but counts: no athlete id is in the answer", () => {
    const counts = checkedInCounts([mark("e1", "ath_secret", "present")]);
    expect(JSON.stringify(counts)).not.toContain("ath_secret");
  });
});
