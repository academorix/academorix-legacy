import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guards the launch crash of Android 1.1.0 (36), ACA-2387: on Android, expo-router draws every
 * `Stack.Toolbar` (header-toolbar.tsx, the athlete / family tab layouts) through @expo/ui's Jetpack
 * Compose host. @expo/ui is only an optional peer of expo-router, so without it the app threw
 * "Stack.Toolbar on Android requires '@expo/ui'" on open.
 *
 * Resolution is done the way Metro does it: expo-router from this app, then @expo/ui from
 * expo-router's own location (its optional peer), never from the test's.
 */
const require = createRequire(import.meta.url);
const appPkg = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "..", "package.json"), "utf8"),
) as {
  dependencies?: Record<string, string>;
};
const routerDir = dirname(require.resolve("expo-router/package.json"));
const routerPkg = JSON.parse(readFileSync(join(routerDir, "package.json"), "utf8")) as {
  peerDependencies?: Record<string, string>;
};
const fromRouter = createRequire(join(routerDir, "package.json"));

const major = (range: string): number => Number(/(\d+)/.exec(range)?.[1] ?? Number.NaN);

describe("expo-router optional peer: @expo/ui (Android Stack.Toolbar)", () => {
  it("is a direct dependency of the app", () => {
    expect(appPkg.dependencies?.["@expo/ui"]).toBeTruthy();
  });

  it("resolves from expo-router, with the Jetpack Compose entry the toolbar loads", () => {
    expect(() => fromRouter.resolve("@expo/ui/jetpack-compose")).not.toThrow();
    expect(() => fromRouter.resolve("@expo/ui/jetpack-compose/modifiers")).not.toThrow();
  });

  it("matches the major expo-router declares", () => {
    const wanted = routerPkg.peerDependencies?.["@expo/ui"];
    expect(wanted, "expo-router no longer peers @expo/ui; update this test").toBeTruthy();
    const uiPkg = JSON.parse(readFileSync(fromRouter.resolve("@expo/ui/package.json"), "utf8")) as {
      version: string;
    };
    expect(major(uiPkg.version)).toBe(major(wanted ?? ""));
  });
});
