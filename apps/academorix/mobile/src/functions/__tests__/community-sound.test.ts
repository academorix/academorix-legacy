import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * A binary built before `expo-audio` (an older dev client) must never require it: the native
 * module is checked first, sounds stay off, and nothing throws.
 */

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("expo");
  vi.doUnmock("expo-audio");
  vi.doUnmock("@react-native-async-storage/async-storage");
});

function mockCommon(native: unknown) {
  vi.doMock("expo", () => ({ requireOptionalNativeModule: () => native }));
  vi.doMock("@react-native-async-storage/async-storage", () => ({
    default: {
      getItem: () => Promise.resolve(null),
      setItem: () => Promise.resolve(),
      removeItem: () => Promise.resolve(),
    },
  }));
}

describe("community sounds", () => {
  it("an old binary (no ExpoAudio native module) never requires expo-audio", async () => {
    const loaded = vi.fn();
    mockCommon(null);
    vi.doMock("expo-audio", () => {
      loaded();
      return {};
    });
    const m = await import("../community-sound.function");
    m.setCommunitySoundContext({ userId: null, minor: false });
    expect(m.communitySoundsEnabled()).toBe(true);
    expect(() => m.preloadCommunitySounds()).not.toThrow();
    expect(() => m.playCommunitySound("react")).not.toThrow();
    expect(loaded).not.toHaveBeenCalled();
  });
});
