// Academorix file contract:
// Purpose: tests of the `DeskReceiptPrinter` config plugin: the families each platform links (iOS only with the
//          vendor's framework), the Gradle properties it sets in place, the https-only Maven repositories, the Sunmi
//          service query added once, the local network purpose string in each language, and that the plugin registers
//          its mods without touching a build that links nothing.
// Boundary: test only; plain objects stand in for Expo's parsed files.
// Runtime: node (vitest)
// Governing contract: ACA-2792 wave h4 (iOS needs the local-network permission string); ADR 0052 (the cases of
//                     Stackra's plugin tests, see NOTICE).
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const plugin = require("../app.plugin.js");

const {
  linkedVendors,
  setGradleProperties,
  addMavenRepositories,
  addPackageQuery,
  withLocalNetworkLocales,
  PROPERTY,
} = plugin;

describe("the DeskReceiptPrinter config plugin", () => {
  it("links every asked family on Android and an iOS family only with its framework", () => {
    expect(linkedVendors({ vendors: ["sunmi", "star", "epson"] }, "android")).toEqual([
      "epson",
      "star",
      "sunmi",
    ]);
    expect(linkedVendors({ vendors: ["sunmi", "star", "epson"] }, "ios")).toEqual([]);
    expect(
      linkedVendors(
        { vendors: ["star", "epson"], ios: { starFramework: "vendor/StarIO10.xcframework" } },
        "ios",
      ),
    ).toEqual(["star"]);
    expect(linkedVendors({}, "android")).toEqual([]);
    expect(() => linkedVendors({ vendors: ["zebra"] }, "android")).toThrow(
      'unknown vendor "zebra"',
    );
  });

  it("sets Gradle properties in place and appends new ones", () => {
    const items = [
      { type: "comment", value: "x" },
      { type: "property", key: PROPERTY.vendors, value: "old" },
    ];
    expect(
      setGradleProperties(items, {
        [PROPERTY.vendors]: "star",
        [PROPERTY.artifact("pax")]: "com.pax:sdk:1",
      }),
    ).toEqual([
      { type: "comment", value: "x" },
      { type: "property", key: "academorix.receiptPrinter.vendors", value: "star" },
      { type: "property", key: "academorix.receiptPrinter.paxArtifact", value: "com.pax:sdk:1" },
    ]);
  });

  it("adds https Maven repositories once and refuses any other scheme", () => {
    const gradle = "allprojects {\n  repositories {\n    google()\n  }\n}";
    const once = addMavenRepositories(gradle, ["https://maven.vendor.example/releases"]);
    expect(once).toContain('maven { url "https://maven.vendor.example/releases" }');
    expect(addMavenRepositories(once, ["https://maven.vendor.example/releases"])).toBe(once);
    expect(() => addMavenRepositories(gradle, ["http://maven.vendor.example"])).toThrow(
      "is not https",
    );
  });

  it("adds the Sunmi printer service query once", () => {
    const manifest = { manifest: {} };
    addPackageQuery(manifest, "woyou.aidlservice.jiuiv5");
    addPackageQuery(manifest, "woyou.aidlservice.jiuiv5");
    expect(manifest.manifest.queries).toEqual([
      { package: [{ $: { "android:name": "woyou.aidlservice.jiuiv5" } }] },
    ]);
  });

  it("writes the local network string into each language's iOS strings, keeping what is there", () => {
    const locales = {
      ar: { ios: { NSCameraUsageDescription: "كاميرا" } },
      fr: "./locales/fr.json",
    };
    expect(withLocalNetworkLocales(locales, { ar: "شبكة", ru: "сеть", fr: "réseau" })).toEqual({
      ar: { ios: { NSCameraUsageDescription: "كاميرا", NSLocalNetworkUsageDescription: "شبكة" } },
      ru: { ios: { NSLocalNetworkUsageDescription: "сеть" } },
      fr: "./locales/fr.json",
    });
  });

  it("registers its mods, and the purpose string only when an iOS family links", () => {
    const base = { name: "a", slug: "a" };
    const androidOnly = plugin(base, {
      vendors: ["star", "sunmi"],
      localNetworkUsage: { en: "Printer on your network." },
    });
    expect(Object.keys(androidOnly.mods.android).sort()).toEqual(["gradleProperties", "manifest"]);
    expect(Object.keys(androidOnly.mods.ios)).toEqual(["podfileProperties"]);
    expect(androidOnly.locales).toBeUndefined();
    const withIos = plugin(base, {
      vendors: ["star"],
      ios: { starFramework: "vendor/StarIO10.xcframework" },
      localNetworkUsage: { en: "Printer on your network.", ar: "طابعة على شبكتك." },
    });
    expect(Object.keys(withIos.mods.ios).sort()).toEqual(["infoPlist", "podfileProperties"]);
    expect(withIos.locales).toEqual({
      ar: { ios: { NSLocalNetworkUsageDescription: "طابعة على شبكتك." } },
    });
  });
});
