import { describe, expect, it } from "vitest";

import { checkedInCounts } from "../checked-in-rule.function";

const T = new Date("2026-11-18T10:00:00Z");

const mark = (eventId: string, athleteId: string, status: string, observedAt: Date | null = T) => ({
  eventId,
  athleteId,
  status,
  observedAt,
});

describe("checkedInCounts (L1, V3)", () => {
  it("counts observed present and late, per session, and nothing else", () => {
    const counts = checkedInCounts([
      mark("e1", "a1", "present"),
      mark("e1", "a2", "late"),
      mark("e1", "a3", "absent"),
      mark("e1", "a4", "excused"),
      mark("e2", "a1", "present"),
    ]);
    expect(counts).toEqual({ e1: 2, e2: 1 });
  });

  it("never counts a mark nobody observed: a pre-filled register is unknown, not N of N in", () => {
    const prefilled = ["a1", "a2", "a3", "a4"].map((id) => mark("e1", id, "present", null));
    expect(checkedInCounts(prefilled)).toEqual({});
    expect(checkedInCounts([...prefilled, mark("e1", "a5", "late", null)])).toEqual({});
  });

  it("counts only the observed ones when a pre-filled register has been touched", () => {
    const counts = checkedInCounts([
      mark("e1", "a1", "present"),
      mark("e1", "a2", "present", null),
      mark("e1", "a3", "present", null),
      mark("e1", "a4", "late", null),
    ]);
    expect(counts).toEqual({ e1: 1 });
  });

  it("counts an athlete once per session, however many marks there are", () => {
    expect(checkedInCounts([mark("e1", "a1", "present"), mark("e1", "a1", "late")])).toEqual({
      e1: 1,
    });
  });

  it("answers a true 0 when marks were observed and none is in; no marks leaves the session out", () => {
    expect(checkedInCounts([mark("e1", "a1", "absent")])).toEqual({ e1: 0 });
    expect(
      checkedInCounts([mark("e1", "a1", "absent"), mark("e2", "a1", "present", null)]),
    ).toEqual({ e1: 0 });
    expect(checkedInCounts([])).toEqual({});
  });

  it("holds nothing but counts: no athlete id is in the answer", () => {
    const counts = checkedInCounts([mark("e1", "ath_secret", "present")]);
    expect(JSON.stringify(counts)).not.toContain("ath_secret");
  });
});
