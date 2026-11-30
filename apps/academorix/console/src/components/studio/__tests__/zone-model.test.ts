import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { playerMoments, stepMoment } from "../moment-model";
import { formatBallStarter, parseBallStarter, slotInZone, zoneOccupants } from "../zone-model";

const zone = { id: "z1", shape: "rect", x: 0, y: 0, w: 10, h: 10 } as const;

describe("zones", () => {
  it("lists who stands in a zone", () => {
    const pos = new Map([
      ["a", { x: 5, y: 5 }],
      ["b", { x: 50, y: 5 }],
    ]);
    assert.deepEqual(zoneOccupants([zone], ["a", "b"], pos), { z1: ["a"] });
  });
  it("places players inside the zone", () => {
    const p = slotInZone(zone, 0, 1);
    assert.deepEqual(p, { x: 5, y: 5 });
  });
  it("round-trips the ball starter", () => {
    const note = formatBallStarter({ tokenId: "t3", cue: "on the whistle" });
    assert.deepEqual(parseBallStarter(note), { tokenId: "t3", cue: "on the whistle" });
    assert.equal(parseBallStarter("a plain note"), null);
    assert.equal(formatBallStarter(null), null);
  });
});

describe("moments", () => {
  const k = [
    new Map([["a", { x: 0, y: 0 }]]),
    new Map([["a", { x: 0, y: 0 }]]),
    new Map([["a", { x: 9, y: 0 }]]),
  ];
  it("finds the steps a player acts", () => {
    const m = playerMoments({
      tokenId: "a",
      keyframes: k,
      arrows: [{ fromTokenId: "a", appearsAt: 1 }],
      startsBall: true,
    });
    assert.deepEqual(m, [
      { frame: 0, reason: "starts" },
      { frame: 1, reason: "arrow" },
      { frame: 2, reason: "moves" },
    ]);
    assert.equal(stepMoment(m, 2, 1)!.frame, 0);
    assert.equal(stepMoment(m, 1, -1)!.frame, 0);
  });
});
