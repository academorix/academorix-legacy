import { describe, expect, it } from "vitest";

import {
  canTransitionRsvp,
  formatMoney,
  isWithin,
  money,
  overallRating,
  parseId,
  sport,
  sportIllustrationName,
  SPORTS,
  summarizeRsvps,
  terminology,
  ageOn,
  addMoney,
} from "../index";

describe("sport registry", () => {
  it("every sport has complete terminology and a non-empty attribute set", () => {
    for (const cfg of Object.values(SPORTS)) {
      for (const [term, value] of Object.entries(cfg.terminology))
        expect(value, `${cfg.key}.${term}`).toBeTruthy();
      expect(cfg.attributeSet.attributes.length).toBeGreaterThan(0);
      const keys = cfg.attributeSet.attributes.map((a) => a.key);
      expect(new Set(keys).size, `${cfg.key} attribute keys unique`).toBe(keys.length);
    }
  });

  it("a tactical board needs a field studio with a surface; a track needs timed or measured marks", () => {
    const all = Object.values(SPORTS);
    const boards = all.filter((c) => c.capabilities.includes("TACTICAL_BOARD"));
    const badBoards = boards.filter((c) => c.studio.mode !== "field" || !c.studio.surfaces.length);
    expect(badBoards.map((c) => c.key)).toEqual([]);
    const tracks = all.filter((c) => c.capabilities.includes("ATHLETICS_TRACK"));
    const badTracks = tracks.filter((c) => !["TIME", "DISTANCE", "HEIGHT"].includes(c.scoring));
    expect(badTracks.map((c) => c.key)).toEqual([]);
  });

  it("registers the roadmap sports with their scoring (row 2.66)", () => {
    expect(sport("volleyball").scoring).toBe("SETS");
    expect(sport("handball").scoring).toBe("GOALS");
    expect(sport("padel").scoring).toBe("SETS");
    expect(sport("athletics").capabilities).toContain("ATHLETICS_TRACK");
    expect(sport("gymnastics").scoring).toBe("APPARATUS");
    expect(sport("gymnastics").competition.result).toBe("judge_score");
    expect(sport("padel").studio.surfaces).toEqual(["padel"]);
  });

  it("team size is consistent with lineup capability", () => {
    const withLineups = Object.values(SPORTS).filter(
      (cfg) =>
        cfg.capabilities.includes("LINEUP_BUILDER") || cfg.capabilities.includes("FORMATIONS"),
    );
    expect(withLineups.filter((cfg) => !((cfg.teamSize ?? 0) > 0)).map((cfg) => cfg.key)).toEqual(
      [],
    );
  });

  it("every sport names its illustration; a format may have its own", () => {
    for (const cfg of Object.values(SPORTS)) {
      expect(cfg.illustration.sport, cfg.key).toMatch(/^sports?(-[a-z]+)?$/);
      for (const surface of cfg.illustration.surface ? [cfg.illustration.surface] : [])
        expect(surface, cfg.key).toMatch(/^surface-[a-z]+$/);
    }
    expect(new Set(Object.values(SPORTS).map((c) => c.illustration.sport)).size).toBe(
      Object.keys(SPORTS).length,
    );
    const football = sport("football").illustration;
    expect(sportIllustrationName(football)).toBe("sport-football");
    expect(sportIllustrationName(football, "futsal")).toBe("sport-futsal");
    expect(sportIllustrationName(football, "football-7")).toBe("sport-football");
    expect(sport("unknown").illustration).toEqual({ sport: "sports", surface: null });
  });

  it("falls back to generic for unknown sports", () => {
    expect(sport("rugby").key).toBe("generic");
    expect(sport(undefined).key).toBe("generic");
  });

  it("applies the tenant terminology overlay without changing behaviour", () => {
    const t = terminology("football", [
      { sportKey: "football", enabled: true, terminology: { event: "Fixture" } },
    ]);
    expect(t.event).toBe("Fixture");
    expect(t.venue).toBe("Pitch");
  });

  it("computes an overall from rating attributes only", () => {
    expect(overallRating("football", { pac: 80, sho: 70, position: "FWD" })).toBe(75);
    expect(overallRating("swimming", { free50: 31.2 })).toBeNull();
  });
});

describe("rsvp state machine", () => {
  it("allows the documented transitions", () => {
    expect(canTransitionRsvp("pending", "confirmed")).toBe(true);
    expect(canTransitionRsvp("pending", "declined")).toBe(true);
    expect(canTransitionRsvp("confirmed", "cancelled")).toBe(true);
    expect(canTransitionRsvp("declined", "confirmed")).toBe(true);
  });
  it("rejects the rest", () => {
    expect(canTransitionRsvp("pending", "cancelled")).toBe(false);
    expect(canTransitionRsvp("confirmed", "confirmed")).toBe(false);
    expect(canTransitionRsvp("declined", "cancelled")).toBe(false);
  });
  it("summarizes buckets", () => {
    expect(
      summarizeRsvps([
        { status: "confirmed" },
        { status: "pending" },
        { status: "declined" },
        { status: "cancelled" },
      ]),
    ).toEqual({ confirmed: 1, pending: 1, declined: 2, total: 4 });
  });
});

describe("money, ids, scopes, ages", () => {
  it("rejects fractional minor units and mixed currencies", () => {
    expect(() => money(10.5, "AED")).toThrow();
    expect(() => addMoney(money(1, "AED"), money(1, "SAR"))).toThrow();
  });
  it("formats with the currency exponent", () => {
    expect(formatMoney(money(45000, "AED"))).toContain("450");
    expect(formatMoney(money(12500, "BHD"))).toContain("12.5");
  });
  it("parses prefixed ids strictly", () => {
    expect(parseId("athlete", "ath_1")).toBe("ath_1");
    expect(() => parseId("athlete", "tea_1")).toThrow();
  });
  it("scope containment mirrors ltree <@", () => {
    expect(isWithin("elite.football.downtown", "elite.football")).toBe(true);
    expect(isWithin("elite.footballers", "elite.football")).toBe(false);
  });
  it("computes age on a date", () => {
    expect(ageOn("2016-03-10", new Date("2026-03-09T00:00:00Z"))).toBe(9);
    expect(ageOn("2016-03-10", new Date("2026-03-10T00:00:00Z"))).toBe(10);
  });
});

describe("formatMoney fraction digits", () => {
  // Billing day 1 (item 11): always the currency's own minor digits, whole amounts included.
  it("always shows the currency's minor digits, whole amounts included", () => {
    expect(formatMoney(money(3184650, "AED"))).toContain("31,846.50");
    expect(formatMoney(money(45000, "AED"))).toContain("450.00");
    expect(formatMoney(money(1500, "BHD"))).toContain("1.500");
    expect(formatMoney(money(0, "SAR"))).toContain("0.00");
  });
});
