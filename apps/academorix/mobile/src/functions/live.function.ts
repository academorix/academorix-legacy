import { createHttpClient, createRealtime, resolveApiMode } from "@academorix/api/http";
import { jwtBearerAuth, secureTokenStore } from "@academorix/identity/native";
import { createNativeIdentityClient } from "@academorix/identity/native/live";
import * as Application from "expo-application";
import * as Device from "expo-device";
import * as SecureStore from "expo-secure-store";

import { appUserAgent, withUserAgent } from "./app-user-agent.function";
import { APP_ENV } from "./config.function";
import { nativePasskeyAssertion, nativePasskeyCeremony } from "./passkey.function";
import { maintenanceBlock } from "./remote-config.function";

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

/*
 * The bearer auth for the mobile app. `jwtBearerAuth` mints a short-lived JWT from the stored
 * session token; the WebSocket sends it as `Authorization: Bearer <jwt>` (React Native's
 * WebSocket accepts headers in the third argument).
 */
const auth = jwtBearerAuth({
  authBaseURL: API_MODE.mode === "http" ? `${API_MODE.baseURL}/auth` : "",
  session,
});

export const backend =
  API_MODE.mode === "http"
    ? {
        baseURL: API_MODE.baseURL,
        api: createHttpClient({
          baseURL: API_MODE.baseURL,
          auth,
          localDevelopment: API_MODE.localDevelopment,
          // Maintenance (spec 042): only the config calls go out until the platform is back.
          blocked: maintenanceBlock,
          ...(API_MODE.services ? { services: API_MODE.services } : {}),
        }),
        identity: createNativeIdentityClient({
          baseURL: `${API_MODE.baseURL}/auth`,
          // The session keeps this user agent: the list reads "Academorix app on iPhone 15" (F15).
          fetch: withUserAgent(
            (input, init) => fetch(input, init),
            appUserAgent({
              appVersion: Application.nativeApplicationVersion,
              modelName: Device.modelName,
              osName: Device.osName,
              osVersion: Device.osVersion,
            }),
          ),
          apiBaseURL: API_MODE.baseURL,
          storage: session,
          nativePasskey: nativePasskeyCeremony,
          nativePasskeyGet: nativePasskeyAssertion,
        }),
        /** Spec 047: presence Rooms for Studio documents (board, lineup, plan). */
        realtime: createRealtime({ baseURL: API_MODE.baseURL, auth }),
      }
    : null;
