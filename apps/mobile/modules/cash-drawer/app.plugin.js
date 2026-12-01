// Academorix file contract:
// Purpose: the config plugin of the `DeskCashDrawer` Expo module: it writes the linked drawer port families into
//          `gradle.properties` (the module's Gradle file compiles only those families and fetches only their SDKs),
//          adds the vendors' Maven repositories, and lets Android 11+ see the Sunmi printer service that drives the
//          drawer.
// Boundary: build time only, run by `expo prebuild`; it edits generated files and never the app's source.
//           `app.config.ts` adds it only for a build that lists drawer vendors (the `development-printer` EAS profile).
//           iOS needs nothing: it has no drawer port family, and a drawer on an Epson or Star printer opens through the
//           receipt printer. An unknown family or a repository that is not https throws at prebuild. No secret. Plain
//           CommonJS: Expo's config loader transpiles only app.config.ts.
// Runtime: node (Expo CLI)
// Governing contract: ACA-2792 wave h4 (one EAS dev build profile); ADR 0052 (copied from Stackra native-cash-drawer
//                     `plugin/`, see NOTICE).
const {
  withAndroidManifest,
  withGradleProperties,
  withProjectBuildGradle,
} = require("expo/config-plugins");

/** The drawer port families Android can link. */
const FAMILIES = Object.freeze(["sunmi", "pax"]);

/** The Gradle property keys `android/build.gradle` reads. */
const PROPERTY = Object.freeze({
  vendors: "academorix.cashDrawer.vendors",
  artifact: (vendor) => `academorix.cashDrawer.${vendor}Artifact`,
});

/** The Sunmi printer service Android 11+ must be allowed to see. */
const SUNMI_PRINTER_SERVICE = "woyou.aidlservice.jiuiv5";

/** The opening of the generated build file's project-wide repositories block. */
const ALL_PROJECTS = /allprojects\s*\{\s*repositories\s*\{/;

/** The families `props` links, each once, in the table's order. */
function linkedVendors(props) {
  const asked = props.vendors ?? [];
  for (const vendor of asked)
    if (!FAMILIES.includes(vendor))
      throw new Error(`DeskCashDrawer: unknown vendor "${String(vendor)}"`);
  return FAMILIES.filter((vendor) => asked.includes(vendor));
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
      throw new Error(`DeskCashDrawer: repository "${url}" is not https`);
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

/** Links the listed drawer port families into the app's Android build. */
const withDeskCashDrawer = (config, props = {}) => {
  const vendors = linkedVendors(props);

  let next = withGradleProperties(config, (mod) => {
    const entries = { [PROPERTY.vendors]: vendors.join(",") };
    for (const vendor of vendors) {
      const coordinate = props.android?.[vendor]?.coordinate;
      if (typeof coordinate === "string") entries[PROPERTY.artifact(vendor)] = coordinate;
    }
    mod.modResults = setGradleProperties(mod.modResults, entries);
    return mod;
  });

  const repositories = vendors.flatMap((vendor) => props.android?.[vendor]?.repository ?? []);
  if (repositories.length > 0)
    next = withProjectBuildGradle(next, (mod) => {
      mod.modResults.contents = addMavenRepositories(mod.modResults.contents, repositories);
      return mod;
    });

  if (vendors.includes("sunmi"))
    next = withAndroidManifest(next, (mod) => {
      addPackageQuery(mod.modResults, SUNMI_PRINTER_SERVICE);
      return mod;
    });

  return next;
};

module.exports = withDeskCashDrawer;
module.exports.linkedVendors = linkedVendors;
module.exports.setGradleProperties = setGradleProperties;
module.exports.addMavenRepositories = addMavenRepositories;
module.exports.addPackageQuery = addPackageQuery;
module.exports.PROPERTY = PROPERTY;
