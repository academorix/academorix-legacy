/**
 * Google Play Families policy SDK rules (row 15.3, src/content/store/play-console.md section 5a).
 *
 * The audience includes under-13s, so the build may not carry an ads / attribution SDK (those must be
 * on Google's Families Self-Certified Ads SDK list, and we ship none) or an SDK that reads hardware
 * identifiers, and the two SDKs that send data (Sentry, PostHog) must keep their child-safe options.
 */

/** Ads, attribution and device-identifier SDKs: adding one needs a Families-policy review first. */
export const DENIED_SDKS = [
  /google-mobile-ads/,
  /admob/,
  /fbsdk/,
  /^react-native-facebook/,
  /appsflyer/,
  /adjust/,
  /^react-native-branch$/,
  /singular/,
  /kochava/,
  /applovin/,
  /unity-ads/,
  /ironsource/,
  /^@react-native-firebase\/analytics$/,
  /^@react-native-firebase\/in-app-messaging$/,
  /^expo-tracking-transparency$/,
  /^expo-ads-/,
  /^react-native-device-info$/,
  /^expo-observe$/, // device model, locale, battery, network + install id; ADR 0028
  /^expo-app-metrics$/,
];

/** Option literals that must stay in each source file (the Families verdict in 5a rests on them). */
export const REQUIRED_OPTIONS = {
  "src/functions/error-reporting.function.ts": [
    "sendDefaultPii: false",
    "attachScreenshot: false",
    "attachViewHierarchy: false",
    "tracesSampleRate: 0",
  ],
  "src/components/analytics/analytics.tsx": [
    "defaultOptIn: false",
    "captureAppLifecycleEvents: false",
    "enableSessionReplay: false",
    "preloadFeatureFlags: false",
    "disableRemoteFeatureFlags: true",
    "disableSurveys: true",
  ],
};

/**
 * @param {{ deps: string[]; sources: Record<string, string | undefined> }} input
 * @returns {string[]} errors, empty when the build passes
 */
export function checkFamiliesSdks({ deps, sources }) {
  const errors = [];
  for (const d of deps)
    if (DENIED_SDKS.some((re) => re.test(d)))
      errors.push(`${d} is an ads / attribution / device-id SDK; Families policy review needed`);
  for (const [file, options] of Object.entries(REQUIRED_OPTIONS)) {
    const src = sources[file];
    if (src === undefined) {
      errors.push(`${file} not found`);
      continue;
    }
    for (const o of options) if (!src.includes(o)) errors.push(`${file} must keep \`${o}\``);
  }
  return errors;
}
