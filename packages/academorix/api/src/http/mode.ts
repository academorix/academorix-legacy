/*
 * Which API an app talks to, from its environment (`VITE_APP_ENV` / `EXPO_PUBLIC_APP_ENV`) and
 * that environment's API origin (`…_API_URL`). The apps only ever talk to the API:
 *
 *   development   `…_API_URL`, or the local Encore API (`http://localhost:4000`, `encore run`)
 *   staging       `…_API_URL` — required
 *   production    `…_API_URL` — required
 *
 * Without a usable origin a staging / production build is `misconfigured`: the app shows a
 * configuration error and talks to nothing. `…_API_SERVICES` (optional) changes which mapped
 * services are switched on: `all`, or a comma list (`tenancy,identity,audit,people`).
 */

import { isStrictEnv, type AppEnv } from "../core/flags";

/** The local Encore API (`encore run`). */
export const LOCAL_API_URL = "http://localhost:4000";

export type ApiMode =
  | {
      mode: "http";
      /** API origin without a trailing slash, e.g. `http://localhost:4000`. */
      baseURL: string;
      /** Undefined = `DEFAULT_HTTP_SERVICES`. */
      services?: readonly string[] | "all";
      /** A development build: local-only conveniences (the dev seed's demo accounts) are asked for. */
      localDevelopment: boolean;
    }
  | {
      /** A build that can't run: the app shows `reason` instead of any data. */
      mode: "misconfigured";
      reason: string;
    };

export function resolveApiMode(
  url: string | undefined,
  services?: string | undefined,
  env: AppEnv = "development",
): ApiMode {
  const strict = isStrictEnv(env);
  const base = url?.trim().replace(/\/+$/, "") || (strict ? "" : LOCAL_API_URL);
  if (!base)
    return { mode: "misconfigured", reason: `The API URL is not set (required in ${env}).` };
  if (!/^https?:\/\//i.test(base))
    return {
      mode: "misconfigured",
      reason: `The API URL must be an http(s) origin (it is "${base}").`,
    };
  const s = services?.trim();
  const out = { mode: "http" as const, baseURL: base, localDevelopment: !strict };
  if (!s) return out;
  if (s === "all") return { ...out, services: "all" };
  return {
    ...out,
    services: s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  };
}
