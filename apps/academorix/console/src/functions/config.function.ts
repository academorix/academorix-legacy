import { isStrictEnv, moduleFlags, resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

import { liveModules } from "./remote-config.function";

/*
 * Build-time configuration (Vite inlines these; none is secret).
 *
 *   VITE_APP_ENV        development (default) | staging | production
 *   VITE_API_URL        the Encore API origin; development defaults to http://localhost:4000
 *                       (`encore run`), staging / production require it
 *   VITE_API_SERVICES   optional: which mapped services are switched on (`all` or a comma list)
 *   VITE_MODULES_ON     optional: comma list of module keys to force on  (see MODULE_FLAGS)
 *   VITE_MODULES_OFF    optional: comma list of module keys to force off
 *
 * Every build talks only to the API; staging / production show only the pilot modules.
 */
// Vite gives the build its env object; under node:test there is none, so the defaults apply.
const env: Record<string, string | undefined> =
  (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const APP_ENV = resolveAppEnv(env.VITE_APP_ENV as string | undefined);

/**
 * The console build's version, sent with a support ticket (spec 046, 6.4). Set by CI as
 * `VITE_APP_VERSION` (a release tag or commit); local builds report the environment instead.
 */
export const APP_VERSION: string =
  (env.VITE_APP_VERSION as string | undefined) || `console-${APP_ENV}`;

/** staging / production: a missing API URL is a config error; only pilot modules are on. */
export const STRICT = isStrictEnv(APP_ENV);

/** Which backend this build talks to (see `resolveApiMode`). */
export const API_MODE = resolveApiMode(
  env.VITE_API_URL as string | undefined,
  env.VITE_API_SERVICES as string | undefined,
  APP_ENV,
);

/**
 * Whether a module (a key of `MODULE_FLAGS`) is shown. Once a Member Config is known (spec 042,
 * lib/remote-config.ts) its enabled set — plan entitlement ∩ effective flags — replaces the
 * build-time default; `VITE_MODULES_OFF` / `VITE_MODULES_ON` still win. Display guidance only:
 * the API authorises every action.
 */
export const moduleOn = moduleFlags(
  APP_ENV,
  {
    on: env.VITE_MODULES_ON as string | undefined,
    off: env.VITE_MODULES_OFF as string | undefined,
  },
  liveModules,
);

/**
 * Why this build can't run, or null: a staging / production build without an API origin (or
 * a URL that isn't http(s)). The app shows it instead of any data (vite.config.ts refuses to
 * build one; this is the runtime backstop).
 */
export const CONFIG_ERROR: string | null =
  API_MODE.mode === "misconfigured" ? API_MODE.reason : null;
