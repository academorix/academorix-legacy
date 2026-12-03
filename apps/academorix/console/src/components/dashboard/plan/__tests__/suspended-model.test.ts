import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { registersToTake, SAFETY_TILES, suspendedView, tilePathsOpen } from "../suspended-model";

describe("suspended academy views (ACA-3186)", () => {
  it("shows the suspended home on the console home only", () => {
    assert.equal(suspendedView("/"), "home");
    assert.equal(suspendedView("/finance/invoices"), "paused");
  });

  it("opens the safety screens, closes safety settings and pauses the rest", () => {
    assert.equal(suspendedView("/attendance/registers"), "safety");
    assert.equal(suspendedView("/front-desk"), "safety");
    assert.equal(suspendedView("/front-desk/visitors"), "safety");
    assert.equal(suspendedView("/health/emergency/emb_1"), "safety");
    assert.equal(suspendedView("/health/pickup"), "safety-settings");
    assert.equal(suspendedView("/front-desk/visitors/day-pass"), "paused");
    assert.equal(suspendedView("/settings/billing"), "paused");
    assert.equal(suspendedView("/people"), "paused");
  });

  it("never sends a tile to a paused page", () => {
    assert.equal(SAFETY_TILES.length, 8);
    assert.equal(tilePathsOpen(), true);
  });

  it("counts the registers the server says can still be taken", () => {
    assert.equal(registersToTake(undefined), 0);
    assert.equal(registersToTake([{ canTake: true }, { canTake: false }, { canTake: true }]), 2);
  });
});
