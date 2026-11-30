import { describe, expect, it } from "vitest";

import { nearestRatio, ratioValue, stageHeight } from "../media-stage-ratio";

describe("ratioValue", () => {
  it("is width over height", () => {
    expect(ratioValue("1:1")).toBe(1);
    expect(ratioValue("4:5")).toBeCloseTo(0.8);
    expect(ratioValue("16:9")).toBeCloseTo(1.7778, 3);
    expect(ratioValue("9:16")).toBeCloseTo(0.5625, 4);
  });
});

describe("stageHeight", () => {
  it("reserves the box from the width", () => {
    expect(stageHeight(400, "1:1")).toBe(400);
    expect(stageHeight(400, "4:5")).toBe(500);
    expect(stageHeight(320, "16:9")).toBe(180);
    expect(stageHeight(180, "9:16")).toBe(320);
  });

  it("reserves nothing before the width is known", () => {
    expect(stageHeight(0, "4:5")).toBe(0);
    expect(stageHeight(-10, "1:1")).toBe(0);
  });
});

describe("nearestRatio", () => {
  it("picks the closest stage for a picture's own size", () => {
    expect(nearestRatio(1080, 1080)).toBe("1:1");
    expect(nearestRatio(1080, 1350)).toBe("4:5");
    expect(nearestRatio(1920, 1080)).toBe("16:9");
    expect(nearestRatio(1080, 1920)).toBe("9:16");
    expect(nearestRatio(1500, 1200)).toBe("1:1"); // 5:4 sits nearer square than 16:9
    expect(nearestRatio(1200, 1600)).toBe("4:5"); // 3:4 sits nearer 4:5 than 9:16
  });

  it("an unknown size answers the feed default", () => {
    expect(nearestRatio(0, 0)).toBe("4:5");
  });
});
