import { describe, expect, it } from "vitest";

import { initialQuality } from "../quality";

describe("the first quality step is chosen from the device", () => {
  it("starts high on a device that says nothing, or a strong one", () => {
    expect(initialQuality()).toBe("high");
    expect(initialQuality({})).toBe("high");
    expect(initialQuality({ hardwareConcurrency: 8, deviceMemory: 8 })).toBe("high");
    expect(initialQuality({ hardwareConcurrency: 5 })).toBe("high");
    expect(initialQuality({ deviceMemory: 8 })).toBe("high");
  });
  it("starts medium on four cores or fewer", () => {
    expect(initialQuality({ hardwareConcurrency: 4 })).toBe("medium");
    expect(initialQuality({ hardwareConcurrency: 2, deviceMemory: 8 })).toBe("medium");
  });
  it("starts medium on 4 GB or less", () => {
    expect(initialQuality({ deviceMemory: 4 })).toBe("medium");
    expect(initialQuality({ deviceMemory: 0.5, hardwareConcurrency: 8 })).toBe("medium");
  });
  it("starts medium when the person asked for less motion, whatever the device", () => {
    expect(initialQuality({ reducedMotion: true, hardwareConcurrency: 16, deviceMemory: 8 })).toBe(
      "medium",
    );
    expect(initialQuality({ reducedMotion: false })).toBe("high");
  });
  it("ignores a zero or missing reading (a browser that hides the figure)", () => {
    expect(initialQuality({ hardwareConcurrency: 0, deviceMemory: 0 })).toBe("high");
    expect(initialQuality({ hardwareConcurrency: undefined, deviceMemory: undefined })).toBe(
      "high",
    );
  });
});
