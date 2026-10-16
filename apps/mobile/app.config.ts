import { existsSync } from "node:fs";

import type { ConfigContext, ExpoConfig } from "expo/config";

import withUaePass from "./plugins/with-uae-pass";

/**
 * `app.json` is the source of truth. This wrapper only changes it for a personal-team device
 * build (a free Apple ID), which can't sign push notifications or associated domains:
 *
 *   ACADEMORIX_SIGNING=personal APPLE_TEAM_ID=<team> npx expo run:ios --device
 *
 * That build uses its own bundle id so it never claims `app.academorix.mobile` for a personal
 * team. Every other build (EAS, simulators, CI) gets `app.json` unchanged.
 */
/**
 * Firebase client config (FCM on Android; project `academorix`). Not a secret, but kept out of
 * git: EAS builds get it from the file env vars GOOGLE_SERVICES_JSON / GOOGLE_SERVICE_INFO_PLIST,
 * local builds from copies next to this file (gitignored).
 */
const firebaseFile = (fromEnv: string | undefined, local: string) =>
  fromEnv ?? (existsSync(local) ? local : undefined);

/**
 * Native Google sign-in (lib/social-sign-in.ts, docs/adr/0009). iOS needs the reversed iOS OAuth
 * client id as a URL scheme, set per EAS environment (`GOOGLE_IOS_URL_SCHEME`, public). Without
 * it the plugin is left out and the app hides the Google button on iOS; Android needs no scheme.
 */
const googleSignIn = (): NonNullable<ExpoConfig["plugins"]> => {
  const iosUrlScheme = process.env.GOOGLE_IOS_URL_SCHEME;
  // The option-less form is the Firebase variant (it rewrites Gradle); never use it here. The
  // native module is autolinked either way; the plugin only adds the iOS URL scheme.
  return iosUrlScheme ? [["@react-native-google-signin/google-signin", { iosUrlScheme }]] : [];
};

/**
 * Sentry (docs/adr/0008-sentry-mobile-errors.md). The SDK works from `EXPO_PUBLIC_SENTRY_DSN`
 * alone; the config plugin only adds the source-map upload to the native build, which needs
 * `SENTRY_AUTH_TOKEN` (an EAS secret, sensitive) plus `SENTRY_ORG` / `SENTRY_PROJECT`. Without
 * the token the plugin is left out, so local and preview builds never fail on the upload.
 */
const sentryPlugin: NonNullable<ExpoConfig["plugins"]> = process.env.SENTRY_AUTH_TOKEN
  ? [["@sentry/react-native/expo", { url: "https://sentry.io/" }]]
  : [];

/**
 * Apple Pay in Stripe's payment sheet (lib/stripe.ts, docs/adr/0012). The merchant id
 * (`merchant.…`, created in the Apple Developer account and registered with Stripe) is public and
 * set per EAS environment as `EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID`; the JS reads the same value.
 * Without it the plugin adds no Apple Pay entitlement (so builds whose provisioning profile lacks
 * the capability still sign) and the sheet offers Google Pay and cards only.
 */
const withApplePay = (plugins: NonNullable<ExpoConfig["plugins"]>) => {
  const merchantIdentifier = process.env.EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID;
  return plugins.map((p) =>
    Array.isArray(p) && p[0] === "@stripe/stripe-react-native" && merchantIdentifier
      ? ([p[0], { ...(p[1] as object), merchantIdentifier }] as [string, object])
      : p,
  );
};

export default ({ config }: ConfigContext): ExpoConfig => {
  const app = config as ExpoConfig;
  const base: ExpoConfig = {
    ...app,
    plugins: [...withApplePay(app.plugins ?? []), ...sentryPlugin, ...googleSignIn(), withUaePass],
    ios: {
      ...app.ios,
      googleServicesFile: firebaseFile(
        process.env.GOOGLE_SERVICE_INFO_PLIST,
        "./GoogleService-Info.plist",
      ),
    },
    android: {
      ...app.android,
      googleServicesFile: firebaseFile(process.env.GOOGLE_SERVICES_JSON, "./google-services.json"),
    },
  };
  if (process.env.ACADEMORIX_SIGNING !== "personal") return base;

  return {
    ...base,
    name: `${base.name} Dev`,
    ios: {
      ...base.ios,
      bundleIdentifier: "app.academorix.mobile.dev",
      appleTeamId: process.env.APPLE_TEAM_ID,
      associatedDomains: [],
    },
    // expo-notifications adds the push entitlement (`aps-environment`), which personal teams
    // can't sign. The module stays in the binary; only remote push is unavailable.
    plugins: (base.plugins ?? []).filter(
      (p) => (Array.isArray(p) ? p[0] : p) !== "expo-notifications",
    ),
  };
};
