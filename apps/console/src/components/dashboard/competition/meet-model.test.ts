import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FixtureDetail } from "@academorix/api";

import { summariseMeet } from "./meet-model";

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
