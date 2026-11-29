import { describe, expect, it } from "vitest";

import {
  matchesStationQuery,
  parseStationQuery,
  stationLabel,
  stationLabelOfFullName,
} from "../station";

describe("check-in station name lookup (review H3)", () => {
  it("takes a first name and one last initial, and nothing else", () => {
    expect(parseStationQuery("Sam K")).toEqual({ first: "sam", initial: "k" });
    expect(parseStationQuery("  sam   k. ")).toEqual({ first: "sam", initial: "k" });
    expect(parseStationQuery("Mary Ann K")).toEqual({ first: "mary ann", initial: "k" });
    // Too little or too much: nobody is found.
    for (const q of ["", "S", "Sam", "Sam Khoury", "S K", "Sam 1", "Sam KK", "Sa", "12 K"])
      expect(parseStationQuery(q), q).toBeNull();
  });

  it("matches the exact first name and the initial; a prefix never matches", () => {
    const q = parseStationQuery("Sam K")!;
    expect(matchesStationQuery({ firstName: "Sam", lastName: "Khoury" }, q)).toBe(true);
    expect(matchesStationQuery({ firstName: "SAM", lastName: "kaddoura" }, q)).toBe(true);
    expect(matchesStationQuery({ firstName: "Samir", lastName: "Khoury" }, q)).toBe(false);
    expect(matchesStationQuery({ firstName: "Sam", lastName: "Haddad" }, q)).toBe(false);
    expect(matchesStationQuery({ firstName: "Sa", lastName: "Khoury" }, q)).toBe(false);
  });

  it("ignores accents", () => {
    const q = parseStationQuery("Zoe É")!;
    expect(matchesStationQuery({ firstName: "Zoë", lastName: "Evans" }, q)).toBe(true);
  });

  it("shows a child as first name and last initial only", () => {
    expect(stationLabel({ firstName: "Sam", lastName: "khoury" })).toBe("Sam K.");
    expect(stationLabel({ firstName: "Sam", lastName: "" })).toBe("Sam");
    expect(stationLabelOfFullName("Sam Khoury")).toBe("Sam K.");
    expect(stationLabelOfFullName("Mary Ann Khoury")).toBe("Mary K.");
    expect(stationLabelOfFullName("Sam")).toBe("Sam");
  });
});
