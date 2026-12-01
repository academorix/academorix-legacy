// Academorix file contract:
// Purpose: tests of the `DeskCardTerminal` config plugin: the Stripe Terminal property on both platforms, the usage
//          strings (the app's own wins) and the background mode added once, the Tap to Pay entitlement only when asked,
//          the Android permissions and features added once, the localised strings, and the mods it registers.
// Boundary: test only; plain objects stand in for Expo's parsed files.
// Runtime: node (vitest)
// Governing contract: ACA-2792 wave h5; ADR 0052 (the cases of Stackra's plugin tests, see NOTICE).
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const plugin = require("../app.plugin.js");

const {
  PROPERTY,
  CARD_TERMINAL_PLUGIN,
  setGradleProperties,
  applyIosInfoPlist,
  applyIosEntitlements,
  applyAndroidManifest,
  withUsageLocales,
} = plugin;

const USAGE = {
  en: { bluetooth: "Bluetooth for the card reader.", location: "Location for card payments." },
  ar: { bluetooth: "البلوتوث لقارئ البطاقات.", location: "الموقع لمدفوعات البطاقات." },
  ru: { bluetooth: "Bluetooth для кард-ридера.", location: "Геолокация для оплаты картой." },
};

describe("the DeskCardTerminal config plugin", () => {
  it("turns Stripe Terminal on through one property", () => {
    expect(PROPERTY).toBe("academorix.cardTerminal.stripeTerminal");
    expect(
      setGradleProperties([{ type: "property", key: PROPERTY, value: "false" }], {
        [PROPERTY]: "true",
      }),
    ).toEqual([{ type: "property", key: PROPERTY, value: "true" }]);
  });

  it("adds the usage strings unless the app has its own, and the background mode once", () => {
    const plist = applyIosInfoPlist({ UIBackgroundModes: ["remote-notification"] }, USAGE.en);
    expect(plist.NSBluetoothAlwaysUsageDescription).toBe(USAGE.en.bluetooth);
    expect(plist.NSLocationWhenInUseUsageDescription).toBe(USAGE.en.location);
    expect(plist.UIBackgroundModes).toEqual(["remote-notification", "bluetooth-central"]);
    expect(applyIosInfoPlist(plist, USAGE.en).UIBackgroundModes).toEqual(plist.UIBackgroundModes);
    expect(
      applyIosInfoPlist({ NSLocationWhenInUseUsageDescription: "App's own" }, USAGE.en)
        .NSLocationWhenInUseUsageDescription,
    ).toBe("App's own");
  });

  it("writes the Tap to Pay entitlement only when the build asks", () => {
    expect(applyIosEntitlements({}, undefined)).toEqual({});
    expect(applyIosEntitlements({}, false)).toEqual({});
    expect(applyIosEntitlements({}, true)).toEqual({
      "com.apple.developer.proximity-reader.payment.acceptance": true,
    });
  });

  it("adds the Android permissions and features once, legacy Bluetooth capped at SDK 30", () => {
    const manifest = {
      manifest: { "uses-permission": [{ $: { "android:name": "android.permission.NFC" } }] },
    };
    applyAndroidManifest(manifest);
    applyAndroidManifest(manifest);
    const names = manifest.manifest["uses-permission"].map((element) => element.$["android:name"]);
    expect(names.sort()).toEqual(CARD_TERMINAL_PLUGIN.androidPermissions.map((p) => p.name).sort());
    expect(
      manifest.manifest["uses-permission"].find(
        (e) => e.$["android:name"] === "android.permission.BLUETOOTH",
      ).$,
    ).toEqual({ "android:name": "android.permission.BLUETOOTH", "android:maxSdkVersion": "30" });
    expect(manifest.manifest["uses-feature"]).toEqual([
      { $: { "android:name": "android.hardware.nfc", "android:required": "false" } },
      { $: { "android:name": "android.hardware.bluetooth_le", "android:required": "false" } },
    ]);
  });

  it("localises the purpose strings in Arabic and Russian", () => {
    const { en, ...others } = USAGE;
    expect(en.bluetooth).toBeTruthy();
    expect(withUsageLocales({ ar: "./locales/ar.json" }, others)).toEqual({
      ar: "./locales/ar.json",
      ru: {
        ios: {
          NSBluetoothAlwaysUsageDescription: USAGE.ru.bluetooth,
          NSLocationWhenInUseUsageDescription: USAGE.ru.location,
        },
      },
    });
    expect(withUsageLocales({}, others).ar.ios.NSBluetoothAlwaysUsageDescription).toBe(
      USAGE.ar.bluetooth,
    );
  });

  it("needs the English strings and registers the mods it needs", () => {
    expect(() => plugin({ name: "a", slug: "a" }, {})).toThrow("give usage.en.bluetooth");
    const out = plugin({ name: "a", slug: "a" }, { usage: USAGE, isTapToPayEnabled: true });
    expect(Object.keys(out.mods.android).sort()).toEqual(["gradleProperties", "manifest"]);
    expect(Object.keys(out.mods.ios).sort()).toEqual([
      "entitlements",
      "infoPlist",
      "podfileProperties",
    ]);
    expect(out.locales.ar.ios.NSLocationWhenInUseUsageDescription).toBe(USAGE.ar.location);
  });
});
