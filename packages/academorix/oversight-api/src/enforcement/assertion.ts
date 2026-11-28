import { canonicalJson } from "../checklist/hash";
import type { BoundDevice, ChallengePurpose, StampKind, StampMethod } from "../contracts/presence";

/*
 * The stamp's assertion, checked (BACKEND-BRIEF.md section 12: the server "checks each stamp's assertion against the
 * bound public key"). What the device signs is not the bare challenge but the stamp's own message, so a signature
 * taken for one stamp cannot be replayed with another kind, visit, sequence number, time or method: the message is
 * the canonical JSON of those fields with the challenge the server issued. The signature itself is verified by
 * `verifyDeviceAssertion` (`./webcrypto`); these rules decide everything around it, in the same order as the demo
 * adapter's checks, so the two answer the same refusal for the same request.
 */

/** The version of the signed message. A change of its fields is a new version, never an edit. */
export const STAMP_MESSAGE_VERSION = 1;

export interface StampMessageFields {
  /** The challenge bytes the server issued (base64url, as `PresenceChallenge.challenge`). */
  challenge: string;
  inspectionId: string;
  kind: StampKind;
  seq: number;
  /** The device's time of the event, as sent (`StampVisitInput.deviceTime`). */
  deviceTime: string;
  method: StampMethod;
}

/** The exact text a device signs for a stamp (its SHA-256 is the client data hash). */
export function stampAssertionMessage(f: StampMessageFields): string {
  return canonicalJson({
    v: STAMP_MESSAGE_VERSION,
    purpose: "oversight.stamp",
    challenge: f.challenge,
    inspectionId: f.inspectionId,
    kind: f.kind,
    seq: f.seq,
    deviceTime: f.deviceTime,
    method: f.method,
  });
}

export interface IssuedChallenge {
  /** The official the challenge was issued to (the session's, never the request's). */
  official: string;
  inspectionId: string;
  purpose: ChallengePurpose;
  usedAt?: string;
  expiresAtMs: number;
}

export interface StampDevice {
  official: string;
  state: BoundDevice["state"];
  /** The id of the bound key. */
  publicKeyId: string;
  /** The highest counter a verified assertion of this key carried; absent before the first. */
  lastCounter?: number;
}

export interface StampAssertionInput {
  /** The session's official. */
  official: string;
  stamp: { inspectionId: string; kind: StampKind };
  challenge: IssuedChallenge | undefined;
  device: StampDevice | undefined;
  assertion: {
    keyId: string;
    /** The authenticator data's counter. */
    counter: number;
    /** `verifyDeviceAssertion` answered true for the stamp's message against the bound key. */
    signatureValid: boolean;
  };
  nowMs: number;
}

export type StampAssertionRefusal =
  | { ok: false; code: "permission_denied"; reason: "assertion_invalid" }
  | {
      ok: false;
      code: "failed_precondition";
      reason: "challenge_used" | "challenge_expired" | "device_not_bound" | "counter_replayed";
    };

export type StampAssertionCheck = { ok: true; counter: number } | StampAssertionRefusal;

const denied: StampAssertionRefusal = {
  ok: false,
  code: "permission_denied",
  reason: "assertion_invalid",
};
const precondition = (
  reason: "challenge_used" | "challenge_expired" | "device_not_bound" | "counter_replayed",
): StampAssertionRefusal => ({ ok: false, code: "failed_precondition", reason });

/**
 * Whether a stamp's assertion stands. In order: the challenge is the caller's, for this visit and this kind
 * (else `assertion_invalid`, the same answer as a challenge that does not exist); it was not used; it is in date;
 * the key is a device bound to the caller and the signature verifies (else `assertion_invalid`); the device is
 * active; the counter went up. A counter that does not go up is a cloned key or a replay: refused, and the caller
 * keeps the stamp out (`counter_replayed`). A key whose counter stays at zero (a passkey on a platform that does not
 * count) is accepted only while every assertion of it says zero.
 */
export function checkStampAssertion(input: StampAssertionInput): StampAssertionCheck {
  const { challenge, device, assertion } = input;
  if (
    !challenge ||
    challenge.official !== input.official ||
    challenge.inspectionId !== input.stamp.inspectionId ||
    challenge.purpose !== input.stamp.kind
  )
    return denied;
  if (challenge.usedAt) return precondition("challenge_used");
  if (!(input.nowMs <= challenge.expiresAtMs)) return precondition("challenge_expired");
  if (
    !device ||
    device.official !== input.official ||
    device.publicKeyId !== assertion.keyId ||
    assertion.signatureValid !== true
  )
    return denied;
  if (device.state !== "active") return precondition("device_not_bound");
  const counter = assertion.counter;
  if (!Number.isInteger(counter) || counter < 0) return denied;
  const last = device.lastCounter;
  if (last !== undefined && !(counter > last || (counter === 0 && last === 0)))
    return precondition("counter_replayed");
  return { ok: true, counter };
}
