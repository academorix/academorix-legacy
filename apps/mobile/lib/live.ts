import { createHttpClient, resolveApiMode } from "@academorix/api/http";
import { jwtBearerAuth, secureTokenStore } from "@academorix/identity/native";
import { createNativeIdentityClient } from "@academorix/identity/native/live";
import * as SecureStore from "expo-secure-store";

import { APP_ENV } from "./config";
import type * as FixturesModule from "./fixtures";

/*
 * The app against a running Encore backend (`EXPO_PUBLIC_API_MODE=http`). Required only in that
 * mode (see `api.ts`).
 *
 *   EXPO_PUBLIC_API_MODE=http                      fixture (default) | http
 *   EXPO_PUBLIC_API_URL=http://192.168.1.20:4000   the Encore origin (a LAN address on a device;
 *                                                  localhost works in the iOS simulator)
 *   EXPO_PUBLIC_API_SERVICES=all                   optional: which mapped services go over http
 *   EXPO_PUBLIC_APP_ENV=staging|production         strict: no fixture fallback, no fixture code
 *
 * Auth: Better Auth's bearer session token in SecureStore (same key the fixture used), exchanged
 * for a short-lived JWT per request batch and refreshed on a 401.
 */
const mode = resolveApiMode(
  process.env.EXPO_PUBLIC_API_MODE,
  process.env.EXPO_PUBLIC_API_URL,
  process.env.EXPO_PUBLIC_API_SERVICES,
  APP_ENV,
);

const session = secureTokenStore(SecureStore, "academorix.session");

// The shadow fixture only exists in builds that allow it: in a strict build this `require` is
// dead code (literal env check) and the fixture world is not bundled.
const shadow =
  process.env.EXPO_PUBLIC_APP_ENV === "production" || process.env.EXPO_PUBLIC_APP_ENV === "staging"
    ? undefined
    : mode.mode === "http" && !mode.strict
      ? // eslint-disable-next-line @typescript-eslint/no-require-imports
        (require("./fixtures") as typeof FixturesModule).shadowFixture()
      : undefined;

export const backend =
  mode.mode === "http"
    ? {
        baseURL: mode.baseURL,
        api: createHttpClient({
          baseURL: mode.baseURL,
          auth: jwtBearerAuth({ authBaseURL: `${mode.baseURL}/auth`, session }),
          ...(shadow ? { fixture: shadow } : { strict: true }),
          ...(mode.services ? { services: mode.services } : {}),
        }),
        identity: createNativeIdentityClient({
          baseURL: `${mode.baseURL}/auth`,
          apiBaseURL: mode.baseURL,
          storage: session,
        }),
      }
    : null;
