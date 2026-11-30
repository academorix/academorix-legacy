// Academorix file contract:
// Purpose: the config plugin of the `DeskReceiptPrinter` Expo module: it writes the linked vendor families into
//          `gradle.properties` and `Podfile.properties.json` (the module's Gradle file and podspec compile only those
//          families and fetch only their SDKs), adds the vendors' Maven repositories, lets Android 11+ see the Sunmi
//          printer service, and sets iOS's local network purpose string (English base, other languages through the
//          app's locales) for network printers.
// Boundary: build time only, run by `expo prebuild`; it edits generated files and the app config, never the app's
//           source. `app.config.ts` adds it only for a build that lists vendors (the `development-printer` EAS
//           profile); every other build, production included, never runs it. An iOS family links only with its vendor
//           framework given (Epson's and Star's come from the vendors, owner steps). An unknown family or a repository
//           that is not https throws at prebuild. It reads no environment and holds no secret. Plain CommonJS: Expo's
//           config loader transpiles only app.config.ts.
// Runtime: node (Expo CLI)
// Governing contract: ACA-2792 wave h4 (iOS needs the local-network permission string; one EAS dev build profile);
//                     ADR 0052 (copied from Stackra native-receipt-printer `plugin/`, see NOTICE).
const {
  withAndroidManifest,
  withGradleProperties,
  withInfoPlist,
  withPodfileProperties,
  withProjectBuildGradle,
} = require("expo/config-plugins");

/** The families each platform can link: Epson and Star have iOS SDKs; Sunmi and PAX are Android terminals. */
const PLATFORMS = Object.freeze({
  android: Object.freeze(["epson", "star", "sunmi", "pax"]),
  ios: Object.freeze(["epson", "star"]),
});

/** The Gradle and Podfile property keys `android/build.gradle` and `ios/DeskReceiptPrinter.podspec` read. */
const PROPERTY = Object.freeze({
  vendors: "academorix.receiptPrinter.vendors",
  artifact: (vendor) => `academorix.receiptPrinter.${vendor}Artifact`,
  framework: (vendor) => `academorix.receiptPrinter.${vendor}Framework`,
});

/** The Sunmi printer service Android 11+ must be allowed to see. */
const SUNMI_PRINTER_SERVICE = "woyou.aidlservice.jiuiv5";

/** The opening of the generated build file's project-wide repositories block. */
const ALL_PROJECTS = /allprojects\s*\{\s*repositories\s*\{/;

/** The families `platform` links for `props`: Android every asked family; iOS those whose framework is given. */
function linkedVendors(props, platform) {
  const asked = props.vendors ?? [];
  for (const vendor of asked)
    if (!PLATFORMS.android.includes(vendor))
      throw new Error(`DeskReceiptPrinter: unknown vendor "${String(vendor)}"`);
  return PLATFORMS[platform].filter(
    (vendor) =>
      asked.includes(vendor) &&
      (platform === "android" || typeof props.ios?.[`${vendor}Framework`] === "string"),
  );
}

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

/** `buildGradle` with each of `urls` listed once as a Maven repository; only https. */
function addMavenRepositories(buildGradle, urls) {
  const missing = urls.filter((url) => {
    if (!url.startsWith("https://"))
      throw new Error(`DeskReceiptPrinter: repository "${url}" is not https`);
    return !buildGradle.includes(url);
  });
  if (missing.length === 0) return buildGradle;
  const lines = missing.map((url) => `\n    maven { url "${url}" }`).join("");
  return buildGradle.replace(ALL_PROJECTS, (opening) => `${opening}${lines}`);
}

/** Adds `packageName` once to the parsed manifest's `<queries>`. */
function addPackageQuery(androidManifest, packageName) {
  const queries = (androidManifest.manifest.queries ??= []);
  const listed = queries.some((query) =>
    (query.package ?? []).some((entry) => entry.$["android:name"] === packageName),
  );
  if (!listed) queries.push({ package: [{ $: { "android:name": packageName } }] });
  return androidManifest;
}

/** `locales` with `text` as each language's local network purpose string (object entries only). */
function withLocalNetworkLocales(locales, texts) {
  const next = { ...locales };
  for (const [code, text] of Object.entries(texts)) {
    const entry = next[code];
    if (entry !== undefined && (entry === null || typeof entry !== "object")) continue;
    next[code] = {
      ...entry,
      ios: { ...entry?.ios, NSLocalNetworkUsageDescription: text },
    };
  }
  return next;
}

/** Links the listed receipt printer families into the app's native build. */
const withDeskReceiptPrinter = (config, props = {}) => {
  const android = linkedVendors(props, "android");
  const ios = linkedVendors(props, "ios");

  let next = withGradleProperties(config, (mod) => {
    const entries = { [PROPERTY.vendors]: android.join(",") };
    for (const vendor of android) {
      const coordinate = props.android?.[vendor]?.coordinate;
      if (typeof coordinate === "string") entries[PROPERTY.artifact(vendor)] = coordinate;
    }
    mod.modResults = setGradleProperties(mod.modResults, entries);
    return mod;
  });

  const repositories = android.flatMap((vendor) => props.android?.[vendor]?.repository ?? []);
  if (repositories.length > 0)
    next = withProjectBuildGradle(next, (mod) => {
      mod.modResults.contents = addMavenRepositories(mod.modResults.contents, repositories);
      return mod;
    });

  if (android.includes("sunmi"))
    next = withAndroidManifest(next, (mod) => {
      addPackageQuery(mod.modResults, SUNMI_PRINTER_SERVICE);
      return mod;
    });

  next = withPodfileProperties(next, (mod) => {
    mod.modResults[PROPERTY.vendors] = ios.join(",");
    for (const vendor of ios)
      mod.modResults[PROPERTY.framework(vendor)] = props.ios[`${vendor}Framework`];
    return mod;
  });

  const usage = props.localNetworkUsage;
  if (ios.length > 0 && typeof usage?.en === "string") {
    const { en, ...others } = usage;
    next = withInfoPlist(next, (mod) => {
      mod.modResults.NSLocalNetworkUsageDescription = en;
      return mod;
    });
    next = { ...next, locales: withLocalNetworkLocales(next.locales ?? {}, others) };
  }

  return next;
};

module.exports = withDeskReceiptPrinter;
module.exports.linkedVendors = linkedVendors;
module.exports.setGradleProperties = setGradleProperties;
module.exports.addMavenRepositories = addMavenRepositories;
module.exports.addPackageQuery = addPackageQuery;
module.exports.withLocalNetworkLocales = withLocalNetworkLocales;
module.exports.PROPERTY = PROPERTY;
