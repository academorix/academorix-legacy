import { demoAssertionOf } from "@academorix/oversight-api/checklist";

/*
 * The one place where the device proves "this account, this phone, its owner present" (PRESENCE-AND-PROOF.md
 * section 1). On a phone app this is Face ID or the fingerprint signing the server's one-time challenge with a
 * key kept in the secure chip; in a browser it is a passkey (WebAuthn). The browser build here SIMULATES it:
 * `demoAssertionOf` is what the demo's server accepts, and nothing of a face or a finger exists anywhere in
 * the app, on the wire or in storage.
 *
 * Two things follow, both on purpose:
 *
 *   - the assertion is made when a stamp is SENT, from the challenge and the device's id, and is never stored
 *     (a stamp waiting in the outbox keeps its challenge, its device id, its place and its device time, not a
 *     signature);
 *   - everything that would change with a real authenticator is in this file: `makeBinding` (the key a new
 *     device makes) and `signChallenge` (the proof of a challenge). A screen and the outbox call these two and
 *     nothing else, so the swap is here only. A real passkey asks the person at the moment of the event, so the
 *     signature then has to be kept (encrypted, in the secure store) until the stamp is sent: that is the one
 *     point the simulation does not show (INSPECTION-WAVE-4.md, open items).
 */

export interface DeviceKey {
  /** The id of the new key; the server stores this and the public half, never the key. */
  publicKeyId: string;
  /** What the operating system said about the app and the device: a browser has no attestation. */
  attestation: "unavailable";
}

/** The key a device makes when it is bound (the answer of `beginDeviceBinding` is what a real one is made from). */
export function makeBinding(bindingId: string): DeviceKey {
  return { publicKeyId: `key_${bindingId}`, attestation: "unavailable" };
}

/** The device's proof of a challenge: a signature a real device makes with its key after Face ID or a passcode. */
export function signChallenge(input: { challenge: string; deviceId: string }): string {
  return demoAssertionOf(input.challenge, input.deviceId);
}
