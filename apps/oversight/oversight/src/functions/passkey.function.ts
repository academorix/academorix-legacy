/*
 * The one place where the device proves "this account, this phone, its owner present" (PRESENCE-AND-PROOF.md
 * section 1). On a phone app this is Face ID or the fingerprint signing the server's one-time challenge with a
 * key kept in the secure chip; in a browser it is a passkey (WebAuthn). THIS FILE HOLDS NO PROOF OF ITS OWN: a
 * proof is installed into it (`installDeviceProof`). The demo build installs a SIMULATED one from
 * `src/functions/demo/device-proofs.function.ts` (a signature anyone can write, loaded only behind `isDemo`, so a production
 * build cannot import it: `scripts/check-no-fixtures.mjs` fails a build that does, in the source and in the
 * dist); a production build installs none, and every call here then refuses with `device_proof_unavailable`
 * until a real authenticator exists (platform ask A12). Nothing of a face or a finger exists anywhere in the
 * app, on the wire or in storage.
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

import {
  passkeyFailure,
  passkeyFailureReport,
  type PasskeyFailure,
  type PasskeyFailureReport,
} from "@academorix/oversight-api";

export interface DeviceKey {
  /** The id of the new key; the server stores this and the public half, never the key. */
  publicKeyId: string;
  /** What the operating system said about the app and the device: a browser has no attestation. */
  attestation: "unavailable";
}

/** What a device proof is: the key a device makes when it is bound, and the proof of a challenge. */
export interface DeviceProof {
  makeBinding(bindingId: string): DeviceKey;
  sign(input: { challenge: string; deviceId: string }): string;
}

let installed: DeviceProof | null = null;

/** Installs the build's device proof (the demo's simulation, or a real authenticator once it exists); `null` removes it. */
export function installDeviceProof(proof: DeviceProof | null): void {
  installed = proof;
}

/** Whether this build can prove the device at all. */
export const hasDeviceProof = (): boolean => installed !== null;

/** The refusal of a build with no device proof: shaped like the contract's, read as final, with its own word. */
export function deviceProofUnavailable(): Error {
  const error = new Error("This build cannot prove the device.");
  (error as Error & { code?: string; reason?: string }).code = "failed_precondition";
  (error as Error & { code?: string; reason?: string }).reason = "device_proof_unavailable";
  return error;
}

/** The key a device makes when it is bound (the answer of `beginDeviceBinding` is what a real one is made from). */
export function makeBinding(bindingId: string): DeviceKey {
  if (!installed) throw deviceProofUnavailable();
  return installed.makeBinding(bindingId);
}

/** The device's proof of a challenge: a signature a real device makes with its key after Face ID or a passcode. */
export function signChallenge(input: { challenge: string; deviceId: string }): string {
  if (!installed) throw deviceProofUnavailable();
  return installed.sign(input);
}

/**
 * A failed proof in plain words and its value-free report (ACA-2765): the ONE shared map every app
 * reads (`passkeyFailure`, `@academorix/domain`), so an official's passkey failing in a browser says
 * what it says in Ops, the console and the app, and is reported the same way (`app: "oversight"`,
 * the ceremony a step-up on the session they already have). `otherWay`: the official has another
 * way to confirm here (never "use another way" without one). A build with no proof
 * (`device_proof_unavailable`) is not a passkey failure: it reads as a browser that can't use one.
 */
export function proofFailure(
  e: unknown,
  otherWay: boolean,
): { failure: PasskeyFailure; report: PasskeyFailureReport } {
  const reason = e !== null && typeof e === "object" ? Reflect.get(e, "reason") : undefined;
  const failure = passkeyFailure(
    reason === "device_proof_unavailable" ? { name: "NotSupportedError" } : e,
    { ceremony: "step_up", otherWay, surface: "browser" },
  );
  return { failure, report: passkeyFailureReport(failure.name, "step_up", "oversight") };
}
