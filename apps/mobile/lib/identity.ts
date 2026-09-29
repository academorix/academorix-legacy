import type { BiometricGate, IdentityClient } from "@academorix/identity";
import { localAuthBiometricGate } from "@academorix/identity/native";
import * as LocalAuthentication from "expo-local-authentication";

import { api, fixtures, liveBackend } from "./api";
import { CONFIG_ERROR } from "./config";

/**
 * The app's identity client. Fixture mode (development default): demo accounts sign in by
 * email (`signInDemo`). `EXPO_PUBLIC_API_MODE=http`: Better Auth (`createNativeIdentityClient`),
 * bearer token in SecureStore under the same key, so dev sessions survive the switch. Staging /
 * production builds carry no demo identity at all (see `./fixtures`).
 */
const fixtureIdentity = fixtures ? fixtures.createFixtureIdentity(api) : null;

/** What a strict build without a backend holds: nothing answers (the root layout shows CONFIG_ERROR). */
const unavailableIdentity = new Proxy({} as IdentityClient, {
  get: (_t, prop) =>
    typeof prop === "string" && prop !== "then"
      ? () => Promise.reject(new Error(CONFIG_ERROR ?? "No backend is configured for this build."))
      : undefined,
});

export const identity: IdentityClient =
  liveBackend?.identity ?? fixtureIdentity ?? unavailableIdentity;

/** True when sign-in goes to a real backend (email + password; no demo list). */
export const identityIsLive = liveBackend !== null;

/** Fixture only: sign in as a demo account by email. */
export const signInDemo = fixtureIdentity
  ? (email: string) => fixtureIdentity.signInDemo(email)
  : null;

/** Face ID unlock / payment re-auth over expo-local-authentication (passcode as the fallback). */
export const biometricGate: BiometricGate = localAuthBiometricGate(LocalAuthentication);
