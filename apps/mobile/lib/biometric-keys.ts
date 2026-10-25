import * as SecureStore from "expo-secure-store";

/*
 * The Face ID preference keys (SecureStore), apart from lib/biometrics.tsx so the session can
 * reset unlock on sign-out without importing the lock's UI (no import cycle).
 */
export const UNLOCK_KEY = "academorix.biometric.unlock";
export const PAYMENTS_KEY = "academorix.biometric.payments";

/**
 * Turning Face ID off for this device — unlock and payment confirmation (sign-out: the next
 * person must opt in themselves, CXF-012).
 */
export const clearBiometricUnlock = () =>
  Promise.all([
    SecureStore.setItemAsync(UNLOCK_KEY, "0").catch(() => undefined),
    SecureStore.setItemAsync(PAYMENTS_KEY, "0").catch(() => undefined),
  ]);
