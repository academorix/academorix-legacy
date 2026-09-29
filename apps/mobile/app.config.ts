import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * `app.json` is the source of truth. This wrapper only changes it for a personal-team device
 * build (a free Apple ID), which can't sign push notifications or associated domains:
 *
 *   ACADEMORIX_SIGNING=personal APPLE_TEAM_ID=<team> npx expo run:ios --device
 *
 * That build uses its own bundle id so it never claims `app.academorix.mobile` for a personal
 * team. Every other build (EAS, simulators, CI) gets `app.json` unchanged.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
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
