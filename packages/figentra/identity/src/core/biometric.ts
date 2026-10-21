/*
 * Face ID / Touch ID / device credential gate.
 *
 * Two uses: unlocking the app after it was backgrounded (the bearer token stays in secure
 * storage; the gate decides whether to show it), and re-authentication before a payment or
 * another sensitive action. The real implementation needs `expo-local-authentication`, a native
 * module that requires a dev-build rebuild — not installed yet (follow-up). Until then apps use
 * `noopBiometricGate()`.
 */

export type BiometricKind = "face" | "fingerprint" | "iris" | "device_credential" | "none";

export type BiometricReason = "unlock" | "payment" | "sensitive";

export type BiometricResult =
  | { ok: true }
  | { ok: false; reason: "cancelled" | "unavailable" | "not_enrolled" | "lockout" | "failed" };

export interface BiometricGate {
  /** What the device offers, `"none"` when nothing is enrolled or supported. */
  available(): Promise<BiometricKind>;
  /** Prompts the user. `prompt` is the visible reason ("Confirm payment of AED 450"). */
  authenticate(input: {
    reason: BiometricReason;
    prompt: string;
    /** `false` hides the device passcode fallback (a shared desk's "biometric only" policy). */
    allowPasscode?: boolean;
  }): Promise<BiometricResult>;
}

/**
 * Development gate: always succeeds (or always fails, for testing the fallback path).
 * Never ship this as the payment gate in a production build.
 */
export function noopBiometricGate(opts: { result?: BiometricResult } = {}): BiometricGate {
  const result = opts.result ?? { ok: true };
  return {
    available: async () => (result.ok ? "device_credential" : "none"),
    authenticate: async () => result,
  };
}
