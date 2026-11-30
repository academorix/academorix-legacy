import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * Gate scanner sounds: a binary built before `expo-audio` must never require it (it stays
 * silent and only vibrates), and a failing player never throws into a scan.
 */

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("expo");
  vi.doUnmock("expo-audio");
});

describe("scanner sounds", () => {
  it("an old binary (no ExpoAudio native module) never requires expo-audio", async () => {
    const loaded = vi.fn();
    vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
    vi.doMock("expo-audio", () => {
      loaded();
      return {};
    });
    const m = await import("../scanner-sound.function");
    expect(() => m.preloadScanSounds()).not.toThrow();
    expect(() => m.playScanSound("success")).not.toThrow();
    expect(loaded).not.toHaveBeenCalled();
  });

  it("never throws into a scan when a player fails", async () => {
    vi.doMock("expo", () => ({ requireOptionalNativeModule: () => ({}) }));
    vi.doMock("expo-audio", () => ({
      setAudioModeAsync: () => Promise.resolve(),
      createAudioPlayer: () => {
        throw new Error("no audio session");
      },
    }));
    const m = await import("../scanner-sound.function");
    expect(() => m.playScanSound("success")).not.toThrow();
  });
});
