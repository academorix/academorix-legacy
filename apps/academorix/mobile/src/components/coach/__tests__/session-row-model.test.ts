import { describe, expect, it } from "vitest";

import { sessionRowSpoken } from "../session-row-model";

const base = {
  kind: "Match",
  title: "Cup tie",
  team: "U12 Blue",
  sport: "Football",
  when: "10:00 – 11:00",
  venue: "Marina",
};

describe("sessionRowSpoken", () => {
  it("lists kind, title, team, sport, time and venue", () => {
    expect(sessionRowSpoken(base)).toBe(
      "Match, Cup tie, U12 Blue, Football, 10:00 – 11:00, Marina",
    );
  });

  it("says a cancelled session is cancelled", () => {
    expect(sessionRowSpoken({ ...base, cancelled: "Cancelled" })).toBe(
      "Match, Cup tie, U12 Blue, Football, 10:00 – 11:00, Marina, Cancelled",
    );
  });

  it("speaks the result in words after the venue", () => {
    expect(sessionRowSpoken({ ...base, result: "Result: Win, 3 to 2" })).toBe(
      "Match, Cup tie, U12 Blue, Football, 10:00 – 11:00, Marina, Result: Win, 3 to 2",
    );
  });

  it("never speaks a result for a cancelled session", () => {
    expect(
      sessionRowSpoken({ ...base, cancelled: "Cancelled", result: "Result: Draw, 1 to 1" }),
    ).toBe("Match, Cup tie, U12 Blue, Football, 10:00 – 11:00, Marina, Cancelled");
  });

  it("drops empty parts", () => {
    expect(sessionRowSpoken({ ...base, venue: "", result: null })).toBe(
      "Match, Cup tie, U12 Blue, Football, 10:00 – 11:00",
    );
  });
});
