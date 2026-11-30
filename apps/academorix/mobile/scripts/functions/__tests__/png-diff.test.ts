import { describe, expect, it } from "vitest";

import { compareImages, decodePng, encodePng, maskedAt } from "../png-diff.function.mjs";

const solid = (w: number, h: number, rgba: number[]) => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set(rgba, i * 4);
  return { width: w, height: h, data };
};

describe("png-diff", () => {
  it("round-trips RGBA through encode/decode", () => {
    const img = solid(3, 2, [10, 20, 30, 255]);
    img.data.set([200, 100, 50, 128], 4);
    const back = decodePng(encodePng(img));
    expect(back.width).toBe(3);
    expect(back.height).toBe(2);
    expect(Array.from(back.data)).toEqual(Array.from(img.data));
  });

  it("counts differing pixels and ignores masked ones", () => {
    const a = solid(10, 10, [255, 255, 255, 255]);
    const b = solid(10, 10, [255, 255, 255, 255]);
    b.data.set([0, 0, 0, 255], 0); // top-left pixel, inside the mask
    b.data.set([0, 0, 0, 255], 99 * 4); // bottom-right pixel, outside it
    const mask = maskedAt({ "*": [{ x: 0, y: 0, w: 1, h: 0.1 }] }, "home", 10, 10);
    const r = compareImages(a, b, mask);
    expect(r.total).toBe(90);
    expect(r.diff).toBe(1);
    expect(r.ratio).toBeCloseTo(1 / 90);
  });

  it("treats a sub-threshold colour shift as equal", () => {
    const r = compareImages(
      solid(4, 4, [100, 100, 100, 255]),
      solid(4, 4, [102, 101, 100, 255]),
      new Uint8Array(16),
    );
    expect(r.diff).toBe(0);
  });

  it("applies per-screen masks on top of the global ones", () => {
    const m = maskedAt(
      { "*": [], countdown: [{ x: 0.5, y: 0.5, w: 0.5, h: 0.5 }] },
      "countdown",
      4,
      4,
    );
    expect(m.reduce((s: number, v: number) => s + v, 0)).toBe(4);
  });

  it("rejects mismatched sizes", () => {
    expect(() =>
      compareImages(solid(2, 2, [0, 0, 0, 255]), solid(3, 2, [0, 0, 0, 255]), new Uint8Array(4)),
    ).toThrow(/size/);
  });
});
