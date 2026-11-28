import type { BoundDevice, DeviceKind, DevicePlatform } from "../contracts/presence";

/*
 * The platform attestation of a device, judged (BACKEND-BRIEF.md section 12, "Device proof and attestation";
 * IN-8 / OV-5). When a device is bound, the server checks what the operating system says about the app and the
 * device: Apple's App Attest on an iPhone, Google's Play Integrity on an Android phone, a WebAuthn attestation
 * statement for a browser's passkey. The cryptography (Apple's certificate chain, Google's decoded verdict, the
 * WebAuthn statement's signature) is the service's platform layer; what it found arrives here as claims, and these
 * rules decide the verdict that is stored on the device. No clock and no random: the caller passes the times.
 *
 * The verdict FAILS CLOSED: no evidence is `unavailable`, never `ok`; a claim that is missing, the wrong type or
 * the wrong word counts as a problem; an attestation of another platform than the device says it is is `failed`.
 * A failed attestation does not refuse the binding by itself (it is stored and every stamp from that device is
 * flagged), but a WebAuthn ceremony that does not answer this binding's challenge, origin and relying party is not
 * a binding at all (`ceremonyOk: false`): the caller refuses it with `assertion_invalid`.
 */

export type AttestationVerdict = "ok" | "failed" | "unavailable";

export type AttestationProblem =
  /** No evidence was sent, or the platform layer could not read it. */
  | "missing"
  /** The certificate chain, the token or the statement's signature did not verify. */
  | "signature"
  /** The evidence does not answer the challenge this binding issued. */
  | "challenge_mismatch"
  /** The evidence is for another app (bundle, package or relying party). */
  | "app_mismatch"
  /** The evidence is for another key than the one being bound. */
  | "key_mismatch"
  /** A development build's attestation where only production is allowed. */
  | "environment"
  /** App Attest's counter is not zero at attestation. */
  | "counter"
  /** The evidence is older than the allowed age, or from the future. */
  | "stale"
  /** Play Integrity: the device does not meet device integrity. */
  | "device_integrity"
  /** Play Integrity: the app is not the one Play recognises, or its signing certificate is not ours. */
  | "app_unrecognised"
  /** Play Integrity: the app was not installed from Play (when a licence is required). */
  | "licence"
  /** WebAuthn: the page's origin is not the authority's. */
  | "origin_mismatch"
  /** WebAuthn: the client data is not a creation (`webauthn.create`). */
  | "ceremony_type"
  /** WebAuthn: the user was not present, or not verified (a biometric or the device PIN). */
  | "user_not_present"
  | "user_not_verified"
  /** The evidence's format does not belong to the device's platform. */
  | "platform_mismatch";

/** What Apple's App Attest says, after the service checked the certificate chain to Apple's root. */
export interface AppAttestClaims {
  format: "app_attest";
  /** The x5c chain verified to Apple's App Attest root and the leaf is in date. */
  chainVerified: boolean;
  /** The leaf certificate's nonce equals SHA-256(authenticatorData || SHA-256(challenge)). */
  nonceMatches: boolean;
  /** The authenticator data's rpIdHash equals SHA-256 of `<team id>.<bundle id>`. */
  appIdMatches: boolean;
  /** The key id sent equals SHA-256 of the leaf's public key and the credential id. */
  keyIdMatches: boolean;
  /** The authenticator data's sign counter (zero at attestation). */
  counter: number;
  /** The AAGUID: `appattest` (production) or `appattestdevelop`. */
  aaguid: string;
}

/** What Google's Play Integrity verdict says, after the service decoded it with Google. */
export interface PlayIntegrityClaims {
  format: "play_integrity";
  /** The token was decoded and verified by Google (or decrypted and verified locally). */
  tokenVerified: boolean;
  requestPackageName: string;
  /** The request hash or nonce in the verdict equals the one this binding issued. */
  requestHashMatches: boolean;
  timestampMillis: number;
  appRecognitionVerdict: string;
  /** The app's signing certificates (SHA-256, base64url) as Play saw them. */
  certificateSha256Digests: readonly string[];
  deviceRecognitionVerdict: readonly string[];
  appLicensingVerdict?: string;
}

/** What a WebAuthn creation said, after the service parsed the client data and the attestation object. */
export interface WebAuthnCreationClaims {
  format: "webauthn";
  /** `none`, `packed`, `apple`, `android-key`, `tpm`, ... */
  fmt: string;
  /** The attestation statement verified (always false for `none`, which has no statement). */
  statementVerified: boolean;
  clientDataType: string;
  challengeMatches: boolean;
  originMatches: boolean;
  rpIdHashMatches: boolean;
  credentialIdMatches: boolean;
  userPresent: boolean;
  userVerified: boolean;
}

export type AttestationEvidence = AppAttestClaims | PlayIntegrityClaims | WebAuthnCreationClaims;

/** What the authority's deployment expects of an attestation. */
export interface AttestationExpectations {
  /** Android: the package name of the inspector app. */
  androidPackageName: string;
  /** Android: the app's signing certificate digests (SHA-256, base64url) Play may report. */
  androidCertificateDigests: readonly string[];
  /** Accept App Attest's development environment (a test build only; never in production). */
  allowDevelopment: boolean;
  /** Ask Play for a licensed install (`LICENSED`). */
  requirePlayLicence: boolean;
  /** How old an attestation may be when it arrives, in milliseconds (default `ATTESTATION_MAX_AGE_MS`). */
  maxAgeMs?: number;
}

/** An attestation must be made for this binding and arrive within ten minutes (the binding's own window is shorter). */
export const ATTESTATION_MAX_AGE_MS = 10 * 60_000;
/** A device clock may run ahead of the server's by this much before a timestamp is "from the future". */
export const ATTESTATION_FUTURE_SKEW_MS = 2 * 60_000;

export interface AttestationJudgement {
  verdict: AttestationVerdict;
  problems: readonly AttestationProblem[];
  /** The WebAuthn ceremony answered this binding (challenge, origin, relying party, credential, user present). */
  ceremonyOk: boolean;
}

const FORMAT_PLATFORM: Record<AttestationEvidence["format"], DevicePlatform> = {
  app_attest: "ios",
  play_integrity: "android",
  webauthn: "web",
};

const yes = (v: unknown): boolean => v === true;

function appAttestProblems(c: AppAttestClaims, expect: AttestationExpectations) {
  const p: AttestationProblem[] = [];
  if (!yes(c.chainVerified)) p.push("signature");
  if (!yes(c.nonceMatches)) p.push("challenge_mismatch");
  if (!yes(c.appIdMatches)) p.push("app_mismatch");
  if (!yes(c.keyIdMatches)) p.push("key_mismatch");
  if (c.counter !== 0) p.push("counter");
  const env = c.aaguid;
  if (!(env === "appattest" || (env === "appattestdevelop" && expect.allowDevelopment)))
    p.push("environment");
  return p;
}

function playIntegrityProblems(
  c: PlayIntegrityClaims,
  expect: AttestationExpectations,
  nowMs: number,
) {
  const p: AttestationProblem[] = [];
  if (!yes(c.tokenVerified)) p.push("signature");
  if (!yes(c.requestHashMatches)) p.push("challenge_mismatch");
  if (c.requestPackageName !== expect.androidPackageName) p.push("app_mismatch");
  const maxAge = expect.maxAgeMs ?? ATTESTATION_MAX_AGE_MS;
  const age = nowMs - c.timestampMillis;
  if (!Number.isFinite(age) || !(age <= maxAge) || !(age >= -ATTESTATION_FUTURE_SKEW_MS))
    p.push("stale");
  const digests = Array.isArray(c.certificateSha256Digests) ? c.certificateSha256Digests : [];
  if (
    c.appRecognitionVerdict !== "PLAY_RECOGNIZED" ||
    digests.length === 0 ||
    !digests.every((d) => expect.androidCertificateDigests.includes(d))
  )
    p.push("app_unrecognised");
  const device = Array.isArray(c.deviceRecognitionVerdict) ? c.deviceRecognitionVerdict : [];
  if (!device.includes("MEETS_DEVICE_INTEGRITY") && !device.includes("MEETS_STRONG_INTEGRITY"))
    p.push("device_integrity");
  if (expect.requirePlayLicence && c.appLicensingVerdict !== "LICENSED") p.push("licence");
  return p;
}

/** The problems of a WebAuthn creation that mean it did not answer THIS binding (the caller refuses those). */
const CEREMONY: readonly AttestationProblem[] = [
  "ceremony_type",
  "challenge_mismatch",
  "origin_mismatch",
  "app_mismatch",
  "key_mismatch",
  "user_not_present",
];

function webAuthnProblems(c: WebAuthnCreationClaims) {
  const p: AttestationProblem[] = [];
  if (c.clientDataType !== "webauthn.create") p.push("ceremony_type");
  if (!yes(c.challengeMatches)) p.push("challenge_mismatch");
  if (!yes(c.originMatches)) p.push("origin_mismatch");
  if (!yes(c.rpIdHashMatches)) p.push("app_mismatch");
  if (!yes(c.credentialIdMatches)) p.push("key_mismatch");
  if (!yes(c.userPresent)) p.push("user_not_present");
  if (!yes(c.userVerified)) p.push("user_not_verified");
  return p;
}

/**
 * The verdict on a device's attestation. `ok` only when every claim holds; `unavailable` when nothing was sent
 * (or a passkey made with the `none` format, which says nothing about the device); `failed` for anything else.
 */
export function judgeAttestation(
  device: { kind: DeviceKind; platform: DevicePlatform },
  evidence: AttestationEvidence | undefined | null,
  expect: AttestationExpectations,
  nowMs: number,
): AttestationJudgement {
  if (!evidence || typeof evidence !== "object" || !(evidence.format in FORMAT_PLATFORM))
    return {
      verdict: "unavailable",
      problems: ["missing"],
      ceremonyOk: device.kind !== "web",
    };
  if (FORMAT_PLATFORM[evidence.format] !== device.platform)
    return { verdict: "failed", problems: ["platform_mismatch"], ceremonyOk: false };

  if (evidence.format === "webauthn") {
    const problems = webAuthnProblems(evidence);
    const ceremonyOk = !problems.some((p) => CEREMONY.includes(p));
    if (problems.length > 0) return { verdict: "failed", problems, ceremonyOk };
    if (evidence.fmt === "none" || !yes(evidence.statementVerified))
      return {
        verdict: "unavailable",
        problems: evidence.fmt === "none" ? ["missing"] : ["signature"],
        ceremonyOk,
      };
    return { verdict: "ok", problems: [], ceremonyOk };
  }
  const problems =
    evidence.format === "app_attest"
      ? appAttestProblems(evidence, expect)
      : playIntegrityProblems(evidence, expect, nowMs);
  return { verdict: problems.length === 0 ? "ok" : "failed", problems, ceremonyOk: true };
}

/**
 * What the device record keeps. A browser's passkey keeps `not_applicable`: its assurance is the passkey
 * (`web_passkey`), never a claim about the machine; a phone keeps the verdict, so a phone with no attestation is
 * `unavailable` and never `ok` (the brief: "never ok for a missing one").
 */
export function storedAttestationOf(
  kind: DeviceKind,
  judgement: AttestationJudgement,
): BoundDevice["attestation"] {
  return kind === "web" ? "not_applicable" : judgement.verdict;
}
