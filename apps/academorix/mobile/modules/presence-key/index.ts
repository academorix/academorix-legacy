import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";

/*
 * The presence key (ACA-1975, services/workforce/workforce/src/modules/workforce/functions/docs/presence-proof.md): a P-256 key
 * pair made inside the phone's secure chip (Secure Enclave on iOS, the Android Keystore with
 * StrongBox when there is one) whose private half signs only after the phone's own Face ID /
 * fingerprint check on that very use. The private half never leaves the chip; the app sends the
 * public half once, when a manager binds the phone (W5, `POST /workforce/devices`), and after that
 * only signatures over server challenges.
 *
 * Nothing biometric is read, kept or sent: the OS runs its check and the module only learns
 * whether the key signed. A new face or finger enrolled on the phone retires the key (iOS
 * `biometryCurrentSet`, Android `setInvalidatedByBiometricEnrollment`), so the phone must be
 * bound again: `no_key`.
 *
 * A local Expo module: present only in a build made after it was added. In an older build, Expo
 * Go, a simulator or a phone without strong biometrics `canMakePresenceKey` is false and the
 * screen sends the person to the manager's manual entry.
 */

/** How one signing went. `signature` is base64url (no padding): ECDSA SHA-256, DER. */
export type PresenceSignOutcome =
  | { status: "signed"; signature: string }
  | { status: "cancelled" }
  | { status: "no_key" }
  | { status: "locked_out" }
  | { status: "unavailable" }
  | { status: "not_recognised" };

export interface PresenceKeyPublic {
  /** base64url (no padding): the raw uncompressed point on iOS, SPKI DER on Android. */
  publicKey: string;
  platform: "ios" | "android";
}

interface PresenceKeyNative {
  isAvailable(): boolean;
  createKey(): Promise<PresenceKeyPublic>;
  publicKey(): Promise<string | null>;
  sign(
    text: string,
    prompt: string,
    cancel: string,
  ): Promise<{ status: string; signature?: string }>;
  deleteKey(): Promise<void>;
}

const native =
  Platform.OS === "ios" || Platform.OS === "android"
    ? requireOptionalNativeModule<PresenceKeyNative>("PresenceKey")
    : null;

/** True when this build and phone have a secure chip and strong biometrics enrolled. */
export function canMakePresenceKey(): boolean {
  try {
    return native?.isAvailable() ?? false;
  } catch {
    return false;
  }
}

/**
 * Makes this phone's key (replacing any earlier one) and answers its public half for the binding
 * request. Rejects when the phone can't make one (no secure chip, no biometrics enrolled).
 */
export async function createPresenceKey(): Promise<PresenceKeyPublic> {
  if (!native) throw new Error("presence key unavailable");
  return native.createKey();
}

/** The public half of this phone's key, or null when it has none (never made, or retired). */
export async function presencePublicKey(): Promise<string | null> {
  if (!native) return null;
  try {
    return await native.publicKey();
  } catch {
    return null;
  }
}

/**
 * Runs the phone's own Face ID / fingerprint check and, when it passes, signs `text` with the key.
 * `prompt` is the sheet's reason line, `cancel` its cancel button (both already translated).
 * Rejects only on an unexpected keystore failure.
 */
export async function signPresence(
  text: string,
  words: { prompt: string; cancel: string },
): Promise<PresenceSignOutcome> {
  if (!native) return { status: "unavailable" };
  const r = await native.sign(text, words.prompt, words.cancel);
  switch (r.status) {
    case "signed":
      if (typeof r.signature === "string") return { status: "signed", signature: r.signature };
      break;
    case "cancelled":
      return { status: "cancelled" };
    case "no_key":
      return { status: "no_key" };
    case "locked_out":
      return { status: "locked_out" };
    case "unavailable":
      return { status: "unavailable" };
    case "not_recognised":
      return { status: "not_recognised" };
  }
  throw new Error(`presence key: unexpected answer ${r.status}`);
}

/** Removes this phone's key (the binding was revoked or replaced). Safe when there is none. */
export async function deletePresenceKey(): Promise<void> {
  try {
    await native?.deleteKey();
  } catch {
    // Nothing to remove.
  }
}
