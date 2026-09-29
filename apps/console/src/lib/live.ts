import { createHttpClient, resolveApiMode } from "@academorix/api/http";
import { createWebIdentityClient } from "@academorix/identity/web";

import { APP_ENV } from "./config";
import { activeScope } from "./tenancy";

/*
 * The console against a running Encore backend (`VITE_API_MODE=http`). Loaded only in that mode
 * (see `api.ts`), so fixture builds never bundle the generated client or Better Auth's client.
 *
 *   VITE_API_MODE=http                 fixture (default) | http
 *   VITE_API_URL=http://localhost:4000 the Encore API origin (`encore run`)
 *   VITE_API_SERVICES=all              optional: which mapped services go over http
 *                                      (default tenancy,identity,audit,… — see `pnpm api:coverage`)
 *   VITE_APP_ENV=staging|production    strict: no fixture fallback, no fixture code in the bundle
 *
 * Auth is Better Auth's HttpOnly session cookie (`credentials: "include"`): the page never holds a
 * token. In development, methods without an endpoint yet run on the fixture as the same signed-in
 * person; in staging / production they fail with a clear "not available" error instead.
 */

export async function createLive() {
  const mode = resolveApiMode(
    import.meta.env.VITE_API_MODE as string | undefined,
    import.meta.env.VITE_API_URL as string | undefined,
    import.meta.env.VITE_API_SERVICES as string | undefined,
    APP_ENV,
  );
  if (mode.mode !== "http") return null;

  // The shadow fixture only exists in builds that allow it (`__FIXTURES__`): in a strict build
  // this import is dead code and the fixture world is not bundled.
  const shadow =
    __FIXTURES__ && !mode.strict ? (await import("./fixtures")).shadowFixture() : undefined;

  return {
    baseURL: mode.baseURL,
    api: createHttpClient({
      baseURL: mode.baseURL,
      auth: { kind: "cookie" },
      ...(shadow ? { fixture: shadow } : { strict: true }),
      scopePath: () => activeScope.path(),
      ...(mode.services ? { services: mode.services } : {}),
    }),
    identity: createWebIdentityClient({
      baseURL: `${mode.baseURL}/auth`,
      apiBaseURL: mode.baseURL,
    }),
  };
}

export type LiveBackend = NonNullable<Awaited<ReturnType<typeof createLive>>>;
