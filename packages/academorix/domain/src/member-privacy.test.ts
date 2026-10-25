import { describe, expect, it } from "vitest";

import { effectiveVisibility, leaderboardEligible, nameVisibleTo } from "./member-privacy";

describe("effectiveVisibility", () => {
  it("is the academy value when no member chose", () => {
    expect(effectiveVisibility("academy", [])).toBe("academy");
  });
  it("takes the strictest of the academy and every guardian", () => {
    expect(effectiveVisibility("academy", ["team", "academy"])).toBe("team");
    expect(effectiveVisibility("team", ["academy", "private"])).toBe("private");
    expect(effectiveVisibility("private", ["academy"])).toBe("private");
  });
  it("fails closed on unknown values", () => {
    expect(effectiveVisibility("academy", ["nope"])).toBe("private");
    expect(effectiveVisibility(undefined, [])).toBe("private");
  });
});

describe("nameVisibleTo", () => {
  const other = { own: false, sameTeam: false };
  const team = { own: false, sameTeam: true };
  it("always shows a family their own child", () => {
    expect(nameVisibleTo("private", { own: true, sameTeam: false })).toBe(true);
  });
  it("hides private names from other families", () => {
    expect(nameVisibleTo("private", team)).toBe(false);
  });
  it("shows team names to the same team only", () => {
    expect(nameVisibleTo("team", team)).toBe(true);
    expect(nameVisibleTo("team", other)).toBe(false);
  });
  it("shows academy names to anyone", () => {
    expect(nameVisibleTo("academy", other)).toBe(true);
  });
});

describe("leaderboardEligible", () => {
  it("drops athletes who opted out and keeps unknown ones", () => {
    const rows = [{ athleteId: "a" }, { athleteId: "b" }, { athleteId: "c" }];
    const out = leaderboardEligible(
      rows,
      new Map([
        ["a", true],
        ["b", false],
      ]),
    );
    expect(out.map((r) => r.athleteId)).toEqual(["a", "c"]);
  });
});
