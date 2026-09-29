import { isStrictEnv, moduleFlags, resolveAppEnv } from "@academorix/api";

/*
 * Build-time configuration (Expo inlines `EXPO_PUBLIC_*`; none is secret).
 *
 *   EXPO_PUBLIC_APP_ENV      development (default) | staging | production
 *   EXPO_PUBLIC_MODULES_ON   optional: comma list of module keys to force on  (MODULE_FLAGS)
 *   EXPO_PUBLIC_MODULES_OFF  optional: comma list of module keys to force off
 *
 * staging / production: no fixture data, ever (the http client is `strict`, and lib/api.ts,
 * lib/identity.ts and lib/live.ts only `require` the fixture code behind the literal
 * `EXPO_PUBLIC_APP_ENV` checks Metro folds away) and only the pilot modules are on.
 */
export const APP_ENV = resolveAppEnv(process.env.EXPO_PUBLIC_APP_ENV);

/** staging / production: refuse the fixture fallback; a missing backend is a config error. */
export const STRICT = isStrictEnv(APP_ENV);

/** Whether a module (a key of `MODULE_FLAGS`) is shown in this build. */
export const moduleOn = moduleFlags(APP_ENV, {
  on: process.env.EXPO_PUBLIC_MODULES_ON,
  off: process.env.EXPO_PUBLIC_MODULES_OFF,
});

/**
 * Why this build can't run, or null. A staging / production build without an API origin is a
 * configuration error — the app shows it instead of quietly serving demo data.
 */
export const CONFIG_ERROR: string | null =
  STRICT &&
  !(
    String(process.env.EXPO_PUBLIC_API_MODE ?? "").toLowerCase() === "http" &&
    String(process.env.EXPO_PUBLIC_API_URL ?? "").trim()
  )
    ? `EXPO_PUBLIC_API_MODE=http and EXPO_PUBLIC_API_URL are required when EXPO_PUBLIC_APP_ENV=${APP_ENV}.`
    : null;
