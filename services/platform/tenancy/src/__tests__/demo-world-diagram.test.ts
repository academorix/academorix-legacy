import { parseBoardContent, positionsAt, surface } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { rondoDiagram } from "../database/seeders/demo-world-diagram.seeder";

/*
 * The demo world's drill diagram (block "studio diagram"): a board studio accepts, with steps
 * the drill library's preview can play (the console e2e "library preview playback" relies on it).
 */
describe("demo world rondo diagram", () => {
  const content = rondoDiagram();

  it("is a valid board (studio validates every save with parseBoardContent)", () => {
    expect(() => parseBoardContent(content)).not.toThrow();
  });

  it("has two steps that move players on the pitch", () => {
    expect(content.frames).toHaveLength(2);
    const field = surface(content.surfaceId!).field;
    const tokens = new Set(content.tokens.map((t) => t.id));
    for (const f of content.frames) {
      expect(Object.keys(f.positions).length).toBeGreaterThan(0);
      for (const [id, p] of Object.entries(f.positions)) {
        expect(tokens.has(id)).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(field.x);
        expect(p.x).toBeLessThanOrEqual(field.x + field.w);
      }
    }
    const start = positionsAt(content, 0).positions;
    const end = positionsAt(content, 3000).positions;
    const moved = content.tokens.filter((t) => start.get(t.id)?.x !== end.get(t.id)?.x);
    expect(moved.length).toBe(3);
  });
});
