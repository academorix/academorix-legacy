import * as SecureStore from "expo-secure-store";

/*
 * The Face ID preference keys (SecureStore), apart from src/components/biometrics/biometrics.tsx so the session can
 * reset unlock on sign-out without importing the lock's UI (no import cycle).
 */
export const UNLOCK_KEY = "academorix.biometric.unlock";
export const PAYMENTS_KEY = "academorix.biometric.payments";

/** Turning unlock off for this device (sign-out: the next person must opt in themselves). */
export const clearBiometricUnlock = () =>
  SecureStore.setItemAsync(UNLOCK_KEY, "0").catch(() => undefined);
