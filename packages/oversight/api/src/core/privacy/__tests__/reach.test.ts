import { describe, expect, it } from "vitest";

import {
  areaInReach,
  areasInReach,
  inReach,
  officesInReach,
  reachGrantOf,
  resolveReach,
  sportInReach,
  type ReachGeography,
  type ReachGrant,
  type WireReach,
} from "../index";

/*
 * Reach by itself, on a small invented geography: two wider areas, each with two smaller ones,
 * and two offices that do not follow the wider areas.
 *
 *   w1 ── a1, a2          office o1: a1, b1
 *   w2 ── b1, b2          office o2: a2, b2
 */

const geography: ReachGeography = {
  areas: [
    { id: "w1", parentId: null },
    { id: "w2", parentId: null },
    { id: "a1", parentId: "w1" },
    { id: "a2", parentId: "w1" },
    { id: "b1", parentId: "w2" },
    { id: "b2", parentId: "w2" },
  ],
  offices: [
    { id: "o1", areaIds: ["a1", "b1"] },
    { id: "o2", areaIds: ["a2", "b2"] },
  ],
};
const grant = (g: Partial<ReachGrant>): ReachGrant => ({
  all: false,
  officeIds: [],
  areaIds: [],
  sports: "all",
  ...g,
});
const ids = (s: ReadonlySet<string>) => [...s].sort();

describe("the areas a grant covers", () => {
  it("is everything when the official sees the whole jurisdiction", () => {
    expect(ids(areasInReach(grant({ all: true }), geography))).toEqual([
      "a1",
      "a2",
      "b1",
      "b2",
      "w1",
      "w2",
    ]);
  });

  it("is the areas of the offices the official works for", () => {
    expect(ids(areasInReach(grant({ officeIds: ["o1"] }), geography))).toEqual(["a1", "b1"]);
    expect(ids(areasInReach(grant({ officeIds: ["o1", "o2"] }), geography))).toEqual([
      "a1",
      "a2",
      "b1",
      "b2",
    ]);
  });

  it("includes everything under an area granted directly, and nothing above it", () => {
    expect(ids(areasInReach(grant({ areaIds: ["w1"] }), geography))).toEqual(["a1", "a2", "w1"]);
    expect(areaInReach(grant({ areaIds: ["a1"] }), geography, "w1")).toBe(false);
  });

  it("adds the two: an office and a direct area", () => {
    expect(ids(areasInReach(grant({ officeIds: ["o1"], areaIds: ["b2"] }), geography))).toEqual([
      "a1",
      "b1",
      "b2",
    ]);
  });

  it("covers nothing for an id the geography does not have, and nothing with no grant", () => {
    expect(ids(areasInReach(grant({ areaIds: ["x9"], officeIds: ["o9"] }), geography))).toEqual([]);
    expect(ids(areasInReach(grant({}), geography))).toEqual([]);
  });
});

describe("a place in reach", () => {
  const o1 = grant({ officeIds: ["o1"] });

  it("is in reach when any one of its areas is", () => {
    expect(inReach(o1, geography, { areaIds: ["a2", "b1"] })).toBe(true);
    expect(inReach(o1, geography, { areaIds: ["a2", "b2"] })).toBe(false);
    expect(inReach(o1, geography, { areaIds: [] })).toBe(false);
  });

  it("is limited to the sports of the grant, when it limits them", () => {
    const swimmer = grant({ all: true, sports: ["swimming"] });
    expect(sportInReach(swimmer, "swimming")).toBe(true);
    expect(sportInReach(swimmer, "football")).toBe(false);
    expect(sportInReach(grant({ sports: "all" }), "football")).toBe(true);
    expect(inReach(swimmer, geography, { areaIds: ["a1"], sports: ["football", "swimming"] })).toBe(
      true,
    );
    expect(inReach(swimmer, geography, { areaIds: ["a1"], sport: "football" })).toBe(false);
    // A place with no sport stands for none: only its area counts.
    expect(inReach(swimmer, geography, { areaIds: ["a1"] })).toBe(true);
  });

  it("is resolved once for a caller that asks many times", () => {
    const r = resolveReach(o1, geography);
    expect(r.covers("a1")).toBe(true);
    expect(r.covers("a2")).toBe(false);
    expect(r.includes({ areaIds: ["b1"] })).toBe(true);
    expect(ids(r.areas)).toEqual(["a1", "b1"]);
  });

  it("lists the offices in reach", () => {
    expect(officesInReach(o1, geography).map((o) => o.id)).toEqual(["o1"]);
    expect(officesInReach(grant({ all: true }), geography).map((o) => o.id)).toEqual(["o1", "o2"]);
  });

  it("takes the sign-in session's wire shape as well: allReach, offices, areas, a sport list or null", () => {
    const wire = (w: Partial<WireReach>): WireReach => ({
      allReach: false,
      officeIds: [],
      areaIds: [],
      sports: null,
      ...w,
    });
    expect(reachGrantOf(wire({ allReach: true }))).toEqual({
      all: true,
      officeIds: [],
      areaIds: [],
      sports: "all",
    });
    expect(reachGrantOf(wire({ officeIds: ["o1"], sports: ["swimming"] }))).toEqual({
      all: false,
      officeIds: ["o1"],
      areaIds: [],
      sports: ["swimming"],
    });
    // A grant already in the session's shape is itself.
    expect(reachGrantOf(o1)).toBe(o1);
    // The same answers either way.
    const fromWire = wire({ officeIds: ["o1"] });
    expect(ids(areasInReach(fromWire, geography))).toEqual(ids(areasInReach(o1, geography)));
    expect(resolveReach(fromWire, geography).covers("a1")).toBe(true);
    expect(resolveReach(fromWire, geography).covers("a2")).toBe(false);
    expect(officesInReach(wire({ allReach: true }), geography)).toHaveLength(2);
    expect(areaInReach(wire({ areaIds: ["w2"] }), geography, "b2")).toBe(true);
    expect(sportInReach(wire({ allReach: true, sports: ["swimming"] }), "football")).toBe(false);
    expect(sportInReach(wire({ allReach: true }), "football")).toBe(true);
    expect(inReach(wire({ officeIds: ["o2"] }), geography, { areaIds: ["a2"] })).toBe(true);
  });
});
