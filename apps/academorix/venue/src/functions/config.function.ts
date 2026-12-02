import { isStrictEnv, resolveAppEnv } from "@academorix/api";
import { resolveApiMode } from "@academorix/api/http";
import { resolveWorkspaceApex } from "@academorix/tenancy/host";

/*
 * Build-time configuration (Vite inlines these; none is secret). The names are the console's, so one environment
 * file configures both builds.
 *
 *   VITE_APP_ENV          development (default) | staging | production
 *   VITE_API_URL          the Encore API origin; development defaults to http://localhost:4000 (`encore run`),
 *                         staging and production require it (vite.config.ts refuses to build one without it)
 *   VITE_API_SERVICES     optional: which mapped services are switched on (`all` or a comma list)
 *   VITE_API_SAME_ORIGIN  `1` on a workers.dev build whose Worker serves the API on its own origin
 *   VITE_CONSOLE_APEX     optional: the base domain workspaces live under
 */

// Vite gives the build its env object; under node:test there is none, so the defaults apply.
const env: Record<string, string | undefined> =
  (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const APP_ENV = resolveAppEnv(env.VITE_APP_ENV);

/** Sent with a bootstrap request. Set by CI as `VITE_APP_VERSION`; local builds report the environment instead. */
export const APP_VERSION: string = env.VITE_APP_VERSION || `venue-${APP_ENV}`;

/** staging / production: a missing API URL is a config error. */
export const STRICT = isStrictEnv(APP_ENV);

/** Which backend this build talks to (see `resolveApiMode`). */
export const API_MODE = resolveApiMode(env.VITE_API_URL, env.VITE_API_SERVICES, APP_ENV);

/** The `VITE_API_SAME_ORIGIN` flag, when set. */
export const SAME_ORIGIN_FLAG: string | undefined = env.VITE_API_SAME_ORIGIN;

/** The apex workspaces live under ("" = this environment offers no workspace hosts). */
export const CONSOLE_APEX: string = resolveWorkspaceApex(env);

/**
 * Why this build can't run, or null: a staging / production build without an API origin (or a URL that isn't
 * http(s)). The app shows it instead of any data; vite.config.ts refuses to build one, this is the runtime backstop.
 */
export const CONFIG_ERROR: string | null =
  API_MODE.mode === "misconfigured" ? API_MODE.reason : null;
