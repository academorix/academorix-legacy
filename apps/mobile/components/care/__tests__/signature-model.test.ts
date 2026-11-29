import { describe, expect, it } from "vitest";

import { createSignaturePad, scalePoint } from "../signature-model";

describe("scalePoint", () => {
  it("is the identity in the default 300x100 box", () => {
    expect(scalePoint({ w: 300, h: 100 }, 150, 50)).toBe("150.0 50.0");
  });
  it("scales into path space for a larger laid-out box", () => {
    expect(scalePoint({ w: 600, h: 200 }, 300, 100)).toBe("150.0 50.0");
    expect(scalePoint({ w: 345, h: 144 }, 100, 72)).toBe("87.0 50.0");
  });
  it("rounds to one decimal and keeps the origin", () => {
    expect(scalePoint({ w: 300, h: 100 }, 0, 0)).toBe("0.0 0.0");
    expect(scalePoint({ w: 333, h: 111 }, 10, 10)).toBe("9.0 9.0");
  });
});

describe("createSignaturePad (the old stroke accumulation)", () => {
  it("draws strokes as M… then L… in path space and reports the path on release", () => {
    const pad = createSignaturePad();
    const got: string[] = [];
    pad.onRelease((p) => got.push(p));
    pad.grant(10, 20);
    pad.move(30, 40);
    pad.release();
    expect(pad.getPath()).toBe("M10.0 20.0 L30.0 40.0");
    expect(got).toEqual(["M10.0 20.0 L30.0 40.0"]);
    pad.grant(50, 60);
    expect(pad.getPath()).toBe("M10.0 20.0 L30.0 40.0 M50.0 60.0");
  });
  it("starts the first stroke without a leading space", () => {
    const pad = createSignaturePad();
    pad.grant(0, 0);
    expect(pad.getPath()).toBe("M0.0 0.0");
  });
  it("scales by the laid-out size once it is known", () => {
    const pad = createSignaturePad();
    pad.setSize(600, 200);
    pad.grant(300, 100);
    expect(pad.getPath()).toBe("M150.0 50.0");
  });
  it("clears to an empty path and tells subscribers on every change", () => {
    const pad = createSignaturePad();
    let n = 0;
    const off = pad.subscribe(() => n++);
    pad.grant(1, 1);
    pad.move(2, 2);
    pad.clear();
    expect(pad.getPath()).toBe("");
    expect(n).toBe(3);
    off();
    pad.grant(1, 1);
    expect(n).toBe(3);
  });
  it("reports the latest receiver, and the empty path after a clear", () => {
    const pad = createSignaturePad();
    const first: string[] = [];
    const second: string[] = [];
    pad.onRelease((p) => first.push(p));
    pad.onRelease((p) => second.push(p));
    pad.grant(5, 5);
    pad.clear();
    pad.release();
    expect(first).toEqual([]);
    expect(second).toEqual([""]);
  });
});
