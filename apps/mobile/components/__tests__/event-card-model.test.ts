import { describe, expect, it } from "vitest";

import { eventCardSpoken } from "../event-card-model";

const base = {
  kind: "Match",
  title: "Cup tie",
  team: "U12 Hawks",
  sport: "Football",
  when: "10:00 – 11:30",
  venue: "North pitch",
};

describe("eventCardSpoken", () => {
  it("names the kind, title, team, sport, time and venue", () => {
    expect(eventCardSpoken(base)).toBe(
      "Match, Cup tie, U12 Hawks, Football, 10:00 – 11:30, North pitch",
    );
  });

  it("adds cancelled at the end", () => {
    expect(eventCardSpoken({ ...base, cancelled: "Cancelled" })).toBe(
      "Match, Cup tie, U12 Hawks, Football, 10:00 – 11:30, North pitch, Cancelled",
    );
  });

  it("adds the result of a played match", () => {
    expect(eventCardSpoken({ ...base, result: "Win 3–1" })).toMatch(/North pitch, Win 3–1$/);
  });

  it("says cancelled instead of a result when both are given", () => {
    const spoken = eventCardSpoken({ ...base, cancelled: "Cancelled", result: "Win 3–1" });
    expect(spoken).toMatch(/Cancelled$/);
    expect(spoken).not.toContain("Win");
  });

  it("leaves out an empty venue without a gap", () => {
    expect(eventCardSpoken({ ...base, venue: "" })).toBe(
      "Match, Cup tie, U12 Hawks, Football, 10:00 – 11:30",
    );
  });
});
