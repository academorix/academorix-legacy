import { describe, expect, it } from "vitest";

import {
  credentialUid,
  OUTCOME,
  outcomeSound,
  scannerSounds,
  scannerVibrates,
} from "../gate-check-in.function";

describe("credentialUid", () => {
  it("normalises separators and case like the server", () => {
    expect(credentialUid("04:a2:3b:1c")).toBe("04A23B1C");
    expect(credentialUid(" 04-A2 3B1C\n")).toBe("04A23B1C");
  });

  it("rejects what can't be a UID (too short, too long, other characters)", () => {
    for (const raw of ["", "ab1", "https://academorix.com/s/x", "A".repeat(65), "04A2#3B"])
      expect(credentialUid(raw)).toBeNull();
  });
});

describe("OUTCOME", () => {
  it("only a fresh check-in reads as success", () => {
    const success = Object.entries(OUTCOME).filter(([, v]) => v.tone === "success");
    expect(success.map(([k]) => k)).toEqual(["checked_in"]);
  });
});

describe("scannerVibrates", () => {
  it("vibrates unless the member chose sound only or off", () => {
    expect(scannerVibrates("soundHaptic")).toBe(true);
    expect(scannerVibrates("haptic")).toBe(true);
    expect(scannerVibrates(undefined)).toBe(true);
    expect(scannerVibrates("sound")).toBe(false);
    expect(scannerVibrates("off")).toBe(false);
  });
});

describe("scannerSounds", () => {
  it("plays a sound unless the member chose haptic only or off", () => {
    expect(scannerSounds("soundHaptic")).toBe(true);
    expect(scannerSounds("sound")).toBe(true);
    expect(scannerSounds(undefined)).toBe(true);
    expect(scannerSounds("haptic")).toBe(false);
    expect(scannerSounds("off")).toBe(false);
  });

  it("chimes for a check-in, warns for the rest", () => {
    expect(outcomeSound("checked_in")).toBe("success");
    expect(outcomeSound("already")).toBe("success");
    expect(outcomeSound("no_session")).toBe("warning");
    expect(outcomeSound("refused")).toBe("warning");
  });
});
