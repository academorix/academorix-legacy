/*
 * The app's switches (ACA-1325, M0). A part that touches signing in, a session or what the phone
 * keeps ships with its switch off in production and on in development and staging, until the owner
 * turns it on for a build (`EXPO_PUBLIC_FLAGS_ON`). Expo inlines `EXPO_PUBLIC_*` at build time; none
 * of these values is secret.
 *
 *   EXPO_PUBLIC_APP_ENV     development | staging | production (unset or unknown reads as production)
 *   EXPO_PUBLIC_FLAGS_ON    comma list of flag keys to force on
 *   EXPO_PUBLIC_FLAGS_OFF   comma list of flag keys to force off (wins over on)
 *
 * An unset environment reads as production on purpose: a build that says nothing gets the
 * production defaults, never the preview's.
 */

/** Where a build runs. */
export type AppEnv = "development" | "staging" | "production";

/** Each flag's default per environment. */
const DEFAULTS = {
  /**
   * The biometric lock (board OversightSignInStates, frames 5 and 6): the app locks when it opens
   * on a kept session and after a short time away, and opens with Face ID, Touch ID, a fingerprint
   * or the phone's passcode. HIGH (a session gate): off in production.
   */
  "oversight-mobile.biometricUnlock": { development: true, staging: true, production: false },
} as const satisfies Record<string, Record<AppEnv, boolean>>;

/** A flag's key, as it is named in a build's environment and in the hand-over notes. */
export type FlagKey = keyof typeof DEFAULTS;

/** Every flag key, in the order they were added. */
export const FLAG_KEYS = Object.keys(DEFAULTS) as FlagKey[];

/**
 * Reads the build's environment name. Anything but `development` or `staging` is production.
 *
 * @param raw - The value of `EXPO_PUBLIC_APP_ENV`, if any.
 * @returns The environment the defaults are taken from.
 */
export function resolveAppEnv(raw: string | undefined): AppEnv {
  const value = raw?.trim().toLowerCase();
  return value === "development" || value === "staging" ? value : "production";
}

/**
 * Splits a comma list of flag keys, keeping only keys this app knows.
 *
 * @param raw - A comma list such as `"oversight-mobile.biometricUnlock, other"`.
 * @returns The known keys in the list.
 */
export function parseFlagList(raw: string | undefined): Set<FlagKey> {
  const known = new Set<string>(FLAG_KEYS);
  return new Set(
    (raw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is FlagKey => known.has(s)),
  );
}

/**
 * Works out every flag: the environment's default, then the forced-on list, then the forced-off
 * list (off wins).
 *
 * @param input - The environment and the two override lists, as the build gives them.
 * @returns Whether each flag is on.
 */
export function resolveFlags(input: {
  appEnv: AppEnv;
  on?: string;
  off?: string;
}): Record<FlagKey, boolean> {
  const on = parseFlagList(input.on);
  const off = parseFlagList(input.off);
  return Object.fromEntries(
    FLAG_KEYS.map((key) => [
      key,
      off.has(key) ? false : on.has(key) ? true : DEFAULTS[key][input.appEnv],
    ]),
  ) as Record<FlagKey, boolean>;
}

/** This build's environment. */
export const APP_ENV: AppEnv = resolveAppEnv(process.env.EXPO_PUBLIC_APP_ENV);

/** This build's flags. */
export const FLAGS: Readonly<Record<FlagKey, boolean>> = resolveFlags({
  appEnv: APP_ENV,
  on: process.env.EXPO_PUBLIC_FLAGS_ON,
  off: process.env.EXPO_PUBLIC_FLAGS_OFF,
});
