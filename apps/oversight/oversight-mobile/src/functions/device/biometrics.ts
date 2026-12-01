import type { BiometricGate } from "@academorix/identity";
import { localAuthBiometricGate } from "@academorix/identity/native";
import * as LocalAuthentication from "expo-local-authentication";

/*
 * The phone's biometric gate (ACA-1325, M0): Face ID, Touch ID or the fingerprint first, the
 * phone's passcode as the fallback, through the shared gate of `@academorix/identity` (the family
 * app's, `apps/academorix/mobile/src/functions/identity.function.ts`). The phone checks the person; nothing is sent or kept, and
 * the session token stays where it is.
 */

/**
 * The gate over `expo-local-authentication`, with the system prompt's buttons in the app's language.
 *
 * @param copy - The prompt's cancel and passcode-fallback labels.
 * @returns A `BiometricGate` for the lock screen.
 */
export function phoneBiometricGate(copy: { cancel: string; fallback: string }): BiometricGate {
  return localAuthBiometricGate(LocalAuthentication, copy);
}
