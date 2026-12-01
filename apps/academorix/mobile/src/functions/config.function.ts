import { isStrictEnv, moduleFlags, resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { liveModules } from "./remote-config.function";

/*
 * Build-time configuration (Expo inlines `EXPO_PUBLIC_*`; none is secret).
 *
 *   EXPO_PUBLIC_APP_ENV       development (default) | staging | production
 *   EXPO_PUBLIC_API_URL       the Encore API origin; development defaults to
 *                             http://localhost:4000 (`encore run`), staging / production need it
 *   EXPO_PUBLIC_API_SERVICES  optional: which mapped services are switched on
 *   EXPO_PUBLIC_MODULES_ON    optional: comma list of module keys to force on  (MODULE_FLAGS)
 *   EXPO_PUBLIC_MODULES_OFF   optional: comma list of module keys to force off
 *
 * The app only ever talks to the API; staging / production show only the pilot modules.
 */
export const APP_ENV = resolveAppEnv(process.env.EXPO_PUBLIC_APP_ENV);

/** staging / production: a missing API URL is a config error; only pilot modules are on. */
export const STRICT = isStrictEnv(APP_ENV);

/**
 * Whether a module (a key of `MODULE_FLAGS`) is shown. Once a Member Config is known (spec 042,
 * src/functions/remote-config.function.ts) its enabled set — plan entitlement ∩ effective flags — replaces the
 * build-time default; the env lists still win. Display guidance: the API authorises each action.
 */
export const moduleOn = moduleFlags(
  APP_ENV,
  {
    on: process.env.EXPO_PUBLIC_MODULES_ON,
    off: process.env.EXPO_PUBLIC_MODULES_OFF,
  },
  liveModules,
);

/**
 * Why this build can't run, or null: a staging / production build without an API origin (or a
 * URL that isn't http(s)). The app shows it instead of any data.
 */
export const CONFIG_ERROR: string | null = (() => {
  const mode = resolveApiMode(
    process.env.EXPO_PUBLIC_API_URL,
    process.env.EXPO_PUBLIC_API_SERVICES,
    APP_ENV,
  );
  return mode.mode === "misconfigured" ? mode.reason : null;
})();
