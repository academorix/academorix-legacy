import { isStrictEnv, moduleFlags, resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";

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
export const APP_ENV = resolveAppEnv(import.meta.env.VITE_APP_ENV as string | undefined);

/** staging / production: a missing API URL is a config error; only pilot modules are on. */
export const STRICT = isStrictEnv(APP_ENV);

/** Which backend this build talks to (see `resolveApiMode`). */
export const API_MODE = resolveApiMode(
  import.meta.env.VITE_API_URL as string | undefined,
  import.meta.env.VITE_API_SERVICES as string | undefined,
  APP_ENV,
);

/** Whether a module (a key of `MODULE_FLAGS`) is shown in this build. */
export const moduleOn = moduleFlags(APP_ENV, {
  on: import.meta.env.VITE_MODULES_ON as string | undefined,
  off: import.meta.env.VITE_MODULES_OFF as string | undefined,
});

/**
 * Why this build can't run, or null: a staging / production build without an API origin (or
 * a URL that isn't http(s)). The app shows it instead of any data (vite.config.ts refuses to
 * build one; this is the runtime backstop).
 */
export const CONFIG_ERROR: string | null =
  API_MODE.mode === "misconfigured" ? API_MODE.reason : null;

/**
 * Live Boards (spec 047 Phase 2): Coach Studio boards co-edited over `/studio/sync`.
 * `VITE_LIVE_BOARDS=on|off`; default on in development, off in staging / production.
 * INTEGRATION(042): superseded by the `collaboration.liveBoards` flag (`GET /me/config`).
 */
const liveBoardsEnv = import.meta.env.VITE_LIVE_BOARDS as string | undefined;
export const LIVE_BOARDS_DEFAULT: boolean =
  liveBoardsEnv === "on" ? true : liveBoardsEnv === "off" ? false : !STRICT;
