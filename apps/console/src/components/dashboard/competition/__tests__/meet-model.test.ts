import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FixtureDetail } from "@academorix/api";

import {
  eventDistance,
  galaSwimsToSave,
  pacePer25,
  readSwim,
  resultSnapshot,
  summariseMeet,
} from "../meet-model";

describe("readSwim", () => {
  it("reads times, with a comma or a dot", () => {
    assert.deepEqual(readSwim("31.42"), { kind: "time", seconds: 31.42 });
    assert.deepEqual(readSwim("1:04,10"), { kind: "time", seconds: 64.1 });
  });
  it("reads blank, DQ words and nonsense", () => {
    assert.equal(readSwim("  ").kind, "empty");
    assert.equal(readSwim("dq").kind, "dq");
    assert.equal(readSwim("DNF").kind, "dq");
    assert.equal(readSwim("1:75.00").kind, "invalid");
    assert.equal(readSwim("0").kind, "invalid");
    assert.equal(readSwim("abc").kind, "invalid");
  });
});

describe("galaSwimsToSave", () => {
  const f = {
    swims: [
      { eventKey: "50_free", entryId: "other", athleteId: null, swimmerName: "Rival", timeS: 30 },
    ],
    roster: [{ athleteId: "ath_1", name: "Sara", jersey: null }],
  } as never;
  it("keeps the other clubs' swims and replaces ours", () => {
    const out = galaSwimsToSave(f, "ours" as never, {
      "50_free:ath_1": "31.5",
      "50_back:ath_1": "DQ",
    });
    assert.ok("swims" in out);
    if ("swims" in out) {
      assert.equal(out.swims.length, 3);
      assert.equal(out.swims.find((s) => s.eventKey === "50_back")?.timeS, null);
      assert.equal(
        out.swims.find((s) => s.swimmerName === "Sara" && s.eventKey === "50_free")?.timeS,
        31.5,
      );
    }
  });
  it("stops on an unreadable cell and names the swimmer", () => {
    const out = galaSwimsToSave(f, "ours" as never, { "50_free:ath_1": "x" });
    assert.deepEqual(out, { invalid: { raw: "x", name: "Sara" } });
  });
});

describe("pace and distance", () => {
  it("reads the distance from the event key", () => {
    assert.equal(eventDistance("50_free"), 50);
    assert.equal(eventDistance("relay"), null);
  });
  it("works pace per 25 m", () => {
    assert.equal(pacePer25("50_free", 30), 15);
    assert.equal(pacePer25("relay", 30), null);
  });
});

describe("resultSnapshot", () => {
  it("ignores blank cells and key order", () => {
    const base = { home: "", away: "", dHome: "", dAway: "", setRows: [], scorers: {} };
    assert.equal(
      resultSnapshot({ ...base, swims: { b: "1", a: "2", c: " " } }),
      resultSnapshot({ ...base, swims: { a: "2", b: "1" } }),
    );
  });
});

describe("summariseMeet", () => {
  it("counts entries, placings and the winner per event", () => {
    const swims = [
      { eventKey: "a", swimmerName: "Zed", athleteId: "x", place: 1, formatted: "30.1", pb: true },
      {
        eventKey: "a",
        swimmerName: "Yan",
        athleteId: null,
        place: 2,
        formatted: "31.0",
        pb: false,
      },
      {
        eventKey: "a",
        swimmerName: "Wil",
        athleteId: null,
        place: null,
        formatted: "DQ",
        pb: false,
      },
    ] as unknown as FixtureDetail["swims"];
    const out = summariseMeet(
      [
        { key: "a", label: "A" },
        { key: "b", label: "B" },
      ],
      swims,
    );
    assert.equal(out[0]!.entered, 3);
    assert.equal(out[0]!.placed, 2);
    assert.equal(out[0]!.winner?.name, "Zed");
    assert.equal(out[0]!.pbs, 1);
    assert.equal(out[1]!.winner, null);
  });
});
