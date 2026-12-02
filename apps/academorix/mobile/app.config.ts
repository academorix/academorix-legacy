import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import type { ConfigContext, ExpoConfig } from "expo/config";
import {
  type ConfigPlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withInfoPlist,
} from "expo/config-plugins";

// Inline on purpose: expo's config loader transpiles only this file, so a relative `.ts` import
// fails with "Cannot find module" and breaks `expo config` (EAS "Read app config").
/** Lets the app ask "is the UAE PASS app installed?" (BL 16.5): iOS URL schemes + Android package visibility. */
const UAE_PASS_IOS_SCHEMES = ["uaepass", "uaepassstg"];
const UAE_PASS_ANDROID_PACKAGES = ["ae.uaepass.mainapp", "ae.uaepass.mainapp.stg"];

const withUaePass: ConfigPlugin = (config) => {
  config = withInfoPlist(config, (c) => {
    const have = c.modResults.LSApplicationQueriesSchemes ?? [];
    c.modResults.LSApplicationQueriesSchemes = [...new Set([...have, ...UAE_PASS_IOS_SCHEMES])];
    return c;
  });
  return withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest;
    const queries = (m.queries ??= [{}]);
    const q = queries[0] as { package?: { $: { "android:name": string } }[] };
    const pkgs = (q.package ??= []);
    for (const name of UAE_PASS_ANDROID_PACKAGES)
      if (!pkgs.some((p) => p.$["android:name"] === name))
        pkgs.push({ $: { "android:name": name } });
    return c;
  });
};

/**
 * ML Kit reads one `com.google.mlkit.vision.DEPENDENCIES` meta-data. expo-camera declares
 * `barcode_ui` and the local subject-lift module `subject_segment`, so the Android manifest merge
 * fails; the app manifest wins over libraries, so declare the combined list here.
 * Add a model here when another module declares one.
 */
const ML_KIT_MODELS = ["barcode_ui", "subject_segment"];
const withMlKitModels: ConfigPlugin = (config) =>
  withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest;
    m.$["xmlns:tools"] ??= "http://schemas.android.com/tools";
    const app = m.application?.[0];
    if (!app) return c;
    const name = "com.google.mlkit.vision.DEPENDENCIES";
    const entry = {
      "android:name": name,
      "android:value": ML_KIT_MODELS.join(","),
      "tools:replace": "android:value",
    };
    const list = (app["meta-data"] ??= []);
    const i = list.findIndex((d) => d.$["android:name"] === name);
    if (i >= 0) list[i] = { $: entry } as (typeof list)[number];
    else list.push({ $: entry } as (typeof list)[number]);
    return c;
  });

/**
 * Device QA (ACA-75, apps/academorix/docs/src/internal/runbooks/mobile-release.md §4d): with ACADEMORIX_DEVICE_QA=1 the Android
 * prebuild gets the accessibility audit instrumentation test (device-qa/android/), its test
 * dependencies (AndroidX Test, UiAutomator, Google's Accessibility Test Framework) and a release
 * test build type, so the audit runs inside the same Release build the emulator pass installs.
 * Store builds never set the variable and stay untouched.
 */
const DEVICE_QA_MARKER = "// academorix device-qa (ACA-75)";
const DEVICE_QA_TEST_DEPENDENCIES = [
  "androidx.test:runner:1.6.2",
  "androidx.test.ext:junit:1.2.1",
  "androidx.test.uiautomator:uiautomator:2.3.0",
  "com.google.android.apps.common.testing.accessibility.framework:accessibility-test-framework:4.1.1",
];
export const deviceQaAppGradle = (gradle: string): string => {
  if (gradle.includes(DEVICE_QA_MARKER)) return gradle;
  const withRunner = gradle.replace(
    /\n([ \t]*)defaultConfig\s*\{/,
    (_, indent: string) =>
      `\n${indent}testBuildType "release"\n${indent}defaultConfig {\n` +
      `${indent}    testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"`,
  );
  if (withRunner === gradle)
    throw new Error("device QA: no defaultConfig block in app/build.gradle");
  const deps = DEVICE_QA_TEST_DEPENDENCIES.map((d) => `    androidTestImplementation "${d}"`);
  return `${withRunner.trimEnd()}\n\n${DEVICE_QA_MARKER}\ndependencies {\n${deps.join("\n")}\n}\n`;
};
const withDeviceQaAndroid: ConfigPlugin = (config) =>
  withDangerousMod(
    withAppBuildGradle(config, (c) => {
      if (c.modResults.language !== "groovy")
        throw new Error("device QA: expected a Groovy app/build.gradle");
      c.modResults.contents = deviceQaAppGradle(c.modResults.contents);
      return c;
    }),
    [
      "android",
      (c) => {
        const dir = join(
          c.modRequest.platformProjectRoot,
          "app/src/androidTest/java/app/academorix/mobile/deviceqa",
        );
        mkdirSync(dir, { recursive: true });
        copyFileSync(
          join(c.modRequest.projectRoot, "scripts/device-qa/android/AccessibilityAuditTest.kt"),
          join(dir, "AccessibilityAuditTest.kt"),
        );
        return c;
      },
    ],
  );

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
 * Native Google sign-in (src/functions/social-sign-in.function.ts, apps/academorix/docs/src/internal/adr/0009). iOS needs the reversed iOS OAuth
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
 * Error reporting (apps/academorix/docs/src/internal/adr/0008-sentry-mobile-errors.md): the Sentry SDK, pointed at any
 * Sentry-compatible server by its DSN — Figentra Errors, the self-hosted GlitchTip at errors.figentra.com (UAE),
 * apps/academorix/docs/src/internal/runbooks/glitchtip-errors.md. The SDK works from `EXPO_PUBLIC_SENTRY_DSN` alone; the config
 * plugin only adds the source-map upload to the native build, which needs `SENTRY_AUTH_TOKEN` (an
 * EAS secret, sensitive) plus `SENTRY_ORG` / `SENTRY_PROJECT`, and `SENTRY_URL` for the server
 * (e.g. https://errors.figentra.com/; unset = sentry-cli's own default). Without the token the
 * plugin is left out, so local and preview builds never fail on the upload.
 */
const sentryPluginOptions = (env: NodeJS.ProcessEnv): Record<string, string> => {
  const url = env.SENTRY_URL?.trim();
  return url ? { url: url.endsWith("/") ? url : `${url}/` } : {};
};
const sentryPlugin: NonNullable<ExpoConfig["plugins"]> = process.env.SENTRY_AUTH_TOKEN
  ? [["@sentry/react-native/expo", sentryPluginOptions(process.env)]]
  : [];

/**
 * Desk hardware on phones and tablets (ACA-2792 wave h4): the receipt printer and cash drawer Expo modules
 * (modules/receipt-printer, modules/cash-drawer) link vendor SDKs only for a build that lists them, through these
 * public build values (no secret):
 * - `ACADEMORIX_DESK_PRINTER_VENDORS` (`epson,star,sunmi,pax`) and `ACADEMORIX_DESK_DRAWER_VENDORS` (`sunmi,pax`);
 * - Epson and PAX on Android: `ACADEMORIX_DESK_EPSON_ANDROID_REPOSITORY` / `_COORDINATE`,
 *   `ACADEMORIX_DESK_PAX_ANDROID_REPOSITORY` / `_COORDINATE` (the vendors' portals, under their terms: owner steps);
 * - iOS frameworks: `ACADEMORIX_DESK_EPSON_IOS_FRAMEWORK`, `ACADEMORIX_DESK_STAR_IOS_FRAMEWORK` (paths where the build
 *   put Epson's libepos2 and Star's StarIO10 xcframeworks; an iOS family links only with its framework).
 * Only the `development-printer` EAS profile sets them (Star over TCP and the Sunmi built-in printer and drawer, from
 * Maven Central); every other build, production included, leaves both plugins out, so the modules compile alone and
 * every call refuses. The devices themselves stay off until the academy's Ops switch and the desk's own setting are on.
 */
const deskList = (name: string): string[] =>
  (process.env[name] ?? "")
    .split(",")
    .map((vendor) => vendor.trim())
    .filter((vendor) => vendor !== "");
const deskArtifact = (prefix: string): Record<string, string> => {
  const repository = process.env[`${prefix}_REPOSITORY`]?.trim();
  const coordinate = process.env[`${prefix}_COORDINATE`]?.trim();
  return { ...(repository ? { repository } : {}), ...(coordinate ? { coordinate } : {}) };
};
const deskFramework = (name: string): string | undefined => process.env[name]?.trim() || undefined;
/** iOS's local network purpose string for a network printer: English base, Arabic and Russian (ACA-2792). */
const DESK_LOCAL_NETWORK_USAGE = {
  en: "Academorix connects to the receipt printer on your academy's own network to print desk receipts.",
  ar: "يتصل أكاديموريكس بطابعة الإيصالات على شبكة أكاديميتك لطباعة إيصالات مكتب الاستقبال.",
  ru: "Academorix подключается к принтеру чеков в сети вашей академии, чтобы печатать чеки на стойке.",
};
/**
 * The card terminal (ACA-2792 wave h5): Stripe Terminal is linked only when `ACADEMORIX_DESK_CARD_TERMINAL=1` (the
 * `development-card-terminal` EAS profile); every other build, production included, leaves the plugin out, so the
 * `DeskCardTerminal` module compiles its off half and links no Stripe SDK. The Tap to Pay on iPhone entitlement is
 * written only with `ACADEMORIX_TAP_TO_PAY=1` and works only once Apple grants it to the bundle (an owner step,
 * ACA-479). Usage strings: English base, Arabic and Russian. Even linked, the card terminal stays off until the
 * academy's Ops switch is on, Stripe offers Terminal in the academy's country (not the UAE or Qatar today) and this
 * phone's own setting is on.
 */
const DESK_CARD_TERMINAL_USAGE = {
  en: {
    bluetooth: "Academorix uses Bluetooth to connect to the academy's card reader.",
    location:
      "Academorix uses your location so card payments at the desk are accepted where they happen.",
  },
  ar: {
    bluetooth: "يستخدم أكاديموريكس البلوتوث للاتصال بقارئ البطاقات في الأكاديمية.",
    location: "يستخدم أكاديموريكس موقعك لقبول المدفوعات بالبطاقة في مكتب الاستقبال حيث تتم.",
  },
  ru: {
    bluetooth: "Academorix использует Bluetooth для подключения к кард-ридеру академии.",
    location:
      "Academorix использует геолокацию, чтобы оплаты картой на стойке принимались там, где они проходят.",
  },
};
const cardTerminalPlugin = (): NonNullable<ExpoConfig["plugins"]> =>
  process.env.ACADEMORIX_DESK_CARD_TERMINAL === "1"
    ? [
        [
          "./modules/card-terminal/app.plugin.js",
          {
            usage: DESK_CARD_TERMINAL_USAGE,
            isTapToPayEnabled: process.env.ACADEMORIX_TAP_TO_PAY === "1",
          },
        ] satisfies [string, unknown],
      ]
    : [];
const deskHardwarePlugins = (): NonNullable<ExpoConfig["plugins"]> => {
  const printers = deskList("ACADEMORIX_DESK_PRINTER_VENDORS");
  const drawers = deskList("ACADEMORIX_DESK_DRAWER_VENDORS");
  const epsonFramework = deskFramework("ACADEMORIX_DESK_EPSON_IOS_FRAMEWORK");
  const starFramework = deskFramework("ACADEMORIX_DESK_STAR_IOS_FRAMEWORK");
  return [
    ...(printers.length > 0
      ? [
          [
            "./modules/receipt-printer/app.plugin.js",
            {
              vendors: printers,
              android: {
                epson: deskArtifact("ACADEMORIX_DESK_EPSON_ANDROID"),
                pax: deskArtifact("ACADEMORIX_DESK_PAX_ANDROID"),
              },
              ios: {
                ...(epsonFramework ? { epsonFramework } : {}),
                ...(starFramework ? { starFramework } : {}),
              },
              localNetworkUsage: DESK_LOCAL_NETWORK_USAGE,
            },
          ] satisfies [string, unknown],
        ]
      : []),
    ...(drawers.length > 0
      ? [
          [
            "./modules/cash-drawer/app.plugin.js",
            { vendors: drawers, android: { pax: deskArtifact("ACADEMORIX_DESK_PAX_ANDROID") } },
          ] satisfies [string, unknown],
        ]
      : []),
  ];
};

/**
 * Stripe PaymentSheet wallets. Google Pay is on; Apple Pay needs the owner's Apple Merchant ID
 * (`EXPO_PUBLIC_APPLE_MERCHANT_ID`, a public build value): with it the plugin gets the
 * merchantIdentifier and the iOS build the `com.apple.developer.in-app-payments` entitlement.
 * Empty = neither is set, so the build compiles and the sheet shows card (and Google Pay) only.
 */
const APPLE_MERCHANT_ID = process.env.EXPO_PUBLIC_APPLE_MERCHANT_ID ?? "";
const stripePlugin = (plugins: ExpoConfig["plugins"]): NonNullable<ExpoConfig["plugins"]> =>
  (plugins ?? []).map((p) =>
    Array.isArray(p) && p[0] === "@stripe/stripe-react-native"
      ? [
          p[0],
          {
            ...(p[1] as Record<string, unknown>),
            enableGooglePay: true,
            ...(APPLE_MERCHANT_ID ? { merchantIdentifier: APPLE_MERCHANT_ID } : {}),
          },
        ]
      : p,
  );

/**
 * The passkey relying party of each environment's API (ACA-2766), the same rp id as
 * services/platform/service-kit/env-config.ts `passkeyRpId` (pinned there by services/platform/service-kit/__tests__/passkey-rp-id.test.ts).
 * iOS lets the app use a passkey only for a domain in its `webcredentials:` entitlement, so a
 * build lists only the relying party of the API it talks to: a production build never claims a
 * staging relying party and the reverse. The Encore Cloud `staging` environment still shares
 * production's rp id (academorix.com) until the owner picks staging's own suffix (ACA-2790 step 3).
 */
export const PASSKEY_RP_BY_API: Readonly<Record<string, string>> = {
  "https://api.academorix.com": "academorix.com",
  "https://staging.api.academorix.com": "academorix.com",
  "https://api.academorix.online": "academorix.online",
};

/**
 * `associatedDomains` for a build: app.json's list with every `webcredentials:` entry replaced by
 * the relying party of `apiUrl` (EXPO_PUBLIC_API_URL, set per EAS environment). A build whose API
 * is not one of ours (a local Encore, unset) keeps app.json's list unchanged. Pure.
 */
export function passkeyAssociatedDomains(
  domains: readonly string[] | undefined,
  apiUrl: string | undefined,
): string[] | undefined {
  const rp = apiUrl ? PASSKEY_RP_BY_API[apiUrl.trim().replace(/\/+$/, "")] : undefined;
  if (!domains || !rp) return domains ? [...domains] : domains;
  return [...domains.filter((d) => !d.startsWith("webcredentials:")), `webcredentials:${rp}`];
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const app = config as ExpoConfig;
  // A function plugin is applied directly: ExpoConfig["plugins"] only types string entries.
  const built: ExpoConfig = withMlKitModels(
    withUaePass({
      ...app,
      plugins: [
        ...stripePlugin(app.plugins),
        ...sentryPlugin,
        ...googleSignIn(),
        ...deskHardwarePlugins(),
        ...cardTerminalPlugin(),
      ],
      ios: {
        ...app.ios,
        associatedDomains: passkeyAssociatedDomains(
          app.ios?.associatedDomains,
          process.env.EXPO_PUBLIC_API_URL,
        ),
        // NFC Tag Reading is off on iOS until the App ID has the capability (needs an Apple Admin);
        // the gate screen falls back to QR. Set ACADEMORIX_IOS_NFC=1 in the EAS env to turn it on.
        entitlements: {
          ...(process.env.ACADEMORIX_IOS_NFC === "1"
            ? app.ios?.entitlements
            : Object.fromEntries(
                Object.entries(app.ios?.entitlements ?? {}).filter(
                  ([k]) => !k.startsWith("com.apple.developer.nfc"),
                ),
              )),
          ...(APPLE_MERCHANT_ID
            ? { "com.apple.developer.in-app-payments": [APPLE_MERCHANT_ID] }
            : {}),
        },
        googleServicesFile: firebaseFile(
          process.env.GOOGLE_SERVICE_INFO_PLIST,
          "./GoogleService-Info.plist",
        ),
      },
      android: {
        ...app.android,
        googleServicesFile: firebaseFile(
          process.env.GOOGLE_SERVICES_JSON,
          "./google-services.json",
        ),
      },
    }),
  );
  const base = process.env.ACADEMORIX_DEVICE_QA === "1" ? withDeviceQaAndroid(built) : built;
  if (process.env.ACADEMORIX_SIGNING !== "personal") return base;

  return {
    ...base,
    name: `${base.name} Dev`,
    ios: {
      ...base.ios,
      bundleIdentifier: "app.academorix.mobile.dev",
      appleTeamId: process.env.APPLE_TEAM_ID,
      associatedDomains: [],
      // NFC Tag Reading and Apple Pay need a paid team; the gate falls back to QR, the sheet to card.
      entitlements: Object.fromEntries(
        Object.entries(base.ios?.entitlements ?? {}).filter(
          ([k]) =>
            !k.startsWith("com.apple.developer.nfc") && k !== "com.apple.developer.in-app-payments",
        ),
      ),
    },
    // expo-notifications adds the push entitlement (`aps-environment`), which personal teams
    // can't sign. The module stays in the binary; only remote push is unavailable.
    plugins: (base.plugins ?? []).filter(
      (p) => (Array.isArray(p) ? p[0] : p) !== "expo-notifications",
    ),
  };
};
