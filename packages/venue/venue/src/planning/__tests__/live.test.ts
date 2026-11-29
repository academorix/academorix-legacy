import { describe, expect, expectTypeOf, it } from "vitest";

import { liveLabel, lightsOnSet, type VenueLive, type VenueLiveSpace } from "../live";

const live: VenueLive = {
  at: "2026-11-16T17:00:00+04:00",
  spaces: {
    "pitch-1": {
      status: "live",
      programmeColor: "#2dd4bf",
      line: "U12 Girls  training",
      count: { in: 13, expected: 14 },
    },
    "pitch-2": { status: "next", line: "18:00 U10 Boys", count: { in: 0, expected: 12 } },
    "hall-1": { status: "hired", line: "Birthday party for Sara" },
    "court-1": { status: "clash" },
    pool: { status: "closed", line: "Maintenance" },
    "padel-1": { status: "free" },
  },
  lightsOn: ["pitch-1", "pitch-2"],
};

describe("liveLabel: keys for the console's catalogue, never English text (L1)", () => {
  it("a space on now says live with its group and the count of who is in", () => {
    expect(liveLabel("pitch-1", live)).toEqual({
      word: "live",
      line: "U12 Girls training",
      count: { in: 13, expected: 14 },
    });
  });
  it("a space on next says next with its line", () => {
    expect(liveLabel(live.spaces["pitch-2"], live)).toEqual({
      word: "next",
      line: "18:00 U10 Boys",
      count: { in: 0, expected: 12 },
    });
  });
  it("a hire shows no line (it could name the hirer), a clash and a closure only their word", () => {
    expect(liveLabel("hall-1", live)).toEqual({ word: "hired", line: null, count: null });
    expect(liveLabel("court-1", live)).toEqual({ word: "clash", line: null, count: null });
    expect(liveLabel("pool", live)).toEqual({ word: "closed", line: null, count: null });
  });
  it("a space with no row, or a free one, is free", () => {
    expect(liveLabel("nowhere", live).word).toBe("free");
    expect(liveLabel("padel-1", live).word).toBe("free");
    expect(liveLabel(undefined).word).toBe("free");
    expect(liveLabel("pitch-1", null).word).toBe("free");
  });
  it("a long line is cut to one short line and counts stay whole numbers", () => {
    const l = liveLabel({
      status: "live",
      line: "x".repeat(200),
      count: { in: -3, expected: 7.9 },
    });
    expect(l.line!.length).toBe(48);
    expect(l.count).toEqual({ in: 0, expected: 7 });
  });
  it("a label only ever says the wire's own words: its status, its line (tidied) and its counts", () => {
    const wire = {
      ...live,
      spaces: {
        ...live.spaces,
        held: { status: "live", line: "Held" },
        generic: { status: "next", line: "Session", count: { in: 2, expected: 9 } },
        // a line that would hold a person on a hire, a clash or a closure never shows
        hirer: { status: "hired", line: "Jane Hirer jane@example.com" },
        clash: { status: "clash", line: "Jane's party" },
      },
    } as VenueLive;
    for (const [id, row] of Object.entries(wire.spaces)) {
      const l = liveLabel(id, wire);
      expect(l.word).toBe(row.status);
      const tidy = (row.line ?? "").replace(/\s+/g, " ").trim();
      const shows = row.status === "live" || row.status === "next";
      expect(l.line).toBe(shows ? tidy || null : null);
      expect(l.count).toEqual(shows && row.count ? row.count : null);
      expect(Object.keys(l).sort()).toEqual(["count", "line", "word"]);
    }
    expect(liveLabel("held", wire).line).toBe("Held");
    expect(liveLabel("generic", wire)).toEqual({
      word: "next",
      line: "Session",
      count: { in: 2, expected: 9 },
    });
    expect(JSON.stringify(liveLabel("hirer", wire))).not.toMatch(/Jane|example/);
    expect(JSON.stringify(liveLabel("clash", wire))).not.toMatch(/Jane/);
  });
  it("the words are keys, not sentences", () => {
    for (const row of Object.values(live.spaces))
      expect(liveLabel(row).word).toMatch(/^(live|next|hired|clash|free|closed)$/);
  });
});

describe("the live state holds no person (L2)", () => {
  it("has no field that could hold one", () => {
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object")
        for (const [k, x] of Object.entries(v)) {
          keys.add(k);
          walk(x);
        }
    };
    walk(live);
    for (const k of keys)
      expect(k).not.toMatch(/coach|athlete|person|user|email|phone|guardian|child|member|name/i);
  });
  it("types: a row is a status, a colour, a line and counts", () => {
    expectTypeOf<keyof VenueLiveSpace>().toEqualTypeOf<
      "status" | "programmeColor" | "line" | "count"
    >();
    expectTypeOf<VenueLive["lightsOn"]>().toEqualTypeOf<string[]>();
  });
  it("lights on are a set of space ids", () => {
    expect([...lightsOnSet(live)]).toEqual(["pitch-1", "pitch-2"]);
    expect(lightsOnSet(null).size).toBe(0);
  });
});
