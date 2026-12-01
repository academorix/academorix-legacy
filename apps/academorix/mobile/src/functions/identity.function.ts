import type { BiometricGate, IdentityClient } from "@academorix/identity";
import { localAuthBiometricGate } from "@academorix/identity/native";
import * as LocalAuthentication from "expo-local-authentication";

import { backend } from "./api.function";
import { CONFIG_ERROR } from "./config.function";

/**
 * The app's identity client: Better Auth (`createNativeIdentityClient`), the bearer token in
 * SecureStore. Email + password sign-in; the server re-checks every request.
 */

/** What a misconfigured build holds: nothing answers (the root layout shows CONFIG_ERROR). */
const unavailableIdentity = new Proxy({} as IdentityClient, {
  get: (_t, prop) =>
    typeof prop === "string" && prop !== "then"
      ? () => Promise.reject(new Error(CONFIG_ERROR ?? "No backend is configured for this build."))
      : undefined,
});

export const identity: IdentityClient = backend?.identity ?? unavailableIdentity;

/** Face ID unlock / payment re-auth over expo-local-authentication (passcode as the fallback). */
export const biometricGate: BiometricGate = localAuthBiometricGate(LocalAuthentication);
