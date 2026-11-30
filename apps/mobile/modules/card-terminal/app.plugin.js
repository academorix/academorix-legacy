// Academorix file contract:
// Purpose: the config plugin of the `DeskCardTerminal` Expo module: it links Stripe Terminal into the native build
//          (`academorix.cardTerminal.stripeTerminal` in gradle.properties and Podfile.properties.json, read by the
//          module's Gradle file and pod), adds the Bluetooth and location usage strings (English base, Arabic and
//          Russian) and the `bluetooth-central` background mode on iOS, the Tap to Pay on iPhone entitlement only when
//          asked, and the Android Bluetooth, location and NFC permissions with NFC and Bluetooth LE as not required.
// Boundary: build time only, run by `expo prebuild`; it edits generated files and never the app's source.
//           `app.config.ts` adds it only for a build that turns the card terminal on (`ACADEMORIX_DESK_CARD_TERMINAL=1`,
//           the `development-card-terminal` EAS profile); every other build, production included, leaves it out, so
//           the module compiles its off half and links no Stripe SDK. The Tap to Pay entitlement is Apple's to grant
//           (an owner step, ACA-479): `isTapToPayEnabled` writes it only when the build asks. No secret. Plain
//           CommonJS: Expo's config loader transpiles only app.config.ts.
// Runtime: node (Expo CLI)
// Governing contract: ACA-2792 wave h5 (Bluetooth and location prompts; one EAS dev build profile; production links no
//                     Stripe Terminal); ADR 0052 (copied from Stackra native-card-terminal `plugin/`, see NOTICE).
const {
  withAndroidManifest,
  withEntitlementsPlist,
  withGradleProperties,
  withInfoPlist,
  withPodfileProperties,
} = require("expo/config-plugins");

/** The property key the module's Gradle file and pod read. */
const PROPERTY = "academorix.cardTerminal.stripeTerminal";

/** The fixed entries the plugin writes, from Stripe Terminal's public SDK requirements. */
const CARD_TERMINAL_PLUGIN = Object.freeze({
  backgroundMode: "bluetooth-central",
  tapToPayEntitlement: "com.apple.developer.proximity-reader.payment.acceptance",
  /** Each Android permission, with the last SDK level it applies to where it is a legacy one. */
  androidPermissions: Object.freeze([
    Object.freeze({ name: "android.permission.BLUETOOTH", maxSdkVersion: "30" }),
    Object.freeze({ name: "android.permission.BLUETOOTH_ADMIN", maxSdkVersion: "30" }),
    Object.freeze({ name: "android.permission.BLUETOOTH_SCAN" }),
    Object.freeze({ name: "android.permission.BLUETOOTH_CONNECT" }),
    Object.freeze({ name: "android.permission.ACCESS_COARSE_LOCATION" }),
    Object.freeze({ name: "android.permission.ACCESS_FINE_LOCATION" }),
    Object.freeze({ name: "android.permission.NFC" }),
  ]),
  /** Hardware the app uses but does not require, so the store does not hide it from phones without it. */
  androidFeatures: Object.freeze(["android.hardware.nfc", "android.hardware.bluetooth_le"]),
});

/** `items` (Expo's gradle.properties lines) with each of `entries` set in place or appended. */
function setGradleProperties(items, entries) {
  const pending = new Map(Object.entries(entries));
  const next = items.map((item) => {
    if (item.type !== "property" || !pending.has(item.key)) return item;
    const value = pending.get(item.key) ?? "";
    pending.delete(item.key);
    return { type: "property", key: item.key, value };
  });
  for (const [key, value] of pending) next.push({ type: "property", key, value });
  return next;
}

/** The plist with the usage strings (the app's own string wins) and the background mode, added once. Pure. */
function applyIosInfoPlist(plist, usage) {
  const modes = Array.isArray(plist.UIBackgroundModes) ? plist.UIBackgroundModes : [];
  return {
    ...plist,
    NSBluetoothAlwaysUsageDescription: plist.NSBluetoothAlwaysUsageDescription ?? usage.bluetooth,
    NSLocationWhenInUseUsageDescription:
      plist.NSLocationWhenInUseUsageDescription ?? usage.location,
    UIBackgroundModes: modes.includes(CARD_TERMINAL_PLUGIN.backgroundMode)
      ? [...modes]
      : [...modes, CARD_TERMINAL_PLUGIN.backgroundMode],
  };
}

/** The entitlements with Tap to Pay only when the build asks for it. Pure. */
function applyIosEntitlements(entitlements, isTapToPayEnabled) {
  if (isTapToPayEnabled !== true) return { ...entitlements };
  return { ...entitlements, [CARD_TERMINAL_PLUGIN.tapToPayEntitlement]: true };
}

/** Adds the card terminal's permissions and features to the parsed manifest, each once. */
function applyAndroidManifest(androidManifest) {
  const permissions = (androidManifest.manifest["uses-permission"] ??= []);
  for (const permission of CARD_TERMINAL_PLUGIN.androidPermissions) {
    if (permissions.some((element) => element.$["android:name"] === permission.name)) continue;
    permissions.push({
      $: {
        "android:name": permission.name,
        ...(permission.maxSdkVersion ? { "android:maxSdkVersion": permission.maxSdkVersion } : {}),
      },
    });
  }
  const features = (androidManifest.manifest["uses-feature"] ??= []);
  for (const name of CARD_TERMINAL_PLUGIN.androidFeatures) {
    if (features.some((element) => element.$["android:name"] === name)) continue;
    features.push({ $: { "android:name": name, "android:required": "false" } });
  }
  return androidManifest;
}

/** `locales` with each language's Bluetooth and location purpose strings (object entries only). */
function withUsageLocales(locales, texts) {
  const next = { ...locales };
  for (const [code, text] of Object.entries(texts)) {
    const entry = next[code];
    if (entry !== undefined && (entry === null || typeof entry !== "object")) continue;
    next[code] = {
      ...entry,
      ios: {
        ...entry?.ios,
        NSBluetoothAlwaysUsageDescription: text.bluetooth,
        NSLocationWhenInUseUsageDescription: text.location,
      },
    };
  }
  return next;
}

/** Links Stripe Terminal into the app's native build with its permissions. */
const withDeskCardTerminal = (config, props = {}) => {
  const usage = props.usage ?? {};
  if (typeof usage.en?.bluetooth !== "string" || typeof usage.en?.location !== "string")
    throw new Error("DeskCardTerminal: give usage.en.bluetooth and usage.en.location");
  const { en, ...others } = usage;

  let next = withGradleProperties(config, (mod) => {
    mod.modResults = setGradleProperties(mod.modResults, { [PROPERTY]: "true" });
    return mod;
  });
  next = withPodfileProperties(next, (mod) => {
    mod.modResults[PROPERTY] = "true";
    return mod;
  });
  next = withInfoPlist(next, (mod) => {
    mod.modResults = applyIosInfoPlist(mod.modResults, en);
    return mod;
  });
  next = withEntitlementsPlist(next, (mod) => {
    mod.modResults = applyIosEntitlements(mod.modResults, props.isTapToPayEnabled);
    return mod;
  });
  next = withAndroidManifest(next, (mod) => {
    applyAndroidManifest(mod.modResults);
    return mod;
  });
  return { ...next, locales: withUsageLocales(next.locales ?? {}, others) };
};

module.exports = withDeskCardTerminal;
module.exports.PROPERTY = PROPERTY;
module.exports.CARD_TERMINAL_PLUGIN = CARD_TERMINAL_PLUGIN;
module.exports.setGradleProperties = setGradleProperties;
module.exports.applyIosInfoPlist = applyIosInfoPlist;
module.exports.applyIosEntitlements = applyIosEntitlements;
module.exports.applyAndroidManifest = applyAndroidManifest;
module.exports.withUsageLocales = withUsageLocales;
