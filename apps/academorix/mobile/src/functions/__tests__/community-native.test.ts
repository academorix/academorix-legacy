import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * A binary built before `expo-video` must never load the community's video code (release gate
 * item 5): the check runs first, and `expo-video` is required only when the native module exists.
 */

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("expo");
  vi.doUnmock("expo-video");
});

describe("communityNativeReady", () => {
  it("an old binary (no ExpoVideo native module) gets no video module and never requires expo-video", async () => {
    const loaded = vi.fn();
    vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
    vi.doMock("expo-video", () => {
      loaded();
      return {};
    });
    const m = await import("../community-native.function");
    expect(m.communityNativeReady()).toBe(false);
    expect(m.expoVideo).toBeNull();
    expect(loaded).not.toHaveBeenCalled();
  });
});
