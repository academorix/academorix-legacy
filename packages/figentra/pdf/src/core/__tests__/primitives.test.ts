import * as real from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";

import * as ours from "../primitives";

describe("react-pdf primitives (loaded lazily, ACA-2096)", () => {
  it("match the library's own element tags", () => {
    expect(ours.Document).toBe(real.Document);
    expect(ours.G).toBe(real.G);
    expect(ours.Image).toBe(real.Image);
    expect(ours.Page).toBe(real.Page);
    expect(ours.Path).toBe(real.Path);
    expect(ours.Polygon).toBe(real.Polygon);
    expect(ours.Svg).toBe(real.Svg);
    expect(ours.Text).toBe(real.Text);
    expect(ours.View).toBe(real.View);
  });
  it("StyleSheet.create is the identity, as in the library", () => {
    const s = { a: { color: "red" } };
    expect(ours.StyleSheet.create(s)).toBe(s);
    expect(real.StyleSheet.create(s)).toEqual(s);
  });
  it("loads the real renderer on demand", () => {
    expect(typeof ours.reactPdf().renderToBuffer).toBe("function");
  });
});
