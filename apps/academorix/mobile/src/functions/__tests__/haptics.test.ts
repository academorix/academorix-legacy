import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({
  impactAsync: vi.fn(async () => undefined),
  notificationAsync: vi.fn(async () => undefined),
  selectionAsync: vi.fn(async () => undefined),
  performAndroidHapticsAsync: vi.fn(async () => undefined),
}));
vi.mock("expo-haptics", () => ({
  ...native,
  AndroidHaptics: { Clock_Tick: "clock-tick", Long_Press: "long-press" },
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success", Warning: "warning", Error: "error" },
}));
vi.mock("react-native-reanimated", () => ({
  ReduceMotion: { System: "system", Always: "always", Never: "never" },
  ReducedMotionConfig: () => null,
  useReducedMotion: () => false,
}));

import * as Haptics from "../haptics.function";
import { resolveReducedMotion } from "../../components/motion/motion";

/* spec 057 V.24: one haptics wrapper and one reduce-motion hook, both following the member. */

describe("haptics wrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Haptics.setHapticsEnabled(true);
  });

  it("passes calls through while haptics are on", async () => {
    await Haptics.selectionAsync();
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    expect(native.selectionAsync).toHaveBeenCalledTimes(1);
    expect(native.notificationAsync).toHaveBeenCalledWith("success");
    expect(native.impactAsync).toHaveBeenCalledWith("light");
  });

  it("silences every call when the member turns haptics off", async () => {
    Haptics.setHapticsEnabled(false);
    await Haptics.selectionAsync();
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    expect(native.selectionAsync).not.toHaveBeenCalled();
    expect(native.notificationAsync).not.toHaveBeenCalled();
    expect(native.impactAsync).not.toHaveBeenCalled();
  });

  it("gates Android's system haptics the same way and reports the setting", async () => {
    expect(Haptics.hapticsEnabled()).toBe(true);
    await Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Clock_Tick);
    expect(native.performAndroidHapticsAsync).toHaveBeenCalledWith("clock-tick");
    Haptics.setHapticsEnabled(false);
    expect(Haptics.hapticsEnabled()).toBe(false);
    await Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press);
    expect(native.performAndroidHapticsAsync).toHaveBeenCalledTimes(1);
  });
});

describe("resolveReducedMotion", () => {
  it("follows the device for system and overrides it otherwise", () => {
    expect(resolveReducedMotion("system", true)).toBe(true);
    expect(resolveReducedMotion("system", false)).toBe(false);
    expect(resolveReducedMotion("reduce", false)).toBe(true);
    expect(resolveReducedMotion("full", true)).toBe(false);
  });
});

describe("single wrappers", () => {
  const root = join(__dirname, "..", "..", "..");
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (name === "node_modules" || name.startsWith(".")) return [];
      if (statSync(path).isDirectory()) return sources(path);
      return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  const files = ["src"].flatMap((d) => sources(join(root, d))).map((f) => relative(root, f));
  const read = (f: string) => readFileSync(join(root, f), "utf8");

  it("only src/functions/haptics.function.ts imports expo-haptics", () => {
    const offenders = files
      .filter((f) => f !== "src/functions/haptics.function.ts")
      .filter((f) => /["']expo-haptics["']/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it("only src/components/motion/motion.tsx takes useReducedMotion from Reanimated", () => {
    const offenders = files
      .filter((f) => f !== "src/components/motion/motion.tsx")
      .filter((f) =>
        /import[^;]*\buseReducedMotion\b[^;]*from\s+["']react-native-reanimated["']/.test(read(f)),
      );
    expect(offenders).toEqual([]);
  });
});
