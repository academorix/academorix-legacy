import { describe, expect, it } from "vitest";

import { awardStripe, beltProgress, nextBelt, passGrading } from "../../sports/belts";
import { CARD_CONFIGS, TIER_LABEL } from "../card-config";
import {
  buildPlayerCard,
  cardHistory,
  cardShareDecision,
  detectEvolution,
  shareableCard,
  sharePortrait,
  tierFor,
} from "../player-card";
import {
  REGISTRY_SPORTS,
  SPORTS,
  overallRating,
  ratingTier,
  type SportKey,
} from "../../sports/sports";
import {
  formatSwimDelta,
  formatSwimTime,
  isPersonalBest,
  lapTimes,
  parseSwimTime,
  personalBests,
  swimImprovement,
  swimPace,
} from "../../sports/swim";

const kid = { firstName: "Omar", lastName: "Haddad" };

describe("SportConfig.card", () => {
  it("every registry sport (and generic) has a card whose attribute stats exist in its attribute set", () => {
    for (const key of Object.keys(SPORTS) as SportKey[]) {
      const cfg = SPORTS[key].card;
      expect(cfg).toBe(CARD_CONFIGS[key]);
      const keys = SPORTS[key].attributeSet.attributes.map((a) => a.key);
      for (const s of cfg.stats.filter((sInner) => sInner.source === "attribute"))
        expect(keys).toContain(s.key);
      for (const m of [...cfg.meta, ...(cfg.position ? [cfg.position] : [])])
        expect(keys).toContain(m);
      // A level card (gymnastics) has a grade but no stripes.
      const gradeKeys = cfg.grade
        ? [cfg.grade.attribute, ...(cfg.grade.stripesAttribute ? [cfg.grade.stripesAttribute] : [])]
        : [];
      for (const k of gradeKeys) expect(keys).toContain(k);
    }
  });

  it("uses the layouts the product agreed per sport", () => {
    expect(SPORTS.football.card.layout).toBe("rating");
    expect(SPORTS.football.card.stats.map((s) => s.abbr)).toEqual([
      "PAC",
      "SHO",
      "PAS",
      "DRI",
      "DEF",
      "PHY",
    ]);
    expect(SPORTS.swimming.card.layout).toBe("lane");
    expect(SPORTS.tennis.card.layout).toBe("ladder");
    expect(SPORTS.basketball.card.layout).toBe("statLine");
    expect(SPORTS.karate.card.layout).toBe("belt");
    expect(SPORTS.generic.card.layout).toBe("rating");
    expect(SPORTS.gymnastics.card.layout).toBe("level");
    expect(SPORTS.athletics.card.layout).toBe("pbBoard");
    expect(SPORTS.padel.card.layout).toBe("ladder");
    expect(SPORTS.volleyball.card.layout).toBe("rating");
    expect(SPORTS.handball.card.layout).toBe("rating");
  });

  it("lists the former roadmap sports in the enable-able registry", () => {
    for (const k of ["gymnastics", "athletics", "volleyball", "handball", "padel"] as const)
      expect(REGISTRY_SPORTS).toContain(k);
  });
});

describe("tiers", () => {
  it("shows diamond as Elite", () => {
    expect(TIER_LABEL.diamond).toBe("Elite");
  });

  it("rating bands agree with ratingTier", () => {
    for (const n of [1, 50, 64, 65, 74, 75, 84, 85, 99])
      expect(tierFor(SPORTS.football.card.tiers, n)).toBe(ratingTier(n));
  });

  it("untiered layouts have no tier", () => {
    expect(tierFor(SPORTS.swimming.card.tiers, 99)).toBeNull();
  });
});

describe("buildPlayerCard", () => {
  const fb = {
    pac: 84,
    sho: 77,
    pas: 80,
    dri: 83,
    def: 52,
    phy: 71,
    position: "MID",
    foot: "Left",
  };

  it("builds a FIFA-style rating card with overall, tier and position", () => {
    const c = buildPlayerCard({ sportKey: "football", values: fb, athlete: kid, group: "U12" });
    if (c.layout !== "rating") throw new Error("layout");
    expect(c.overall).toBe(overallRating("football", fb));
    expect(c.tier).toBe(ratingTier(c.overall!));
    expect(c.position).toBe("MID");
    expect(c.stats.map((s) => s.abbr)).toEqual(["PAC", "SHO", "PAS", "DRI", "DEF", "PHY"]);
    expect(c.meta.map((m) => m.value)).toEqual(["MID", "Left"]);
    expect(c.pattern).toBe("pitch");
  });

  it("reports deltas against the previous assessment", () => {
    const c = buildPlayerCard({
      sportKey: "football",
      values: fb,
      previous: { ...fb, pac: 80 },
      athlete: kid,
    });
    if (c.layout !== "rating") throw new Error("layout");
    expect(c.stats.find((s) => s.key === "pac")?.delta).toBe(4);
    expect(c.overallDelta).toBe(1);
  });

  it("builds a lane card with PBs, new-PB flags and a headline by improvement", () => {
    const c = buildPlayerCard({
      sportKey: "swimming",
      values: { free50: 31.42, back50: 36.05, breast50: 41.9, stroke: "Freestyle" },
      previous: { free50: 32.6, back50: 36.4, breast50: 41.5 },
      athlete: kid,
    });
    if (c.layout !== "lane") throw new Error("layout");
    expect(c.tier).toBeNull();
    const free = c.events.find((e) => e.key === "free50")!;
    expect(free.display).toBe("31.42");
    expect(free.isNewPb).toBe(true);
    expect(free.deltaDisplay).toBe("-1.18");
    expect(c.events.find((e) => e.key === "breast50")!.isNewPb).toBe(false);
    expect(c.events.find((e) => e.key === "fly50")!.display).toBe("—");
    expect(c.headline?.key).toBe("free50");
    expect(c.events.map((e) => `${e.distance} ${e.stroke}`)).toContain("50 Butterfly");
  });

  it("builds a ladder card with externals", () => {
    const c = buildPlayerCard({
      sportKey: "tennis",
      values: {
        serve: 74,
        forehand: 79,
        backhand: 68,
        volley: 61,
        movement: 76,
        hand: "Right-handed",
      },
      athlete: kid,
      externals: { ladder: { rank: 3, of: 24 }, recent: ["W", "L"] },
    });
    if (c.layout !== "ladder") throw new Error("layout");
    expect(c.ladder).toEqual({ rank: 3, of: 24 });
    expect(c.plays).toBe("Right-handed");
    expect(c.summary).toContain("ladder rank 3 of 24");
  });

  it("builds a basketball stat line; missing match stats show a dash", () => {
    const c = buildPlayerCard({
      sportKey: "basketball",
      values: {
        shooting: 78,
        handling: 81,
        passing: 75,
        defense: 66,
        rebounding: 58,
        position: "PG",
      },
      athlete: kid,
      externals: { statLine: { pts: 14.2, fgPct: 46 } },
    });
    if (c.layout !== "statLine") throw new Error("layout");
    expect(c.line.map((l) => l.display)).toEqual(["14.2", "—", "—", "46%"]);
    expect(c.position).toBe("PG");
  });

  it("builds a belt card with stripes, next belt and a grade tier", () => {
    const c = buildPlayerCard({
      sportKey: "karate",
      values: { belt: "Green", stripes: 3, kihon: 82 },
      athlete: kid,
      externals: { nextGrading: "14 Dec" },
    });
    if (c.layout !== "belt") throw new Error("layout");
    expect(c.progress.next).toBe("Blue");
    expect(c.progress.readyToGrade).toBe(true);
    expect(c.tier).toBe("silver");
    expect(c.nextGrading).toBe("14 Dec");
    const black = buildPlayerCard({ sportKey: "karate", values: { belt: "Black" }, athlete: kid });
    expect(black.tier).toBe("diamond");
    expect(black.tierLabel).toBe("Elite");
  });

  it("builds the level card and PB board", () => {
    const g = buildPlayerCard({
      sportKey: "gymnastics",
      values: { level: 4, floor: 7 },
      athlete: kid,
    });
    if (g.layout !== "level") throw new Error("layout");
    expect(g.level).toBe(4);
    expect(g.apparatus[0]!.display).toBe("7/8");
    const a = buildPlayerCard({
      sportKey: "athletics",
      values: { m100: 12.84, longJump: 5.12 },
      previous: { m100: 13.1, longJump: 5.2 },
      athlete: kid,
    });
    if (a.layout !== "pbBoard") throw new Error("layout");
    expect(a.events.find((e) => e.key === "m100")!.improved).toBe(true);
    expect(a.events.find((e) => e.key === "longJump")!.improved).toBe(false);
    expect(a.events.find((e) => e.key === "longJump")!.display).toBe("5.12 m");
    expect(a.best?.key).toBe("m100");
  });

  it("falls back to the generic card for an unknown sport", () => {
    const c = buildPlayerCard({ sportKey: "curling", values: { skill: 70 }, athlete: kid });
    expect(c.sportKey).toBe("generic");
    expect(c.layout).toBe("rating");
  });
});

describe("evolution + history", () => {
  it("detects a tier rise only", () => {
    expect(detectEvolution({ tier: "silver" }, { tier: "gold" })).toMatchObject({
      from: "silver",
      to: "gold",
    });
    expect(detectEvolution({ tier: "gold" }, { tier: "diamond" })?.toLabel).toBe("Elite");
    expect(detectEvolution({ tier: "gold" }, { tier: "gold" })).toBeNull();
    expect(detectEvolution({ tier: "gold" }, { tier: "silver" })).toBeNull();
    expect(detectEvolution(null, { tier: "gold" })).toBeNull();
    expect(detectEvolution({ tier: null }, { tier: null })).toBeNull();
  });

  it("orders cards per season and flags the season that evolved", () => {
    const h = cardHistory("football", kid, [
      {
        seasonId: "s2",
        seasonName: "2026",
        startsOn: "2026-09-01",
        values: { pac: 80, sho: 78, pas: 76, dri: 77, def: 70, phy: 75 },
      },
      {
        seasonId: "s1",
        seasonName: "2025",
        startsOn: "2025-09-01",
        values: { pac: 70, sho: 68, pas: 66, dri: 67, def: 60, phy: 65 },
      },
    ]);
    expect(h.map((e) => e.seasonName)).toEqual(["2025", "2026"]);
    expect(h[0]!.evolved).toBeNull();
    expect(h[1]!.evolved).toMatchObject({ from: "silver", to: "gold" });
    expect(h[1]!.card.season).toBe("2026");
  });
});

describe("share safety", () => {
  const card = buildPlayerCard({
    sportKey: "football",
    values: { pac: 80 },
    athlete: kid,
    group: "Al Noor School U12",
  });

  it("blocks a minor's card without guardian consent", () => {
    const d = cardShareDecision({ age: 11, guardianConsent: false });
    expect(d.allowed).toBe(false);
    expect(() => shareableCard(card, kid, d)).toThrow();
  });

  it("shares a minor's card with first name only and no group", () => {
    const s = shareableCard(card, kid, cardShareDecision({ age: 11, guardianConsent: true }));
    expect(s.athleteName).toBe("Omar");
    expect(s.group).toBeNull();
    expect(s.summary).not.toContain("Haddad");
    expect(JSON.stringify(s)).not.toMatch(/Haddad|School/);
    expect(Object.keys(s)).not.toEqual(expect.arrayContaining(["school"]));
    expect(Object.keys(s)).not.toEqual(expect.arrayContaining(["location"]));
  });

  it("shares the drawn character only, never a photo or cut-out (ACA-3607)", () => {
    expect(sharePortrait({ kind: "photo", uri: "file://p.png" })).toEqual({
      kind: "silhouette",
      reason: "no_photo",
    });
    expect(sharePortrait({ kind: "cutout", uri: "file://c.png" })).toEqual({
      kind: "silhouette",
      reason: "no_photo",
    });
    expect(sharePortrait({ kind: "avatar", uri: "file://a.png" })).toEqual({
      kind: "avatar",
      uri: "file://a.png",
    });
    expect(sharePortrait({ kind: "silhouette", reason: "no_consent" })).toEqual({
      kind: "silhouette",
      reason: "no_consent",
    });
  });

  it("lets adults share without a guardian", () => {
    const d = cardShareDecision({ age: 19, guardianConsent: false });
    expect(d).toEqual({ allowed: true, minor: false, image: false });
    expect(shareableCard(card, kid, d).athleteName).toBe("Omar Haddad");
  });

  it("never shares a minor's age group (ratedAgainst, 'vs U10') (ACA-3607)", () => {
    const rated = { ...card, ratedAgainst: "U10" };
    const s = shareableCard(rated, kid, cardShareDecision({ age: 9, guardianConsent: true }));
    expect(s.ratedAgainst).toBeNull();
    expect(JSON.stringify(s)).not.toMatch(/U10/);
    // The app's own (unshared) card keeps it.
    expect(rated.ratedAgainst).toBe("U10");
  });

  it("firstNameOnly strips an adult's shared card the same way: one rule for every path", () => {
    const adult = { ...card, ratedAgainst: "U18" };
    const d = cardShareDecision({ age: 19, guardianConsent: true });
    const s = shareableCard(adult, kid, d, { firstNameOnly: true });
    expect(s.athleteName).toBe("Omar");
    expect(s.group).toBeNull();
    expect(s.ratedAgainst).toBeNull();
    // Without it an adult's own card leaves whole (the console's caption path).
    expect(shareableCard(adult, kid, d).ratedAgainst).toBe("U18");
    // The consent rule still decides first: a refused share throws whatever the option.
    const no = cardShareDecision({ age: 11, guardianConsent: false });
    expect(() => shareableCard(card, kid, no, { firstNameOnly: true })).toThrow();
  });
});

describe("swim times", () => {
  it("formats and parses", () => {
    expect(formatSwimTime(31.42)).toBe("31.42");
    expect(formatSwimTime(64.1)).toBe("1:04.10");
    expect(formatSwimTime(59.999)).toBe("1:00.00");
    expect(formatSwimTime(null)).toBe("—");
    expect(parseSwimTime("31.42")).toBe(31.42);
    expect(parseSwimTime("1:04.10")).toBe(64.1);
    expect(parseSwimTime("1:04")).toBe(64);
    expect(parseSwimTime("1:75.00")).toBeNull();
    expect(parseSwimTime("1:4")).toBeNull();
    expect(parseSwimTime("abc")).toBeNull();
    expect(formatSwimDelta(-1.18)).toBe("-1.18");
    expect(formatSwimDelta(0.4)).toBe("+0.40");
  });

  it("finds PBs and improvement", () => {
    expect(isPersonalBest(null, 30)).toBe(true);
    expect(isPersonalBest(30, 30)).toBe(false);
    expect(isPersonalBest(30, 29.99)).toBe(true);
    expect(
      personalBests([{ free50: 32 }, { free50: 31.4 }, { free50: "x" }], ["free50", "fly50"]),
    ).toEqual({
      free50: 31.4,
      fly50: null,
    });
    expect(swimImprovement(32.6, 31.42)).toEqual({ seconds: 1.18, percent: 3.6 });
    expect(swimImprovement(null, 31)).toBeNull();
  });

  it("computes splits and pace", () => {
    expect(lapTimes([15.2, 31.4, 48.3])).toEqual([15.2, 16.2, 16.9]);
    expect(lapTimes([15, 14])).toBeNull();
    expect(swimPace(64, 100, 25)).toBe(16);
    expect(swimPace(64, 0)).toBeNull();
  });
});

describe("belts", () => {
  const order = SPORTS.karate.attributeSet.attributes.find((a) => a.key === "belt")!.options!;

  it("reads progress from the registry's belt order", () => {
    const p = beltProgress(order, "Green", 1, 3);
    expect(p).toMatchObject({
      index: 3,
      of: 8,
      next: "Blue",
      stripes: 1,
      readyToGrade: false,
      isTop: false,
    });
    expect(beltProgress(order, "Black", 5, 3)).toMatchObject({
      isTop: true,
      next: null,
      fraction: 1,
      readyToGrade: false,
    });
    expect(beltProgress(order, "Tartan", 2, 3)).toMatchObject({
      index: -1,
      belt: null,
      next: "White",
      fraction: 0,
    });
    expect(nextBelt(order, "Brown")).toBe("Black");
  });

  it("awards stripes then grades to the next belt", () => {
    expect(awardStripe(order, "Yellow", 2, 3)).toEqual({ belt: "Yellow", stripes: 3 });
    expect(awardStripe(order, "Yellow", 3, 3)).toBeNull();
    expect(passGrading(order, "Yellow", 3, 3)).toEqual({ belt: "Orange", stripes: 0 });
    expect(passGrading(order, "Yellow", 1, 3)).toBe("Needs 2 more stripes before grading");
    expect(passGrading(order, "Black", 3, 3)).toBe("Black is the top belt");
  });
});
