import { describe, expect, it } from "vitest";

import { checkedInAthletes } from "../modules/attendance/functions/checked-in-rule.function";

/* Venue cameras (ACA-2830): who is observed in at one session, for the consent gate. */

const at = new Date("2026-11-12T14:05:00.000Z");
const mark = (eventId: string, athleteId: string, status: string, observedAt: Date | null) => ({
  eventId,
  athleteId,
  status,
  observedAt,
});

describe("checkedInAthletes", () => {
  it("lists observed present and late athletes of that session, sorted, once each", () => {
    expect(
      checkedInAthletes(
        [
          mark("evt_1", "ath_b", "late", at),
          mark("evt_1", "ath_a", "present", at),
          mark("evt_1", "ath_a", "present", at),
          mark("evt_1", "ath_c", "absent", at),
          mark("evt_2", "ath_z", "present", at),
        ],
        "evt_1",
      ),
    ).toEqual(["ath_a", "ath_b"]);
  });

  it("a pre-filled register says nothing: unknown, never nobody", () => {
    expect(checkedInAthletes([mark("evt_1", "ath_a", "present", null)], "evt_1")).toBeNull();
    expect(checkedInAthletes([], "evt_1")).toBeNull();
  });

  it("observed marks with nobody in are a true empty list", () => {
    expect(checkedInAthletes([mark("evt_1", "ath_a", "absent", at)], "evt_1")).toEqual([]);
  });
});
