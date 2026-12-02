import { beforeEach, describe, expect, it, vi } from "vitest";

const splash = vi.hoisted(() => ({
  setOptions: vi.fn(),
  hideAsync: vi.fn(async () => undefined),
}));
vi.mock("expo-splash-screen", () => splash);

describe("the launch screen hand-off (ACA-2835)", () => {
  beforeEach(() => {
    vi.resetModules();
    splash.setOptions.mockClear();
    splash.hideAsync.mockClear();
  });

  it("hides once, with no fade, then starts whoever waits for it", async () => {
    const m = await import("../launch-screen.function");
    const waiting = vi.fn();
    const cancelled = vi.fn();
    m.onLaunchScreenHidden(waiting);
    const off = m.onLaunchScreenHidden(cancelled);
    off();
    expect(m.launchScreenHidden()).toBe(false);
    await Promise.all([m.hideLaunchScreen(), m.hideLaunchScreen()]);
    expect(splash.setOptions).toHaveBeenCalledWith({ fade: false, duration: 0 });
    expect(splash.hideAsync).toHaveBeenCalledTimes(1);
    expect(m.launchScreenHidden()).toBe(true);
    expect(waiting).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
    // Already gone: a late listener starts at once.
    const late = vi.fn();
    m.onLaunchScreenHidden(late);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("counts a failed hide as hidden, so the opening never waits forever", async () => {
    splash.hideAsync.mockRejectedValueOnce(new Error("no splash"));
    const m = await import("../launch-screen.function");
    const waiting = vi.fn();
    m.onLaunchScreenHidden(waiting);
    await m.hideLaunchScreen();
    expect(waiting).toHaveBeenCalledTimes(1);
  });
});
