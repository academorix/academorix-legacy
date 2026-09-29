import { isStrictEnv, moduleFlags, resolveAppEnv } from "@academorix/api";

/*
 * Build-time configuration (Vite inlines these; none is secret).
 *
 *   VITE_APP_ENV        development (default) | staging | production
 *   VITE_MODULES_ON     optional: comma list of module keys to force on  (see MODULE_FLAGS)
 *   VITE_MODULES_OFF    optional: comma list of module keys to force off
 *
 * staging / production: no fixture data, ever (the http client is `strict`, the fixture code
 * is not in the bundle — vite.config.ts refuses to build without an API URL) and only the
 * pilot modules are on.
 */
export const APP_ENV = resolveAppEnv(import.meta.env.VITE_APP_ENV as string | undefined);

/** staging / production: refuse the fixture fallback; a missing backend is a config error. */
export const STRICT = isStrictEnv(APP_ENV);

/** Whether a module (a key of `MODULE_FLAGS`) is shown in this build. */
export const moduleOn = moduleFlags(APP_ENV, {
  on: import.meta.env.VITE_MODULES_ON as string | undefined,
  off: import.meta.env.VITE_MODULES_OFF as string | undefined,
});

/**
 * Why this build can't run, or null. In staging / production a build without an API origin is
 * a configuration error — the app shows it instead of quietly serving demo data
 * (vite.config.ts refuses to build one; this is the runtime backstop).
 */
export const CONFIG_ERROR: string | null =
  STRICT &&
  !(
    String(import.meta.env.VITE_API_MODE ?? "").toLowerCase() === "http" &&
    String(import.meta.env.VITE_API_URL ?? "").trim()
  )
    ? `VITE_API_MODE=http and VITE_API_URL are required when VITE_APP_ENV=${APP_ENV}.`
    : null;
