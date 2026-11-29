import { describe, expect, it } from "vitest";

import { insidePose } from "../camera";

const hall = {
  min: [10, 0, 20] as [number, number, number],
  max: [40, 6, 45] as [number, number, number],
};

describe("insidePose (G3, inside a space)", () => {
  it("stands inside the space at eye height and looks across it", () => {
    for (const az of [0, 45, 90, 150, 200, 270, -30]) {
      const { pos, target } = insidePose(hall, az);
      expect(pos[0]).toBeGreaterThan(hall.min[0]);
      expect(pos[0]).toBeLessThan(hall.max[0]);
      expect(pos[2]).toBeGreaterThan(hall.min[2]);
      expect(pos[2]).toBeLessThan(hall.max[2]);
      expect(pos[1]).toBeCloseTo(1.7, 5);
      expect(target[1]).toBeLessThan(pos[1]);
      // the target is on the other side of the centre from the camera
      const [cx, cz] = [25, 32.5] as const;
      expect((pos[0] - cx) * (target[0] - cx) + (pos[2] - cz) * (target[2] - cz)).toBeLessThan(0);
    }
  });

  it("takes its side from the azimuth: 0 is the plan's down side (larger z)", () => {
    expect(insidePose(hall, 0).pos[2]).toBeGreaterThan(32.5);
    expect(insidePose(hall, 180).pos[2]).toBeLessThan(32.5);
    expect(insidePose(hall, 90).pos[0]).toBeGreaterThan(25);
    expect(insidePose(hall, 270).pos[0]).toBeLessThan(25);
  });

  it("stands on a raised floor and never under the ground", () => {
    expect(insidePose({ min: [0, 4.8, 0], max: [20, 9, 10] }, 0).pos[1]).toBeCloseTo(4.8 + 1.7, 5);
    expect(insidePose({ min: [0, -2, 0], max: [20, 4, 10] }, 0).pos[1]).toBeCloseTo(1.7, 5);
  });

  it("is a pure function of its inputs", () => {
    expect(insidePose(hall, 123, 1.6)).toEqual(insidePose(hall, 123, 1.6));
  });
});
