import { createHttpClient, resolveApiMode } from "@academorix/api/http";
import { jwtBearerAuth, secureTokenStore } from "@academorix/identity/native";
import { createNativeIdentityClient } from "@academorix/identity/native/live";
import * as SecureStore from "expo-secure-store";

import { APP_ENV } from "./config";
import { nativePasskeyAssertion, nativePasskeyCeremony } from "./passkey";
import { maintenanceBlock } from "./remote-config";

/*
 * The app's backend: the Encore API for this build's environment.
 *
 *   EXPO_PUBLIC_APP_ENV=development (default)   EXPO_PUBLIC_API_URL, or the local Encore API
 *                                               (http://localhost:4000 — the iOS simulator; a
 *                                               device or the Android emulator needs a LAN /
 *                                               10.0.2.2 address in EXPO_PUBLIC_API_URL)
 *   EXPO_PUBLIC_APP_ENV=staging | production    EXPO_PUBLIC_API_URL (required)
 *   EXPO_PUBLIC_API_SERVICES=all                optional: which mapped services are switched on
 *
 * Auth: Better Auth's bearer session token in SecureStore, exchanged for a short-lived JWT per
 * request batch and refreshed on a 401. A method without an endpoint answers "not available".
 */
export const API_MODE = resolveApiMode(
  process.env.EXPO_PUBLIC_API_URL,
  process.env.EXPO_PUBLIC_API_SERVICES,
  APP_ENV,
);

const session = secureTokenStore(SecureStore, "academorix.session");

export const backend =
  API_MODE.mode === "http"
    ? {
        baseURL: API_MODE.baseURL,
        api: createHttpClient({
          baseURL: API_MODE.baseURL,
          auth: jwtBearerAuth({ authBaseURL: `${API_MODE.baseURL}/auth`, session }),
          localDevelopment: API_MODE.localDevelopment,
          // Maintenance (spec 042): only the config calls go out until the platform is back.
          blocked: maintenanceBlock,
          ...(API_MODE.services ? { services: API_MODE.services } : {}),
        }),
        identity: createNativeIdentityClient({
          baseURL: `${API_MODE.baseURL}/auth`,
          apiBaseURL: API_MODE.baseURL,
          storage: session,
          nativePasskey: nativePasskeyCeremony,
          nativePasskeyGet: nativePasskeyAssertion,
        }),
      }
    : null;
