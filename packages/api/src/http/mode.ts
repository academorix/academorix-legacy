/*
 * `fixture | http` from an app's env (`VITE_API_MODE` / `EXPO_PUBLIC_API_MODE`). In
 * development, anything but an explicit `http` with a URL is `fixture`, so a missing or
 * mistyped variable never points an app at a backend by accident. `…_API_SERVICES` (optional)
 * widens which mapped services go over http: `all`, or a comma list (`tenancy,identity,audit,people`).
 *
 * In staging and production (`env`, from `…_APP_ENV`) the rule flips: demo data must never
 * reach a real academy, so a missing or mistyped variable is a `misconfigured` build — the app
 * shows a configuration error — and an http build is `strict` (the client refuses the fixture
 * fallback; see `createHttpClient`).
 */

import { isStrictEnv, type AppEnv } from "../flags";

export type ApiMode =
  | { mode: "fixture" }
  | {
      mode: "http";
      /** API origin without a trailing slash, e.g. `http://localhost:4000`. */
      baseURL: string;
      /** Undefined = `DEFAULT_HTTP_SERVICES`. */
      services?: readonly string[] | "all";
      /** staging / production: no fixture fallback, ever. */
      strict: boolean;
    }
  | {
      /** A staging / production build without a usable backend URL. Never falls back to fixtures. */
      mode: "misconfigured";
      reason: string;
    };

export function resolveApiMode(
  mode: string | undefined,
  url: string | undefined,
  services?: string | undefined,
  env: AppEnv = "development",
): ApiMode {
  const strict = isStrictEnv(env);
  if (mode?.trim().toLowerCase() !== "http") {
    if (strict)
      return {
        mode: "misconfigured",
        reason: `The API mode must be "http" in ${env} (it is ${mode?.trim() ? `"${mode.trim()}"` : "not set"}).`,
      };
    return { mode: "fixture" };
  }
  const base = url?.trim().replace(/\/+$/, "");
  if (!base) {
    if (strict)
      return { mode: "misconfigured", reason: `The API URL is not set (required in ${env}).` };
    console.warn("API mode is http but no API URL is set — using fixtures.");
    return { mode: "fixture" };
  }
  const s = services?.trim();
  if (!s) return { mode: "http", baseURL: base, strict };
  if (s === "all") return { mode: "http", baseURL: base, services: "all", strict };
  return {
    mode: "http",
    baseURL: base,
    strict,
    services: s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  };
}
