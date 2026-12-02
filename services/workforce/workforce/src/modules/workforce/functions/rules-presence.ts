import { createPublicKey, verify, type KeyObject } from "node:crypto";

/*
 * workforce's presence-proof rules (ACA-1975, CTO decision 26 Nov; design note `docs/presence-proof.md`): pure, no I/O, no
 * Encore. A phone bound in W5 holds a key in its secure chip that signs only after the phone's own Face ID or fingerprint check;
 * the server sends a one-time challenge, the phone signs it, and the server keeps a yes / no with the device id and the time. No
 * biometric value is ever sent, stored or logged: the OS check runs on the phone and the server only sees a signature.
 * `api-presence.ts` and `presence.ts` read and write; these decide. Exported signatures (keep this block current):
 *
 *   type PresencePurpose             "clock_in" | "clock_out" | "inspection_visit"
 *   PRESENCE_PURPOSES                the three, in that order
 *   type PresenceMethod              "device" (a signed challenge) | "manual" (a manager's entry, never a yes)
 *   CHALLENGE_TTL_SECONDS            60: a challenge must be answered inside a minute
 *   PROOF_USE_SECONDS                300: a proof must be spent inside five minutes of being made
 *   MAX_OPEN_CHALLENGES              5 unanswered, unexpired challenges a person
 *   SUBJECT_MAX / SIGNATURE_MAX      64 characters / 1024 characters (base64url)
 *   purposeOfClock(kind): PresencePurpose                    in -> clock_in, out -> clock_out
 *   cleanPurpose(v): PresencePurpose | null                  one of the three, else null
 *   cleanSubject(v): { ok: true; subject: string | null } | { ok: false }
 *       absent or "" -> null; else 1..64 characters of [A-Za-z0-9_-] (a public id such as a handshake id)
 *   cleanSignature(v): Buffer | null                         base64url, 16..1024 characters
 *   signText(input): string                                  the exact UTF-8 text the phone signs
 *   parsePublicKey(key): KeyObject | null
 *       a W5 public key the server can verify with: P-256 (SPKI DER, or the raw uncompressed point 0x04||X||Y, the iOS
 *       export) or RSA of at least 2048 bits (SPKI DER); anything else is null
 *   verifySignature(key, text, signature): boolean
 *       ECDSA SHA-256 (DER or raw r||s) for P-256, RSASSA-PKCS1-v1_5 SHA-256 for RSA; never throws
 *   challengeVerdict(input): "ok" | "not_found" | "used" | "expired"
 *   proofUseVerdict(input): "ok" | "not_found" | "used" | "wrong_purpose" | "stale" | "not_verified" | "manual_not_accepted"
 *   clockProofRule(setting, hasProof): "ok" | "required"     the setting `workforce.clock.presenceProof`
 */

export type PresencePurpose = "clock_in" | "clock_out" | "inspection_visit";
export const PRESENCE_PURPOSES = [
  "clock_in",
  "clock_out",
  "inspection_visit",
] as const satisfies readonly PresencePurpose[];

export type PresenceMethod = "device" | "manual";

/** The setting `workforce.clock.presenceProof`: a phone clock-in may (optional) or must (require) carry a proof. */
export type PresenceProofSetting = "optional" | "require";

export const CHALLENGE_TTL_SECONDS = 60;
export const PROOF_USE_SECONDS = 300;
export const MAX_OPEN_CHALLENGES = 5;
export const SUBJECT_MAX = 64;
export const SIGNATURE_MIN = 16;
export const SIGNATURE_MAX = 1024;

const B64URL = /^[A-Za-z0-9_-]+$/;

export const purposeOfClock = (kind: "in" | "out"): PresencePurpose =>
  kind === "in" ? "clock_in" : "clock_out";

export function cleanPurpose(v: unknown): PresencePurpose | null {
  return typeof v === "string" && (PRESENCE_PURPOSES as readonly string[]).includes(v)
    ? (v as PresencePurpose)
    : null;
}

export function cleanSubject(v: unknown): { ok: true; subject: string | null } | { ok: false } {
  if (v === undefined || v === null || v === "") return { ok: true, subject: null };
  if (typeof v !== "string") return { ok: false };
  const t = v.trim();
  if (t.length < 1 || t.length > SUBJECT_MAX || !B64URL.test(t)) return { ok: false };
  return { ok: true, subject: t };
}

export function cleanSignature(v: unknown): Buffer | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (t.length < SIGNATURE_MIN || t.length > SIGNATURE_MAX || !B64URL.test(t)) return null;
  return Buffer.from(t, "base64url");
}

export interface SignTextInput {
  /** The academy (`ten_…`). */
  tenantId: string;
  /** The challenge (`wpc_…`). */
  challengeId: string;
  /** The bound phone (`wdv_…`). */
  deviceId: string;
  purpose: PresencePurpose;
  subject: string | null;
  /** 32 random bytes, base64url. */
  nonce: string;
  expiresAt: Date;
}

/**
 * The text the phone signs, one field a line: everything the server checks again at use (the academy, the phone, the purpose
 * and the subject) is inside it, so a signature for one purpose or academy can't be replayed for another.
 */
export function signText(i: SignTextInput): string {
  return [
    "academorix-presence-proof:v1",
    `tenant:${i.tenantId}`,
    `challenge:${i.challengeId}`,
    `device:${i.deviceId}`,
    `purpose:${i.purpose}`,
    `subject:${i.subject ?? "-"}`,
    `nonce:${i.nonce}`,
    `expires:${i.expiresAt.toISOString()}`,
  ].join("\n");
}

export function parsePublicKey(key: string): KeyObject | null {
  if (typeof key !== "string" || !B64URL.test(key)) return null;
  const raw = Buffer.from(key, "base64url");
  try {
    if (raw.length === 65 && raw[0] === 0x04) {
      // The iOS export of a P-256 key: the uncompressed point.
      return createPublicKey({
        key: {
          kty: "EC",
          crv: "P-256",
          x: raw.subarray(1, 33).toString("base64url"),
          y: raw.subarray(33, 65).toString("base64url"),
        },
        format: "jwk",
      });
    }
    const k = createPublicKey({ key: raw, format: "der", type: "spki" });
    const d = k.asymmetricKeyDetails;
    if (k.asymmetricKeyType === "ec" && d?.namedCurve === "prime256v1") return k;
    if (k.asymmetricKeyType === "rsa" && (d?.modulusLength ?? 0) >= 2048) return k;
    return null;
  } catch {
    return null;
  }
}

export function verifySignature(key: KeyObject, text: string, signature: Buffer): boolean {
  const data = Buffer.from(text, "utf8");
  try {
    if (key.asymmetricKeyType === "ec")
      return verify(
        "sha256",
        data,
        { key, dsaEncoding: signature.length === 64 ? "ieee-p1363" : "der" },
        signature,
      );
    if (key.asymmetricKeyType === "rsa") return verify("sha256", data, key, signature);
    return false;
  } catch {
    return false;
  }
}

export function challengeVerdict(input: {
  challenge: { staffId: string; expiresAt: Date; usedAt: Date | null } | null;
  callerId: string;
  now: Date;
}): "ok" | "not_found" | "used" | "expired" {
  const c = input.challenge;
  if (!c || c.staffId !== input.callerId) return "not_found";
  if (c.usedAt) return "used";
  if (c.expiresAt.getTime() <= input.now.getTime()) return "expired";
  return "ok";
}

export type ProofUseVerdict =
  | "ok"
  | "not_found"
  | "used"
  | "wrong_purpose"
  | "stale"
  | "not_verified"
  | "manual_not_accepted";

export function proofUseVerdict(input: {
  proof: {
    staffId: string | null;
    method: PresenceMethod;
    verified: boolean;
    purpose: PresencePurpose;
    subject: string | null;
    at: Date;
    spentAt: Date | null;
  } | null;
  /** The person spending it: only their own proof is usable. */
  callerId: string;
  purpose: PresencePurpose;
  subject: string | null;
  now: Date;
  /** Whether the reader takes a manager's manual entry (the inspection visit does; the clock never). */
  acceptManual: boolean;
}): ProofUseVerdict {
  const p = input.proof;
  if (!p || p.staffId === null || p.staffId !== input.callerId) return "not_found";
  if (p.spentAt) return "used";
  if (p.purpose !== input.purpose || (p.subject ?? null) !== (input.subject ?? null))
    return "wrong_purpose";
  const age = input.now.getTime() - p.at.getTime();
  if (age > PROOF_USE_SECONDS * 1000 || age < -PROOF_USE_SECONDS * 1000) return "stale";
  if (p.method === "manual") return input.acceptManual ? "ok" : "manual_not_accepted";
  if (!p.verified) return "not_verified";
  return "ok";
}

export function clockProofRule(
  setting: PresenceProofSetting,
  hasProof: boolean,
): "ok" | "required" {
  return setting === "require" && !hasProof ? "required" : "ok";
}

/** Anything but "require" is "optional": an unknown stored value never starts refusing clock-ins. */
export const presenceProofOf = (v: unknown): PresenceProofSetting =>
  v === "require" ? "require" : "optional";
