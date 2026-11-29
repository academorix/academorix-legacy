import { describe, expect, it } from "vitest";
import { openingKit, type KitItem } from "../kit";
import type { PlanOption } from "../types";

const clubhouse = { kind: "reception", name: "Clubhouse", w: 12, d: 10 };
const pitch60 = { kind: "football", name: "Pitch 60 x 40", w: 60, d: 40, parts: 2 };
const pitch40 = { kind: "futsal", name: "Pitch 40 x 20", w: 40, d: 20 };
const padel = (n: number) => ({ kind: "padel", name: `Padel ${n}`, w: 20, d: 10 });

const A: PlanOption = { key: "A", label: "Football first", spaces: [pitch60, pitch40, clubhouse] };
const B: PlanOption = {
  key: "B",
  label: "Mixed",
  spaces: [pitch60, padel(1), padel(2), clubhouse],
};
const C: PlanOption = {
  key: "C",
  label: "Courts",
  spaces: [
    { ...pitch40, name: "Pitch 1" },
    { ...pitch40, name: "Pitch 2" },
    padel(1),
    padel(2),
    padel(3),
    clubhouse,
  ],
};

const qty = (kit: KitItem[], item: string) => kit.find((k) => k.item === item)?.quantity ?? 0;
const find = (kit: KitItem[], item: string) => kit.find((k) => k.item === item);
const summary = (kit: KitItem[]) => kit.map((k) => [k.item, k.quantity, k.suppliedBy] as const);

describe("opening kit, option B (the brief's list)", () => {
  const kit = openingKit(B);

  it("equals the brief item for item", () => {
    expect(summary(kit)).toEqual([
      ["Check-in station", 1, "academorix"],
      ["Front-desk tablet with card reader", 1, "academorix"],
      ["Gate reader", 2, "academorix"],
      ["Wall screen", 1, "academorix"],
      ["Defibrillator", 1, "partner"],
      ["First-aid kit", 2, "partner"],
      ["Floodlight mast", 4, "partner"],
      ["Court lights", 2, "partner"],
      ["Sign, gate", 1, "partner"],
      ["Sign, pickup zone", 1, "partner"],
      ["Sign, first-aid point", 2, "partner"],
    ]);
  });

  it("puts each item where the brief says", () => {
    expect(find(kit, "Check-in station")?.places).toEqual(["gate"]);
    expect(find(kit, "Gate reader")?.places).toEqual(["gate"]);
    expect(find(kit, "Wall screen")?.places).toEqual(["clubhouse"]);
    expect(find(kit, "First-aid kit")?.places).toEqual(["clubhouse", "pitch side, Pitch 60 x 40"]);
    expect(find(kit, "Floodlight mast")?.places).toEqual(["Pitch 60 x 40"]);
    expect(find(kit, "Court lights")?.places).toEqual(["Padel 1", "Padel 2"]);
  });

  it("has Academorix supply and set up the first four and partners the rest", () => {
    expect(kit.filter((k) => k.suppliedBy === "academorix").map((k) => k.item)).toEqual([
      "Check-in station",
      "Front-desk tablet with card reader",
      "Gate reader",
      "Wall screen",
    ]);
    expect(kit.slice(0, 4).every((k) => k.suppliedBy === "academorix")).toBe(true);
    expect(kit.slice(4).every((k) => k.suppliedBy === "partner")).toBe(true);
  });

  it("carries quantities only, no price field", () => {
    for (const k of kit) {
      expect(Object.keys(k).sort()).toEqual(["item", "places", "quantity", "suppliedBy"]);
      expect(Number.isInteger(k.quantity)).toBe(true);
    }
  });
});

describe("opening kit, options A and C by the documented rules", () => {
  it("A: three first-aid points (clubhouse and each pitch) and masts of both pitches (4 + 2)", () => {
    const kit = openingKit(A);
    expect(qty(kit, "First-aid kit")).toBe(3);
    expect(qty(kit, "Sign, first-aid point")).toBe(3);
    expect(qty(kit, "Floodlight mast")).toBe(6);
    expect(find(kit, "Court lights")).toBeUndefined();
    expect(qty(kit, "Defibrillator")).toBe(1);
  });

  it("C: three first-aid points, 2 + 2 masts and court lights on all three padel courts", () => {
    const kit = openingKit(C);
    expect(qty(kit, "First-aid kit")).toBe(3);
    expect(qty(kit, "Floodlight mast")).toBe(4);
    expect(qty(kit, "Court lights")).toBe(3);
    expect(find(kit, "Court lights")?.places).toEqual(["Padel 1", "Padel 2", "Padel 3"]);
  });

  it("counts a split pitch once for first aid", () => {
    expect(qty(openingKit(B), "First-aid kit")).toBe(2);
    const unsplit = openingKit({ ...B, spaces: [{ ...pitch60, parts: 1 }, clubhouse] });
    expect(qty(unsplit, "First-aid kit")).toBe(2);
  });

  it("is the same for every option on the venue-wide items", () => {
    for (const o of [A, B, C]) {
      const kit = openingKit(o);
      expect(qty(kit, "Check-in station")).toBe(1);
      expect(qty(kit, "Gate reader")).toBe(2);
      expect(qty(kit, "Sign, gate")).toBe(1);
      expect(qty(kit, "Sign, pickup zone")).toBe(1);
    }
  });
});

describe("opening kit, edge cases", () => {
  it("with no clubhouse: no tablet, no wall screen, no clubhouse first-aid kit, defibrillator at the venue", () => {
    const kit = openingKit({ key: "X", label: "No clubhouse", spaces: [pitch60, padel(1)] });
    expect(find(kit, "Front-desk tablet with card reader")).toBeUndefined();
    expect(find(kit, "Wall screen")).toBeUndefined();
    expect(find(kit, "First-aid kit")?.places).toEqual(["pitch side, Pitch 60 x 40"]);
    expect(qty(kit, "First-aid kit")).toBe(1);
    expect(find(kit, "Defibrillator")?.places).toEqual(["venue"]);
    expect(qty(kit, "Check-in station")).toBe(1);
  });

  it("with courts only: one court-side first-aid kit", () => {
    const kit = openingKit({ key: "X", label: "Courts", spaces: [padel(1), padel(2), clubhouse] });
    expect(find(kit, "First-aid kit")?.places).toEqual(["clubhouse", "court side"]);
    expect(find(kit, "Floodlight mast")).toBeUndefined();
    expect(qty(kit, "Court lights")).toBe(2);
  });

  it("with no spaces at all: the gate kit and signs only", () => {
    const kit = openingKit({ key: "X", label: "Empty", spaces: [] });
    expect(kit.map((k) => k.item)).toEqual([
      "Check-in station",
      "Gate reader",
      "Defibrillator",
      "Sign, gate",
      "Sign, pickup zone",
    ]);
  });

  it("does not count indoor rooms or zones as pitches or courts", () => {
    const kit = openingKit({
      key: "X",
      label: "Rooms",
      spaces: [clubhouse, { kind: "pickup", name: "Pickup zone", w: 10, d: 5 }],
    });
    expect(find(kit, "First-aid kit")?.places).toEqual(["clubhouse"]);
    expect(find(kit, "Floodlight mast")).toBeUndefined();
  });

  it("adds extras, merging the same item and supplier", () => {
    const kit = openingKit(B, [
      { item: "Gate reader", quantity: 1, suppliedBy: "academorix", places: ["car park"] },
      { item: "Bench", quantity: 6, suppliedBy: "partner", places: ["Padel 1"] },
      { item: "First-aid kit", quantity: 1, suppliedBy: "academorix", places: [] },
    ]);
    expect(qty(kit, "Gate reader")).toBe(3);
    expect(find(kit, "Gate reader")?.places).toEqual(["gate", "car park"]);
    expect(qty(kit, "Bench")).toBe(6);
    // same item from another supplier stays its own row
    expect(kit.filter((k) => k.item === "First-aid kit")).toHaveLength(2);
  });

  it("does not change the extras it was given or share their place lists", () => {
    const extra: KitItem = { item: "Bench", quantity: 2, suppliedBy: "partner", places: ["gate"] };
    const kit = openingKit(B, [extra]);
    kit.find((k) => k.item === "Bench")?.places.push("x");
    expect(extra.places).toEqual(["gate"]);
  });

  it("refuses an extra without a whole positive quantity", () => {
    for (const quantity of [0, -1, 1.5]) {
      expect(() =>
        openingKit(B, [{ item: "Bench", quantity, suppliedBy: "partner", places: [] }]),
      ).toThrow(RangeError);
    }
  });

  it("gives the same answer when called twice (no shared state)", () => {
    expect(openingKit(B)).toEqual(openingKit(B));
  });
});
