import { describe, expect, it } from "vitest";
import { KINDS } from "#core/model/kinds";
import {
  RULE_SETS,
  RUN_OFFS,
  SET_IN_YOUR_RULE_SET,
  ruleFor,
  ruleSetFrom,
  runOffFor,
} from "../rules";

describe("rule sets (P2)", () => {
  it("holds exactly the figures of the brief, each with a source and the date read", () => {
    expect(ruleFor("padel")).toEqual({
      w: 20,
      d: 10,
      source: "International Padel Federation",
      readOn: "2026-11-16",
      note: expect.stringContaining("20 x 10"),
    });
    expect(ruleFor("basketball")).toMatchObject({ w: 32, d: 19, source: "FIBA" });
    expect(ruleFor("tennis")).toMatchObject({ w: 34.75, d: 17.07, source: "ITF" });
    expect(ruleFor("futsal")).toMatchObject({ w: 25, d: 16, source: "FIFA futsal laws" });
    expect(ruleFor("pool-hall")).toMatchObject({ w: 25, d: 0, source: "World Aquatics" });
    for (const set of RULE_SETS) expect(set.readOn).toBe("2026-11-16");
  });

  it("agrees with the figures already on the kinds", () => {
    for (const key of ["padel", "basketball", "tennis", "pool-hall"]) {
      const kind = KINDS[key]?.rule;
      const rule = ruleFor(key);
      expect(rule?.w).toBe(kind?.w);
      expect(rule?.d).toBe(kind?.d);
      expect(rule?.source).toBe(kind?.source);
    }
  });

  it("returns null for a kind with no figure, so a caller says Set in your rule set", () => {
    expect(ruleFor("football")).toBeNull();
    expect(ruleFor("mat-hall")).toBeNull();
    expect(ruleFor("not-a-kind")).toBeNull();
    expect(ruleFor("__proto__")).toBeNull();
    expect(ruleFor("toString")).toBeNull();
    expect(SET_IN_YOUR_RULE_SET).toBe("Set in your rule set");
  });

  it("gives football kinds the sample 3 m run-off and no other kind one", () => {
    expect(runOffFor("football")?.m).toBe(3);
    expect(runOffFor("futsal")?.m).toBe(3);
    expect(runOffFor("padel")).toBeNull();
    expect(runOffFor("constructor")).toBeNull();
    expect(Object.keys(RUN_OFFS).sort()).toEqual(["football", "futsal"]);
  });

  it("uses a loaded set in place of the sample", () => {
    const loaded = ruleSetFrom({
      source: "National federation",
      readOn: "2027-01-05",
      sizes: { football: { w: 55, d: 36, note: "youth format" } },
    });
    expect(loaded).not.toBeNull();
    expect(ruleFor("football", [loaded as NonNullable<typeof loaded>])).toEqual({
      w: 55,
      d: 36,
      source: "National federation",
      readOn: "2027-01-05",
      note: "youth format",
    });
  });
});

describe("ruleSetFrom (the loader seam)", () => {
  const good = {
    source: "  International Padel Federation ",
    readOn: "2026-11-16",
    sizes: { padel: { w: 20, d: 10, note: "court" }, "pool-hall": { w: 25, d: 0, note: "pool" } },
  };

  it("accepts a well-formed set and returns a clean copy", () => {
    const out = ruleSetFrom(good);
    expect(out).toEqual({
      source: "International Padel Federation",
      readOn: "2026-11-16",
      sizes: good.sizes,
    });
    expect(out?.sizes).not.toBe(good.sizes);
  });

  it("round-trips the sample sets", () => {
    for (const set of RULE_SETS) expect(ruleSetFrom(JSON.parse(JSON.stringify(set)))).toEqual(set);
  });

  it.each([
    ["null", null],
    ["a string", "padel"],
    ["an array", []],
    ["no source", { ...good, source: undefined }],
    ["a blank source", { ...good, source: "  " }],
    ["a number as source", { ...good, source: 4 }],
    ["no date", { ...good, readOn: undefined }],
    ["a date in words", { ...good, readOn: "16 Nov 2026" }],
    ["a date that does not exist", { ...good, readOn: "2026-02-30" }],
    ["no sizes", { ...good, sizes: undefined }],
    ["empty sizes", { ...good, sizes: {} }],
    ["sizes as an array", { ...good, sizes: [] }],
    ["a size that is not an object", { ...good, sizes: { padel: 20 } }],
    ["a text width", { ...good, sizes: { padel: { w: "20", d: 10, note: "x" } } }],
    ["a missing depth", { ...good, sizes: { padel: { w: 20, note: "x" } } }],
    ["a negative depth", { ...good, sizes: { padel: { w: 20, d: -1, note: "x" } } }],
    ["a zero length", { ...good, sizes: { padel: { w: 0, d: 10, note: "x" } } }],
    ["an infinite length", { ...good, sizes: { padel: { w: Infinity, d: 10, note: "x" } } }],
    ["not a number", { ...good, sizes: { padel: { w: NaN, d: 10, note: "x" } } }],
    ["a missing note", { ...good, sizes: { padel: { w: 20, d: 10 } } }],
    [
      "a poisoned key",
      JSON.parse(
        '{"source":"x","readOn":"2026-11-16","sizes":{"__proto__":{"w":1,"d":1,"note":""}}}',
      ),
    ],
  ])("returns null for %s", (_label, raw) => {
    expect(ruleSetFrom(raw)).toBeNull();
  });
});
