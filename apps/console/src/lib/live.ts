import { createFixtureClient } from "@academorix/api/fixtures";
import { createHttpClient, resolveApiMode } from "@academorix/api/http";
import { createWebIdentityClient } from "@academorix/identity/web";

import { activeScope } from "./tenancy";

/*
 * The console against a running Encore backend (`VITE_API_MODE=http`). Loaded only in that mode
 * (see `api.ts`), so fixture builds never bundle the generated client or Better Auth's client.
 *
 *   VITE_API_MODE=http                 fixture (default) | http
 *   VITE_API_URL=http://localhost:4000 the Encore API origin (`encore run`)
 *   VITE_API_SERVICES=all              optional: which mapped services go over http
 *                                      (default tenancy,identity,audit — see `pnpm api:coverage`)
 *
 * Auth is Better Auth's HttpOnly session cookie (`credentials: "include"`): the page never holds a
 * token. Methods without an endpoint yet run on the fixture as the same signed-in person.
 */
const mode = resolveApiMode(
  import.meta.env.VITE_API_MODE as string | undefined,
  import.meta.env.VITE_API_URL as string | undefined,
  import.meta.env.VITE_API_SERVICES as string | undefined,
);

export const backend =
  mode.mode === "http"
    ? {
        baseURL: mode.baseURL,
        api: createHttpClient({
          baseURL: mode.baseURL,
          auth: { kind: "cookie" },
          fixture: createFixtureClient({ latencyMs: 0 }),
          scopePath: () => activeScope.path(),
          ...(mode.services ? { services: mode.services } : {}),
        }),
        identity: createWebIdentityClient({
          baseURL: `${mode.baseURL}/auth`,
          apiBaseURL: mode.baseURL,
        }),
      }
    : null;
