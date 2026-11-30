import { describe, expect, it } from "vitest";

import { coarseDeviceName } from "../device-name";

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

  it("names this app's own sessions, with the model when the app sent it (F15)", () => {
    expect(coarseDeviceName("Academorix/1.4.0 (iPhone 15; iOS 17.4)")).toBe(
      "Academorix app on iPhone 15",
    );
    expect(coarseDeviceName("Academorix/1.4.0 (Pixel 8; Android 14)")).toBe(
      "Academorix app on Pixel 8",
    );
    // Earlier builds sent the stock user agent: no longer "Unknown device".
    expect(coarseDeviceName("MyApp/1 CFNetwork/1494.0.7 Darwin/23.4.0")).toBe("Academorix app");
    expect(coarseDeviceName("okhttp/4.12.0")).toBe("Academorix app");
    expect(coarseDeviceName("Academorix/1.4.0")).toBe("Academorix app");
  });

  it("keeps a plain name and gives null for nothing", () => {
    expect(coarseDeviceName("Sara's iPad")).toBe("Sara's iPad");
    expect(coarseDeviceName("")).toBeNull();
    expect(coarseDeviceName(null)).toBeNull();
    expect(coarseDeviceName("curl/8.0")).toBeNull();
  });
});
