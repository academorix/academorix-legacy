/**
 * Purpose: proves the `DeskCashDrawer` module's names agree everywhere: the constant the home looks up, the Swift and
 *          Kotlin `Name`, the classes `expo-module.config.json` registers and the two calls of both halves; that iOS
 *          rejects every call; and that the Gradle file reads the config plugin's keys and pins its Maven Central SDK.
 * Boundary: test only; reads this folder's files as text (nothing native runs in node).
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h4 (port to Expo 58).
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { CASH_DRAWER_MODULE } from "../constants/cash-drawer-module.constant";

const read = (path: string): string =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const SWIFT = read("ios/DeskCashDrawerModule.swift");
const KOTLIN = read("android/src/main/java/app/academorix/cashdrawer/DeskCashDrawerModule.kt");

describe("the DeskCashDrawer module", () => {
  it("has one name in TypeScript, Swift, Kotlin and the autolinking config", () => {
    expect(CASH_DRAWER_MODULE).toBe("DeskCashDrawer");
    expect(SWIFT).toContain(`Name("${CASH_DRAWER_MODULE}")`);
    expect(KOTLIN).toContain(`Name("${CASH_DRAWER_MODULE}")`);
    expect(JSON.parse(read("expo-module.config.json"))).toEqual({
      platforms: ["apple", "android"],
      apple: { modules: ["DeskCashDrawerModule"] },
      android: { modules: ["app.academorix.cashdrawer.DeskCashDrawerModule"] },
    });
  });

  it("offers status and open on both platforms, and rejects both on iOS", () => {
    for (const half of [SWIFT, KOTLIN])
      expect(
        [...half.matchAll(/AsyncFunction\("([A-Za-z]+)"\)/g)].map((match) => match[1]),
      ).toEqual(["status", "open"]);
    expect(SWIFT.match(/throw DrawerNotLinkedException\(vendor\)/g)).toHaveLength(2);
  });

  it("reads the property keys the config plugin writes and pins the Sunmi SDK", () => {
    const gradle = read("android/build.gradle");
    expect(gradle).toContain("findProperty('academorix.cashDrawer.vendors')");
    expect(gradle).toContain('findProperty("academorix.cashDrawer.${vendor}Artifact")');
    expect(gradle).toContain("sunmi: 'com.sunmi:printerlibrary:1.0.23'");
  });
});
