import { nativePasskeyErrorName } from "@academorix/identity";
import type { NativePasskeyCeremony } from "@academorix/identity/better-auth";
import { NativeModules } from "react-native";
import { Passkey, type PasskeyCreateRequest, type PasskeyGetRequest } from "react-native-passkey";

/*
 * The platform passkey ceremony (iOS AuthenticationServices / Android Credential Manager via
 * react-native-passkey, apps/academorix/docs/src/internal/adr/0005). Identity hands the creation options over; the
 * registration response goes back to `/identity/me/passkeys/native/verify`. Native errors are
 * renamed to the WebAuthn DOMException names by the ONE shared map (`nativePasskeyErrorName`,
 * ACA-2765), so the app explains and reports a failure exactly as a browser does.
 */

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

/** react-native-passkey rejects with `{ error: "UserCancelled" … }`: carry only the WebAuthn name. */
function webauthnError(e: unknown): Error {
  const err = new Error("passkey failed");
  err.name = nativePasskeyErrorName(e);
  return err;
}

/** The ceremony's options and result cross the identity package as plain records; the native module owns their shape. */
const typed = <T>(value: unknown): T => value as T;

export const nativePasskeyCeremony: NativePasskeyCeremony = async (options) => {
  try {
    return typed<Record<string, unknown>>(
      await Passkey.create(typed<PasskeyCreateRequest>(options)),
    );
  } catch (e) {
    throw webauthnError(e);
  }
};

/** Sign-in: the platform's passkey sheet (discoverable credentials for the app's RP id). */
export const nativePasskeyAssertion: NativePasskeyCeremony = async (options) => {
  try {
    return typed<Record<string, unknown>>(await Passkey.get(typed<PasskeyGetRequest>(options)));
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
