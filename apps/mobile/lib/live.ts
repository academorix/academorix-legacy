import { createFixtureClient } from "@academorix/api/fixtures";
import { createHttpClient, resolveApiMode } from "@academorix/api/http";
import { jwtBearerAuth, secureTokenStore } from "@academorix/identity/native";
import { createNativeIdentityClient } from "@academorix/identity/native/live";
import * as SecureStore from "expo-secure-store";

/*
 * The app against a running Encore backend (`EXPO_PUBLIC_API_MODE=http`). Required only in that
 * mode (see `api.ts`).
 *
 *   EXPO_PUBLIC_API_MODE=http                      fixture (default) | http
 *   EXPO_PUBLIC_API_URL=http://192.168.1.20:4000   the Encore origin (a LAN address on a device;
 *                                                  localhost works in the iOS simulator)
 *   EXPO_PUBLIC_API_SERVICES=all                   optional: which mapped services go over http
 *
 * Auth: Better Auth's bearer session token in SecureStore (same key the fixture used), exchanged
 * for a short-lived JWT per request batch and refreshed on a 401.
 */
const mode = resolveApiMode(
  process.env.EXPO_PUBLIC_API_MODE,
  process.env.EXPO_PUBLIC_API_URL,
  process.env.EXPO_PUBLIC_API_SERVICES,
);

const session = secureTokenStore(SecureStore, "academorix.session");

export const backend =
  mode.mode === "http"
    ? {
        baseURL: mode.baseURL,
        api: createHttpClient({
          baseURL: mode.baseURL,
          auth: jwtBearerAuth({ authBaseURL: `${mode.baseURL}/auth`, session }),
          fixture: createFixtureClient({ latencyMs: 0 }),
          ...(mode.services ? { services: mode.services } : {}),
        }),
        identity: createNativeIdentityClient({
          baseURL: `${mode.baseURL}/auth`,
          apiBaseURL: mode.baseURL,
          storage: session,
        }),
      }
    : null;
