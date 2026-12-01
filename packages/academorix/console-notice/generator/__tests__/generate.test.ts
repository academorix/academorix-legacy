import { describe, expect, it } from "vitest";

import { readCommitted, readInputs } from "../inputs.ts";
import { faceRaster } from "../pixel-face.ts";
import { markLines, noticeText, render } from "../render.ts";
import { halfBlocks, pathRings, polygonRing, rasterize, readShapes, winding } from "../svg.ts";

describe("gen check", () => {
  it("the committed src/core/notice.generated.ts is exactly what the generator writes", () => {
    // On failure: pnpm --filter @academorix/console-notice gen (never edit the output by hand).
    expect(readCommitted()).toBe(render(readInputs()));
  });
});

describe("the mark", () => {
  const inputs = readInputs();

  it("fits a side-docked DevTools panel and draws in the lockup's two colours", () => {
    const lines = markLines(inputs);
    const widths = new Set(lines.map((runs) => runs.map(([text]) => text).join("").length));
    expect(widths.size).toBe(1);
    const [width] = widths;
    expect(width).toBeLessThanOrEqual(90);
    const colours = new Set(lines.flatMap((runs) => runs.map(([, colour]) => colour)));
    colours.delete(null);
    expect([...colours].sort()).toEqual(
      [...new Set(readShapes(inputs.logo).map((s) => s.fill))].sort(),
    );
  });

  it("spells the name in the lab's face", () => {
    const face = faceRaster("AX", "#fff");
    expect(face.height).toBe(10);
    expect(() => faceRaster("Z", "#fff")).toThrow(/no "Z"/);
  });
});

describe("the words", () => {
  it("takes English from en.json and leaves out a catalogue that only copies English", () => {
    const text = noticeText({
      en: { "common.consoleNotice.stop": "STOP.", "common.consoleNotice.warning": "Careful." },
      fr: { "common.consoleNotice.stop": "STOP.", "common.consoleNotice.warning": "Careful." },
      ar: { "common.consoleNotice.stop": "توقّف." },
      de: {},
    });
    expect(text).toEqual({
      en: { stop: "STOP.", warning: "Careful." },
      ar: { stop: "توقّف." },
    });
  });

  it("refuses to generate without the English words", () => {
    expect(() => noticeText({ en: {} })).toThrow(/lacks/);
    expect(() => noticeText({})).toThrow(/English/);
  });
});

describe("the SVG reader", () => {
  it("reads polygons and paths with translate, relative commands and curves", () => {
    expect(polygonRing("0,0 10,0 10,10", { x: 1, y: 2 })).toEqual([
      { x: 1, y: 2 },
      { x: 11, y: 2 },
      { x: 11, y: 12 },
    ]);
    const [square] = pathRings("M0 0 h10 v10 H0 Z");
    expect(square).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]);
    const [curve] = pathRings("M0 0 Q5 10 10 0 Z");
    expect(curve?.at(-1)).toEqual({ x: 10, y: 0 });
    expect((curve ?? []).some((p) => p.y > 4)).toBe(true);
  });

  it("fills by the nonzero rule, so a counter-wound hole stays empty", () => {
    const rings = pathRings("M0 0 H10 V10 H0 Z M3 3 V7 H7 V3 Z");
    expect(winding(rings, 1, 1)).not.toBe(0);
    expect(winding(rings, 5, 5)).toBe(0);
  });

  it("stops on anything it cannot draw exactly", () => {
    expect(() =>
      readShapes('<svg><path transform="scale(2)" d="M0 0 H1 V1 Z" fill="#000"/></svg>'),
    ).toThrow(/translate only/);
    expect(() => pathRings("M0 0 A1 1 0 0 1 2 2")).toThrow(/unsupported path command/);
    expect(() => readShapes('<svg><path d="M0 0 H1 V1 Z"/></svg>')).toThrow(/without a fill/);
  });

  it("samples a filled square into full blocks", () => {
    const shapes = readShapes('<svg><g fill="#abc"><polygon points="0,0 4,0 4,4 0,4"/></g></svg>');
    const raster = rasterize(shapes, { rows: 4, samples: 4, threshold: 0.5 });
    expect(raster.width).toBe(4);
    expect(halfBlocks(raster)).toEqual([[["████", "#abc"]], [["████", "#abc"]]]);
  });
});
