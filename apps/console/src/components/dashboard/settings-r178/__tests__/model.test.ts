import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildTimeline, currentFirst, isPlaceable, splitPlaced } from "../model.ts";

describe("branches on the map", () => {
  it("never places a branch without usable coordinates", () => {
    assert.equal(isPlaceable(null), false);
    assert.equal(isPlaceable(undefined), false);
    assert.equal(isPlaceable({ lat: 0, lng: 0 }), false);
    assert.equal(isPlaceable({ lat: 95, lng: 10 }), false);
    assert.equal(isPlaceable({ lat: Number.NaN, lng: 10 }), false);
    assert.equal(isPlaceable({ lat: 25.2, lng: 55.27 }), true);
  });
  it("splits and keeps order", () => {
    const r = splitPlaced([
      { n: "a", location: { lat: 25, lng: 55 } },
      { n: "b", location: null },
      { n: "c" },
      { n: "d", location: { lat: 24, lng: 54 } },
    ]);
    assert.deepEqual(
      r.placed.map((b) => b.n),
      ["a", "d"],
    );
    assert.deepEqual(
      r.unplaced.map((b) => b.n),
      ["b", "c"],
    );
  });
});

describe("season timeline", () => {
  const s = (id: string, startsOn: string, endsOn: string) => ({
    id,
    name: id,
    status: "active",
    startsOn,
    endsOn,
  });
  it("is null with nothing to draw", () => {
    assert.equal(buildTimeline([], "2026-01-01"), null);
    assert.equal(buildTimeline([s("x", "bad", "2026-01-01")], "2026-01-01"), null);
  });
  it("lays bars on one axis in date order", () => {
    const t = buildTimeline(
      [s("b", "2026-07-01", "2026-12-31"), s("a", "2026-01-01", "2026-06-30")],
      "2026-07-01",
    )!;
    assert.deepEqual(
      t.bars.map((b) => b.id),
      ["a", "b"],
    );
    assert.equal(t.bars[0]!.start, 0);
    assert.ok(Math.abs(t.bars[0]!.start + t.bars[0]!.width - t.bars[1]!.start) < 0.01);
    assert.ok(Math.abs(t.bars[1]!.start + t.bars[1]!.width - 100) < 0.01);
    assert.ok(t.today !== null && Math.abs(t.today - t.bars[1]!.start) < 0.01);
  });
  it("hides today outside the range and draws a reversed season as one day", () => {
    const t = buildTimeline([s("a", "2026-03-10", "2026-03-01")], "2027-01-01")!;
    assert.equal(t.today, null);
    assert.ok(t.bars[0]!.width > 0);
  });
});

describe("sessions order", () => {
  it("puts this device first, then newest", () => {
    const r = currentFirst([
      { id: 1, lastActiveAt: "2026-11-01T00:00:00Z", createdAt: "2026-10-01T00:00:00Z" },
      { id: 2, lastActiveAt: null, createdAt: "2026-11-10T00:00:00Z" },
      {
        id: 3,
        current: true,
        lastActiveAt: "2026-09-01T00:00:00Z",
        createdAt: "2026-09-01T00:00:00Z",
      },
    ]);
    assert.deepEqual(
      r.map((x) => x.id),
      [3, 2, 1],
    );
  });
});
