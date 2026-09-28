import { noopBiometricGate, type BiometricGate } from "@academorix/identity";
import { createFixtureIdentityClient } from "@academorix/identity/fixtures";
import { secureTokenStore } from "@academorix/identity/native";
import * as SecureStore from "expo-secure-store";

import { api } from "./api";

/**
 * The app's identity client — the fixture adapter today (demo accounts sign in by email),
 * `createNativeIdentityClient` (`@academorix/identity/native/live`: Better Auth, bearer token
 * in SecureStore) later behind the same interface. Same SecureStore key as before, so existing
 * dev sessions survive the switch.
 */
export const identity = createFixtureIdentityClient(
  { api },
  { surface: "mobile", tokenStore: secureTokenStore(SecureStore, "academorix.session") },
);

/**
 * Face ID unlock / payment re-auth. A no-op gate until `expo-local-authentication` (a native
 * module) is added in the next dev-build rebuild.
 */
export const biometricGate: BiometricGate = noopBiometricGate();
