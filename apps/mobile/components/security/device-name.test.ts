import { describe, expect, it } from "vitest";

import { coarseDeviceName } from "./device-name";

describe("coarseDeviceName", () => {
  it("names the browser and the system, without versions", () => {
    expect(
      coarseDeviceName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari, iPhone");
    expect(
      coarseDeviceName(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("Chrome, Android");
  });

  it("keeps a plain name and gives null for nothing", () => {
    expect(coarseDeviceName("Sara's iPad")).toBe("Sara's iPad");
    expect(coarseDeviceName("")).toBeNull();
    expect(coarseDeviceName(null)).toBeNull();
    expect(coarseDeviceName("curl/8.0")).toBeNull();
  });
});
