import { describe, expect, it } from "vitest";

import { checkIosRelease } from "./check-ios-release.mjs";

const good = () => ({
  appJson: {
    expo: {
      version: "1.0.0",
      icon: "./assets/brand/icon.png",
      ios: {
        icon: "./assets/brand/icon.png",
        usesAppleSignIn: true,
        config: { usesNonExemptEncryption: false },
      },
    },
  },
  storeConfig: { apple: { version: "1.0.0", release: { automaticRelease: false } } },
  iconSize: { width: 1024, height: 1024 },
});

describe("checkIosRelease", () => {
  it("passes when binary and listing agree", () => {
    expect(checkIosRelease(good())).toEqual([]);
  });

  it("flags a version mismatch", () => {
    const input = good();
    input.storeConfig.apple.version = "1.0.1";
    expect(checkIosRelease(input).join("\n")).toContain("version mismatch");
  });

  it("flags missing versions", () => {
    const input = good();
    delete input.appJson.expo.version;
    delete input.storeConfig.apple.version;
    expect(checkIosRelease(input)).toHaveLength(2);
  });

  it("requires export compliance to be answered by the binary", () => {
    const input = good();
    input.appJson.expo.ios.config.usesNonExemptEncryption = true;
    expect(checkIosRelease(input).join("\n")).toContain("usesNonExemptEncryption");
  });

  it("requires the Sign in with Apple capability", () => {
    const input = good();
    input.appJson.expo.ios.usesAppleSignIn = false;
    expect(checkIosRelease(input).join("\n")).toContain("usesAppleSignIn");
  });

  it("requires a 1024 x 1024 icon file", () => {
    const missing = good();
    missing.iconSize = null;
    expect(checkIosRelease(missing).join("\n")).toContain("does not exist");
    const small = good();
    small.iconSize = { width: 512, height: 512 };
    expect(checkIosRelease(small).join("\n")).toContain("1024 x 1024");
  });

  it("requires manual release", () => {
    const input = good();
    input.storeConfig.apple.release.automaticRelease = true;
    expect(checkIosRelease(input).join("\n")).toContain("automaticRelease");
  });
});
