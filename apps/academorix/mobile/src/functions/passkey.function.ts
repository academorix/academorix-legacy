import type { NativePasskeyCeremony } from "@academorix/identity/better-auth";
import { NativeModules } from "react-native";
import { Passkey, type PasskeyCreateRequest, type PasskeyGetRequest } from "react-native-passkey";

/*
 * The platform passkey ceremony (iOS AuthenticationServices / Android Credential Manager via
 * react-native-passkey, apps/academorix/docs/src/internal/adr/0005). Identity hands the creation options over; the
 * registration response goes back to `/identity/me/passkeys/native/verify`. Native errors are
 * renamed to the WebAuthn DOMException names `passkeyErrorName()` reads, so both apps explain a
 * failure the same way.
 */

const WEBAUTHN_NAME: Record<string, string> = {
  UserCancelled: "NotAllowedError",
  TimedOut: "NotAllowedError",
  Interrupted: "AbortError",
  NotSupported: "NotSupportedError",
  NoCreateOption: "NotSupportedError",
  BadConfiguration: "SecurityError",
  CredentialAlreadyExists: "InvalidStateError",
};

/**
 * Whether this build and device can create a passkey: the native module is in the binary (a
 * build from before it was added has none) and the OS supports passkeys (iOS 15+, Android 9+).
 */
export function passkeysSupported(): boolean {
  try {
    return !!NativeModules["Passkey"] && Passkey.isSupported();
  } catch {
    return false;
  }
}

/** react-native-passkey rejects with `{ error: "UserCancelled" … }`; rename it for `passkeyErrorName`. */
function webauthnError(e: unknown): Error {
  const code = (e as { error?: unknown } | null)?.error;
  const err = new Error(typeof code === "string" ? code : "passkey failed");
  err.name = (typeof code === "string" && WEBAUTHN_NAME[code]) || "UnknownError";
  return err;
}

export const nativePasskeyCeremony: NativePasskeyCeremony = async (options) => {
  try {
    return (await Passkey.create(options as unknown as PasskeyCreateRequest)) as unknown as Record<
      string,
      unknown
    >;
  } catch (e) {
    throw webauthnError(e);
  }
};

/** Sign-in: the platform's passkey sheet (discoverable credentials for the app's RP id). */
export const nativePasskeyAssertion: NativePasskeyCeremony = async (options) => {
  try {
    return (await Passkey.get(options as unknown as PasskeyGetRequest)) as unknown as Record<
      string,
      unknown
    >;
  } catch (e) {
    throw webauthnError(e);
  }
};

/** "Add a passkey" after sign-in (src/components/auth/passkey-nudge.tsx): all of these must hold. */
export function shouldNudgePasskey(input: {
  lastMethod: string | null;
  supported: boolean;
  passkeys: number | undefined;
  dismissed: boolean;
  atHome: boolean;
}): boolean {
  return (
    input.lastMethod === "password" &&
    input.supported &&
    input.passkeys === 0 &&
    !input.dismissed &&
    input.atHome
  );
}
