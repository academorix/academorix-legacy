import type { PresenceSignOutcome } from "@/modules/presence-key";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/*
 * The phone side of a presence proof (ACA-1975, services/workforce/workforce/src/modules/workforce/functions/docs/presence-proof.md):
 * ask the server for a one-time challenge, let the bound phone's secure-chip key sign its text after
 * the phone's own Face ID / fingerprint check, send the signature back, and hand the proof id to
 * the clock-in, clock-out or inspection confirm call that spends it.
 *
 * Pure: the three steps arrive as functions (the screen's mutation hooks and the native key), so
 * the order, the refusals and the words are tested without a phone. Nothing biometric passes
 * through here: the OS check happens inside `sign`, which only answers how it went.
 */

export type PresencePurpose = "clock_in" | "clock_out" | "inspection_visit";

/** What the challenge call answers that the phone needs (the wire carries more). */
export interface PresenceChallengeLike {
  id: string;
  /** The exact text to sign: purpose, subject, academy and the random bytes are inside it. */
  text: string;
  expiresAt: string;
}

/** What the proof call answers that the phone needs. */
export interface PresenceProofLike {
  id: string;
  verified: boolean;
}

export interface PresenceProofSteps {
  requestChallenge(input: {
    purpose: PresencePurpose;
    subject?: string;
  }): Promise<PresenceChallengeLike>;
  submitProof(input: { challengeId: string; signature: string }): Promise<PresenceProofLike>;
  /** The native key: runs the OS check and signs `text`, or says why it didn't. */
  sign(text: string): Promise<PresenceSignOutcome>;
  /** The stable server code of a failed call (`stableErrorCode` from `@academorix/api`). */
  codeOf(error: unknown): string | undefined;
  now?: () => number;
}

/** Why no proof was made, in the words the person sees. */
export type PresenceFailure =
  | "no_phone"
  | "no_key"
  | "locked_out"
  | "unavailable"
  | "not_recognised"
  | "expired"
  | "not_verified"
  | "too_many"
  | "error";

export type PresenceProofOutcome =
  | { kind: "proved"; proofId: string }
  | { kind: "cancelled" }
  | { kind: "failed"; reason: PresenceFailure };

const BASE64URL = /^[A-Za-z0-9_-]{16,1024}$/;

/** The server code of a refused challenge or proof, as the reason the person sees. */
export function presenceFailureFromCode(code: string | undefined): PresenceFailure {
  switch (code) {
    case "workforce_presence_no_device":
      return "no_phone";
    case "workforce_presence_too_many":
      return "too_many";
    case "workforce_presence_challenge_expired":
    case "workforce_presence_challenge_used":
    case "workforce_presence_challenge_not_found":
      return "expired";
    case "workforce_presence_signature_invalid":
      return "not_verified";
    default:
      return "error";
  }
}

function fromSign(outcome: PresenceSignOutcome): PresenceProofOutcome | null {
  switch (outcome.status) {
    case "signed":
      return BASE64URL.test(outcome.signature) ? null : { kind: "failed", reason: "error" };
    case "cancelled":
      return { kind: "cancelled" };
    case "no_key":
      return { kind: "failed", reason: "no_key" };
    case "locked_out":
      return { kind: "failed", reason: "locked_out" };
    case "unavailable":
      return { kind: "failed", reason: "unavailable" };
    case "not_recognised":
      return { kind: "failed", reason: "not_recognised" };
  }
}

/**
 * One proof, start to end. A cancelled OS check is not a failure (nothing is shown); a challenge
 * that expired while the sheet was open is not sent (the server would refuse it as expired, and a
 * fresh try is quicker). A signature the server checked and refused comes back `not_verified`.
 */
export async function provePresence(
  steps: PresenceProofSteps,
  purpose: PresencePurpose,
  subject?: string,
): Promise<PresenceProofOutcome> {
  const now = steps.now ?? Date.now;
  let challenge: PresenceChallengeLike;
  try {
    challenge = await steps.requestChallenge(subject ? { purpose, subject } : { purpose });
  } catch (e) {
    return { kind: "failed", reason: presenceFailureFromCode(steps.codeOf(e)) };
  }

  let signed: PresenceSignOutcome;
  try {
    signed = await steps.sign(challenge.text);
  } catch {
    return { kind: "failed", reason: "error" };
  }
  const stop = fromSign(signed);
  if (stop) return stop;
  if (signed.status !== "signed") return { kind: "failed", reason: "error" };

  const expires = Date.parse(challenge.expiresAt);
  if (Number.isFinite(expires) && now() >= expires) return { kind: "failed", reason: "expired" };

  try {
    const proof = await steps.submitProof({
      challengeId: challenge.id,
      signature: signed.signature,
    });
    return proof.verified
      ? { kind: "proved", proofId: proof.id }
      : { kind: "failed", reason: "not_verified" };
  } catch (e) {
    return { kind: "failed", reason: presenceFailureFromCode(steps.codeOf(e)) };
  }
}

/** The button's words per purpose (`{method}` is Face ID, fingerprint …). */
export const PRESENCE_ACTION_KEY: Record<PresencePurpose, AcademorixMessageKey> = {
  clock_in: "mobile.workforce.presence.action.clockIn",
  clock_out: "mobile.workforce.presence.action.clockOut",
  inspection_visit: "mobile.workforce.presence.action.inspectionVisit",
};

/** The sentence shown under the button for each failure. */
export const PRESENCE_FAILURE_KEY: Record<PresenceFailure, AcademorixMessageKey> = {
  no_phone: "mobile.workforce.presence.fail.noPhone",
  no_key: "mobile.workforce.presence.fail.noKey",
  locked_out: "mobile.workforce.presence.fail.lockedOut",
  unavailable: "mobile.workforce.presence.unavailable",
  not_recognised: "mobile.workforce.presence.fail.notRecognised",
  expired: "mobile.workforce.presence.fail.expired",
  not_verified: "mobile.workforce.presence.fail.notVerified",
  too_many: "mobile.workforce.presence.fail.tooMany",
  error: "mobile.workforce.presence.fail.error",
};
