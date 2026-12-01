import { describe, expect, it } from "vitest";

import { checkVenue, type CheckResult } from "../../planning/checks";
import type { VenueModel } from "../model";
import { checkPins, issuePins, type PinnableIssue } from "../pins";
import { alAinFootball } from "../../samples/index";

const model = {
  spaces: [
    { id: "a", name: "Pitch", kind: "football", rect: [10, 20, 60, 40], level: null },
    { id: "b", name: "Hall", kind: "studio", rect: [0, 0, 10, 8], level: 1 },
  ],
} as unknown as VenueModel;

const r = (over: Partial<CheckResult>): CheckResult => ({
  topic: "size",
  level: "fail",
  spaceId: "a",
  message: "too small",
  ...over,
});

describe("checkPins", () => {
  it("pins a fail and a warn at the middle of their space, with the level", () => {
    const pins = checkPins(model, [
      r({}),
      r({ topic: "overlap", level: "warn", spaceId: "b", message: "overlaps" }),
    ]);
    expect(pins).toEqual([
      expect.objectContaining({
        id: "check:size:a",
        level: "fail",
        x: 40,
        y: 40,
        levelIndex: null,
        source: "check",
      }),
      expect.objectContaining({ id: "check:overlap:b", level: "warn", x: 5, y: 4, levelIndex: 1 }),
    ]);
  });

  it("never pins a pass or an info, a whole-venue result, or a space the model lacks", () => {
    expect(
      checkPins(model, [
        r({ level: "pass" }),
        r({ level: "info" }),
        r({ spaceId: null }),
        r({ spaceId: "gone" }),
      ]),
    ).toEqual([]);
  });

  it("two results of one topic on one space make one pin, the worse level", () => {
    const pins = checkPins(model, [
      r({ level: "warn", message: "first" }),
      r({ level: "fail", message: "second" }),
    ]);
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({ level: "fail", message: "first" });
  });

  it("orders fails first, then by space and topic, the same every time", () => {
    const input = [
      r({ level: "warn", spaceId: "b", topic: "link" }),
      r({ level: "fail", spaceId: "b", topic: "size" }),
      r({ level: "warn", spaceId: "a", topic: "bounds" }),
    ];
    const a = checkPins(model, input).map((p) => p.id);
    expect(a).toEqual(["check:size:b", "check:bounds:a", "check:link:b"]);
    expect(checkPins(model, [...input].reverse()).map((p) => p.id)).toEqual(a);
  });

  it("has no field that could hold a person", () => {
    const [p] = checkPins(model, [r({})]);
    expect(Object.keys(p!).sort()).toEqual(
      ["id", "levelIndex", "level", "message", "source", "spaceId", "topic", "x", "y"].sort(),
    );
  });

  it("pins exactly the doubtful checks of a real sample venue (distinct topic and space)", () => {
    const [a, b, ...rest] = alAinFootball.spaces;
    const broken = {
      ...alAinFootball,
      // the first space sits on top of the second: an overlap, and a space outside its plot is one more
      spaces: [{ ...a!, rect: [...b!.rect] as [number, number, number, number] }, b!, ...rest],
    } as VenueModel;
    const results = checkVenue(broken, null);
    const doubtful = results.filter(
      (x) => (x.level === "warn" || x.level === "fail") && x.spaceId !== null,
    );
    const distinct = new Set(doubtful.map((x) => `${x.topic}:${x.spaceId}`));
    const pins = checkPins(broken, results);
    expect(pins.length).toBe(distinct.size);
    expect(pins.length).toBeGreaterThan(0);
    for (const p of pins) expect(["warn", "fail"]).toContain(p.level);
  });
});

const issue = (over: Partial<PinnableIssue>): PinnableIssue => ({
  id: "i1",
  spaceId: null,
  x: 4,
  y: 9,
  levelIndex: null,
  kind: "damage",
  status: "open",
  ...over,
});

describe("issuePins", () => {
  it("pins open and in-progress issues at their own point, never a resolved one", () => {
    const pins = issuePins([
      issue({ id: "a" }),
      issue({ id: "b", status: "in_progress", spaceId: "s1", levelIndex: 2 }),
      issue({ id: "c", status: "resolved" }),
    ]);
    expect(pins.map((p) => p.id)).toEqual(["issue:a", "issue:b"]);
    expect(pins[1]).toMatchObject({
      source: "issue",
      topic: "issue",
      x: 4,
      y: 9,
      spaceId: "s1",
      levelIndex: 2,
    });
  });

  it("an open safety issue is a fail, every other one a warn; fails come first", () => {
    const pins = issuePins([
      issue({ id: "a", kind: "cleaning" }),
      issue({ id: "b", kind: "safety" }),
      issue({ id: "c", kind: "safety", status: "in_progress" }),
    ]);
    expect(pins.map((p) => [p.id, p.level])).toEqual([
      ["issue:b", "fail"],
      ["issue:a", "warn"],
      ["issue:c", "warn"],
    ]);
  });

  it("carries the kind word and no note, reporter or person; a point that is not a number gets no pin", () => {
    const [p] = issuePins([issue({})]);
    expect(p!.message).toBe("damage");
    expect(Object.keys(p!).sort()).toEqual(
      ["id", "level", "levelIndex", "message", "source", "spaceId", "topic", "x", "y"].sort(),
    );
    expect(issuePins([issue({ x: Number.NaN })])).toEqual([]);
  });
});
