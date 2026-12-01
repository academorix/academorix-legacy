import { createHttpClient, createRealtime, resolveApiMode } from "@academorix/api/http";
import { rotatingBearer, secureTokenStore } from "@academorix/identity/native";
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
 * Auth (ACA-2783): after a sign-in the app trades Better Auth's session token for a ten-minute access
 * JWT (memory only) and a single-use refresh token (SecureStore, in place of the session token), and
 * rotates the pair as it goes. A server that does not rotate leaves it on the session token, minting
 * short-lived JWTs from it as before. A method without an endpoint answers "not available".
 */
export const API_MODE = resolveApiMode(
  process.env.EXPO_PUBLIC_API_URL,
  process.env.EXPO_PUBLIC_API_SERVICES,
  APP_ENV,
);

const session = secureTokenStore(SecureStore, "academorix.session");

/*
 * ACA-2770: this phone's trusted-device token ("Don't ask again on this device"), in SecureStore. It
 * outlives a sign-out on purpose (the next password sign-in skips the second step); identity replaces
 * it on every use, and "Forget this device" / "Forget all devices" clear it.
 */
const trustedDevice = secureTokenStore(SecureStore, "academorix.trustedDevice");

/*
 * The bearer credentials for the mobile app (`rotatingBearer`): `auth` for the API client and the
 * WebSocket (`Authorization: Bearer <jwt>`; React Native's WebSocket accepts headers in the third
 * argument), `store` for the identity client (Better Auth routes take the access JWT; the server
 * stands it in for the session). One refresh in flight at a time: the server ends the session on a
 * refresh token presented twice.
 */
const credentials = rotatingBearer({
  apiBaseURL: API_MODE.mode === "http" ? API_MODE.baseURL : "",
  authBaseURL: API_MODE.mode === "http" ? `${API_MODE.baseURL}/auth` : "",
  storage: session,
});
const auth = credentials.auth;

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
          storage: credentials.store,
          nativePasskey: nativePasskeyCeremony,
          nativePasskeyGet: nativePasskeyAssertion,
          trustedDevice,
        }),
        /** Spec 047: presence Rooms for Studio documents (board, lineup, plan). */
        realtime: createRealtime({ baseURL: API_MODE.baseURL, auth }),
      }
    : null;
