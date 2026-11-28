import { createHash, randomBytes } from "node:crypto";

import {
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type Uint8Array_,
} from "@simplewebauthn/server";

/*
 * The device proof (ACA-810, ADR 0076): ONE server verifier for the browser's platform passkey and
 * the phone app's native passkey (react-native-passkey, the system passkey UI). Pure: no store, no
 * clock of its own, no secret. The store and the endpoints are device-proof-store.ts and
 * device-proof-api.ts; Oversight (the inspector's stamps, platform ask A12) and Workforce (W5, W6)
 * call `verifyDeviceProof` through identity and never verify a signature themselves.
 *
 *   - Device binding = a WebAuthn credential registered to that person for that purpose
 *     (`bindingOptions` -> the platform ceremony -> `verifyBinding`). The attestation the platform
 *     gave is verified by the library and stored as it was: `none` is recorded as unverified, never
 *     as "ok".
 *   - The signed challenge = a WebAuthn assertion over a single-use challenge the product issued
 *     (`verifyProof`), with user verification REQUIRED (Face ID, a fingerprint or the device
 *     passcode: the owner was present). The signature counter never goes back (a cloned key).
 *   - The place check stays the product's own step; offline challenges follow ACA-883 (at most five
 *     single-use challenges per purpose in a visit pack, services/oversight/presence-rules.ts).
 *
 * Every refusal is the same word (`DEVICE_PROOF_REFUSED`): an unknown key, another person's key, a
 * revoked key, a wrong origin, a stale counter and a bad signature are not told apart.
 */

/** Who a device key is bound for. A key bound for one purpose never proves the other. */
export const DEVICE_PROOF_PURPOSES = ["oversight", "workforce"] as const;
export type DeviceProofPurpose = "oversight" | "workforce";

export const isDeviceProofPurpose = (v: unknown): v is DeviceProofPurpose =>
  typeof v === "string" && (DEVICE_PROOF_PURPOSES as readonly string[]).includes(v);

/** A binding challenge lives five minutes and is used once. */
export const BINDING_CHALLENGE_TTL_MS = 5 * 60_000;
/** The platform sheet waits at most this long. */
export const CEREMONY_TIMEOUT_MS = 120_000;
/** At most this many live keys per person and purpose (a phone, a tablet, a replacement). */
export const MAX_DEVICE_KEYS = 5;

/** The one refusal of every unusable binding or proof. */
export const DEVICE_PROOF_REFUSED = "device_proof_refused";

/** ES256 and RS256 only: what every platform authenticator makes; never an algorithm we can't check. */
export const DEVICE_PROOF_ALGORITHMS = [-7, -257];

const B64URL = /^[A-Za-z0-9_-]{16,512}$/;

/** 256 random bits base64url is 43 characters; the library's own challenges are the same shape. */
export const isChallengeShape = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{43,128}$/.test(v);

/** 256 random bits for a binding ceremony. */
export function newBindingChallenge(): Uint8Array {
  return new Uint8Array(randomBytes(32));
}

/** What the server keeps of a challenge: its SHA-256, never the bytes. */
export function challengeDigest(challenge: string): string {
  return createHash("sha256").update(challenge, "utf8").digest("hex");
}

/**
 * The WebAuthn user handle of a device key: derived from the person and the purpose, never their
 * sign-in passkey's handle, so a device key never replaces the sign-in passkey on the same
 * authenticator (an authenticator keeps one discoverable key per RP id and user handle).
 */
export function deviceUserHandle(userId: string, purpose: DeviceProofPurpose): Uint8Array {
  return new Uint8Array(
    createHash("sha256").update(`device-proof\n${purpose}\n${userId}`, "utf8").digest(),
  );
}

/** Where a ceremony may have happened: the relying party and the origins it accepts. */
export interface DeviceProofParty {
  /** The WebAuthn RP id (`envConfig().passkeyRpId`). */
  rpId: string;
  rpName: string;
  /** The native origins the phone app's ceremony reports (`envConfig().passkeyNativeOrigins`). */
  nativeOrigins: readonly string[];
}

/**
 * Whether `origin` may report a ceremony for `party`: the phone app's native origins exactly, or an
 * https page on the RP id or a host under it (the browser refuses an RP id that is not a suffix of
 * the page's host, so this only narrows). Plain http is accepted for `localhost` only, when the RP
 * id is `localhost` (local development).
 */
export function originAllowed(party: DeviceProofParty, origin: string): boolean {
  if (party.nativeOrigins.includes(origin)) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.origin !== origin) return false;
  const host = url.hostname;
  const underRp = host === party.rpId || host.endsWith(`.${party.rpId}`);
  if (url.protocol === "https:") return underRp;
  return url.protocol === "http:" && party.rpId === "localhost" && host === "localhost";
}

/** The origin and challenge the platform wrote into clientDataJSON, for the ceremony expected. */
export function clientDataOf(
  clientDataJSON: string,
  ceremony: "webauthn.create" | "webauthn.get",
): { origin: string; challenge: string } | null {
  try {
    const data = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8")) as {
      type?: unknown;
      origin?: unknown;
      challenge?: unknown;
    };
    if (data.type !== ceremony) return null;
    if (typeof data.origin !== "string" || typeof data.challenge !== "string") return null;
    return { origin: data.origin, challenge: data.challenge };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------
// Binding: the key a device makes.

/** A key already bound, as the binding options exclude it. */
export interface BoundKeyRef {
  credentialId: string;
  transports: readonly string[];
}

/**
 * Creation options for the platform ceremony: a platform authenticator (the phone or computer
 * itself, not a roaming key), user verification required, the platform's attestation asked for
 * (`direct`), ES256 / RS256 only, the person's existing keys excluded.
 */
export async function bindingOptions(input: {
  party: DeviceProofParty;
  userId: string;
  purpose: DeviceProofPurpose;
  /** What the platform sheet shows as the account: the person's email or name. */
  userName: string;
  /**
   * The challenge's raw bytes (`newBindingChallenge`). The options carry them base64url-encoded
   * (`options.challenge`): that string is what the platform signs and what the store keeps the
   * digest of.
   */
  challenge: Uint8Array;
  exclude: readonly BoundKeyRef[];
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return generateRegistrationOptions({
    rpName: input.party.rpName,
    rpID: input.party.rpId,
    userName: input.userName,
    userDisplayName: input.userName,
    userID: deviceUserHandle(input.userId, input.purpose) as Uint8Array_,
    challenge: input.challenge as Uint8Array_,
    timeout: CEREMONY_TIMEOUT_MS,
    attestationType: "direct",
    excludeCredentials: input.exclude.map((k) => ({
      id: k.credentialId,
      transports: k.transports as AuthenticatorTransportFuture[],
    })),
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      residentKey: "preferred",
      userVerification: "required",
    },
    supportedAlgorithmIDs: DEVICE_PROOF_ALGORITHMS,
  });
}

/** What the server stores of a bound key: the public half and what the platform said, never a secret. */
export interface BoundCredential {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: string[];
  aaguid: string;
  /** The attestation format the platform gave (`none`, `apple`, `android-key`, `packed`, ...). */
  attestationFormat: string;
  /** True only when the platform gave an attestation statement and the library verified it. */
  attestationVerified: boolean;
  /** `singleDevice` = the key never leaves this device; `multiDevice` = a synced passkey. */
  deviceType: "singleDevice" | "multiDevice";
  backedUp: boolean;
  /** The origin the ceremony reported (an https page or the phone app's native origin). */
  origin: string;
}

export type BindingResult =
  | { ok: true; credential: BoundCredential }
  | { ok: false; refusal: typeof DEVICE_PROOF_REFUSED };

const refused = { ok: false, refusal: DEVICE_PROOF_REFUSED } as const;

/**
 * Verifies the platform's answer to `bindingOptions`: the challenge is the one issued, the origin is
 * one the party accepts, the RP id hash matches, the person was verified, the attestation statement
 * (when there is one) checks out against the platform's root. Anything else is `refused`.
 */
export async function verifyBinding(input: {
  party: DeviceProofParty;
  response: RegistrationResponseJSON;
  challenge: string;
}): Promise<BindingResult> {
  const { response, party } = input;
  if (!response || response.type !== "public-key" || !B64URL.test(response.id ?? ""))
    return refused;
  const client = clientDataOf(response.response?.clientDataJSON ?? "", "webauthn.create");
  if (!client || !originAllowed(party, client.origin)) return refused;
  try {
    const v = await verifyRegistrationResponse({
      response,
      expectedChallenge: input.challenge,
      expectedOrigin: client.origin,
      expectedRPID: party.rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: DEVICE_PROOF_ALGORITHMS,
    });
    if (!v.verified || !v.registrationInfo.userVerified) return refused;
    const info = v.registrationInfo;
    return {
      ok: true,
      credential: {
        credentialId: info.credential.id,
        publicKey: new Uint8Array(info.credential.publicKey),
        counter: info.credential.counter,
        transports: (response.response.transports ?? []).filter((t) => typeof t === "string"),
        aaguid: info.aaguid,
        attestationFormat: info.fmt,
        attestationVerified: info.fmt !== "none",
        deviceType: info.credentialDeviceType,
        backedUp: info.credentialBackedUp,
        origin: client.origin,
      },
    };
  } catch {
    return refused;
  }
}

// ---------------------------------------------------------------------------------------------------
// Proof: the device signs a challenge.

/**
 * Request options for the platform ceremony that signs `challenge`: only the person's keys for this
 * purpose are allowed, user verification required. The product hands these to the device with its
 * challenge (online, or in a visit pack for offline challenges).
 */
export function proofRequestOptions(input: {
  party: DeviceProofParty;
  challenge: string;
  keys: readonly BoundKeyRef[];
}): PublicKeyCredentialRequestOptionsJSON {
  return {
    challenge: input.challenge,
    rpId: input.party.rpId,
    timeout: CEREMONY_TIMEOUT_MS,
    userVerification: "required",
    allowCredentials: input.keys.map((k) => ({
      id: k.credentialId,
      type: "public-key",
      transports: k.transports as AuthenticatorTransportFuture[],
    })),
  };
}

/** A stored key, as the verifier needs it. */
export interface StoredDeviceKey {
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports: readonly string[];
}

export type ProofResult =
  | { ok: true; credentialId: string; newCounter: number; origin: string }
  | { ok: false; refusal: typeof DEVICE_PROOF_REFUSED };

/**
 * Verifies an assertion: made by `key` (the caller looked it up for this person and purpose), over
 * exactly `challenge`, at an accepted origin, with the person verified, signature valid against the
 * stored public key, counter moving forward. The caller has already checked the challenge itself is
 * live and unused (its own single-use store) and stores `newCounter`.
 */
export async function verifyProof(input: {
  party: DeviceProofParty;
  response: AuthenticationResponseJSON;
  challenge: string;
  key: StoredDeviceKey | null;
}): Promise<ProofResult> {
  const { response, party, key } = input;
  if (!key || !response || response.type !== "public-key") return refused;
  if (response.id !== key.credentialId || response.rawId !== key.credentialId) return refused;
  const client = clientDataOf(response.response?.clientDataJSON ?? "", "webauthn.get");
  if (!client || !originAllowed(party, client.origin)) return refused;
  if (client.challenge !== input.challenge) return refused;
  try {
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge: input.challenge,
      expectedOrigin: client.origin,
      expectedRPID: party.rpId,
      requireUserVerification: true,
      credential: {
        id: key.credentialId,
        publicKey: key.publicKey as Uint8Array_,
        counter: key.counter,
        transports: key.transports as AuthenticatorTransportFuture[],
      },
    });
    if (!v.verified || !v.authenticationInfo.userVerified) return refused;
    return {
      ok: true,
      credentialId: key.credentialId,
      newCounter: v.authenticationInfo.newCounter,
      origin: client.origin,
    };
  } catch {
    return refused;
  }
}
