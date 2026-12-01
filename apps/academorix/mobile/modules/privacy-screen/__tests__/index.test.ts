import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/*
 * The recents cover's JS side (spec 050 Requirement 17.2): a binary without the native module
 * (iOS, the web, an Android build made before the module) does nothing and says so; with it, the
 * wanted state reaches the module and a native failure never throws into a screen.
 */

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("expo");
});

describe("privacy-screen", () => {
  it("no native module: a no-op that reports false", async () => {
    vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
    const m = await import("../index");
    expect(m.canHideInRecents()).toBe(false);
    expect(await m.setHiddenInRecents(true)).toBe(false);
  });

  it("asks the native module by its registered name and passes the wanted state", async () => {
    const setHiddenInRecents = vi.fn(async () => true);
    const asked: string[] = [];
    vi.doMock("expo", () => ({
      requireOptionalNativeModule: (name: string) => {
        asked.push(name);
        return { setHiddenInRecents };
      },
    }));
    const m = await import("../index");
    expect(asked).toEqual(["PrivacyScreen"]);
    expect(m.canHideInRecents()).toBe(true);
    expect(await m.setHiddenInRecents(true)).toBe(true);
    expect(await m.setHiddenInRecents(false)).toBe(true);
    expect(setHiddenInRecents.mock.calls).toEqual([[true], [false]]);
  });

  it("a native failure resolves false instead of throwing", async () => {
    vi.doMock("expo", () => ({
      requireOptionalNativeModule: () => ({
        setHiddenInRecents: async () => {
          throw new Error("no window");
        },
      }),
    }));
    const m = await import("../index");
    expect(await m.setHiddenInRecents(true)).toBe(false);
  });

  it("the Android module is registered under the same name the JS side asks for", () => {
    const kt = readFileSync(
      join(__dirname, "android/src/main/java/app/academorix/privacyscreen/PrivacyScreenModule.kt"),
      "utf8",
    );
    expect(kt).toContain('Name("PrivacyScreen")');
    expect(kt).toContain('AsyncFunction("setHiddenInRecents")');
    const config = JSON.parse(readFileSync(join(__dirname, "expo-module.config.json"), "utf8"));
    expect(config).toEqual({
      platforms: ["android"],
      android: { modules: ["app.academorix.privacyscreen.PrivacyScreenModule"] },
    });
  });
});
