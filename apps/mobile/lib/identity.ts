import type { BiometricGate, IdentityClient } from "@academorix/identity";
import { createFixtureIdentityClient } from "@academorix/identity/fixtures";
import { localAuthBiometricGate, secureTokenStore } from "@academorix/identity/native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

import { api, liveBackend } from "./api";

/**
 * The app's identity client. Fixture mode (default): demo accounts sign in by email
 * (`signInDemo`). `EXPO_PUBLIC_API_MODE=http`: Better Auth (`createNativeIdentityClient`), bearer
 * token in SecureStore under the same key, so dev sessions survive the switch.
 */
const fixtureIdentity = liveBackend
  ? null
  : createFixtureIdentityClient(
      { api },
      { surface: "mobile", tokenStore: secureTokenStore(SecureStore, "academorix.session") },
    );

export const identity: IdentityClient = liveBackend?.identity ?? fixtureIdentity!;

/** True when sign-in goes to a real backend (email + password; no demo list). */
export const identityIsLive = liveBackend !== null;

/** Fixture only: sign in as a demo account by email. */
export const signInDemo = fixtureIdentity
  ? (email: string) => fixtureIdentity.signInDemo(email)
  : null;

/** Face ID unlock / payment re-auth over expo-local-authentication (passcode as the fallback). */
export const biometricGate: BiometricGate = localAuthBiometricGate(LocalAuthentication);
