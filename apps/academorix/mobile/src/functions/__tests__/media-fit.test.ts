import { describe, expect, it } from "vitest";

import { fullScreenFit } from "../media-fit.function";

describe("fullScreenFit", () => {
  it("covers only a photo about as tall as the screen", () => {
    expect(fullScreenFit(1080, 1920)).toBe("cover"); // 9:16
    expect(fullScreenFit(1170, 2532)).toBe("cover"); // a phone screenshot
  });

  it("shows a 4:5, square or landscape photo whole", () => {
    expect(fullScreenFit(1080, 1350)).toBe("contain"); // 4:5
    expect(fullScreenFit(1080, 1080)).toBe("contain");
    expect(fullScreenFit(1600, 900)).toBe("contain");
  });

  it("unknown size: cover (the frame is never left empty)", () => {
    expect(fullScreenFit(0, 0)).toBe("cover");
  });
});
