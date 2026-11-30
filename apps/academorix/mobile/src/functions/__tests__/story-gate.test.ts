import { describe, expect, it } from "vitest";

import { createStoryGate, SESSION_BREAK_MS } from "../story-gate.function";

describe("story gate", () => {
  it("allows one auto story per foreground session", () => {
    const g = createStoryGate();
    expect(g.canPlay(1_000)).toBe(true);
    g.markPlayed(1_000);
    expect(g.canPlay(1_000 + 10 * 60_000)).toBe(false);
  });
  it("opens again after a long time in the background", () => {
    const g = createStoryGate();
    g.markPlayed(0);
    g.background(1_000);
    g.foreground(1_000 + 60_000);
    expect(g.canPlay(10 * 60_000)).toBe(false);
    g.background(2_000_000);
    g.foreground(2_000_000 + SESSION_BREAK_MS);
    expect(g.canPlay(2_000_000 + SESSION_BREAK_MS)).toBe(true);
  });
  it("starts clean for the next person", () => {
    const g = createStoryGate();
    g.markPlayed(5);
    g.reset();
    expect(g.canPlay(6)).toBe(true);
  });
});
