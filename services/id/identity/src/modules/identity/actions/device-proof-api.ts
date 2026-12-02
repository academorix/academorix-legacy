import { fromPublicId, tryFromPublicId } from "@academorix/db";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { api, type Header } from "encore.dev/api";

import { caller } from "../../../../../../platform/service-kit/authz";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { hit, type RateLimitRule } from "../../../../../../platform/service-kit/rate-limit";
import { requireFreshSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { idempotencyStore, signupAttempts } from "../../../infra/cache";
import { db } from "../../../database/database";
import {
  bindingOptions,
  challengeDigest,
  clientDataOf,
  DEVICE_PROOF_REFUSED,
  isChallengeShape,
  isDeviceProofPurpose,
  newBindingChallenge,
  proofRequestOptions,
  verifyBinding,
  verifyProof,
  type DeviceProofParty,
  type DeviceProofPurpose,
} from "./device-proof";
import {
  advanceCounter,
  counterOf,
  insertKey,
  liveKeyByCredential,
  liveKeys,
  revokeKey,
  saveBindingChallenge,
  takeBindingChallenge,
  type DeviceKeyRow,
} from "./device-proof-store";
import type {
  NativePasskeyAssertionWire,
  PasskeyRequestOptionsWire,
} from "./passkey-sign-in.action";
import type {
  NativePasskeyRegistrationWire,
  PasskeyCreationOptionsWire,
} from "../../security/actions/security.action";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";

/*
 * The device proof's endpoints (ACA-810, ADR 0076). One verifier (device-proof.ts) for the browser's
 * platform passkey and the phone app's native passkey (react-native-passkey).
 *
 *   POST   /identity/me/device-keys/options          creation options for binding this device   [authority]
 *   POST   /identity/me/device-keys                  verify and store the key the platform made  [authority]
 *   GET    /identity/me/device-keys?purpose=         the person's own live keys                  [authority]
 *   DELETE /identity/me/device-keys/:credentialId    revoke one of the person's own keys         [authority]
 *   internal deviceProofOptions                       request options to sign a product's challenge
 *   internal verifyDeviceProof                        check an assertion for a product
 *
 * The `authority` tag lets an Oversight official call these (lib/principal-guard.ts); an academy
 * member (Workforce) calls them as anyone does. They are not `personal`: a realm that asks for a
 * second factor gets it before a device can be bound. Binding needs a fresh second factor (a stolen
 * session alone never binds a key). The person is always the caller: no user id is read from a
 * public request.
 *
 * Products (services/oversight, Workforce) keep their own single-use challenges (ACA-883: at most
 * five per purpose in a visit pack) and the place check; they ask `verifyDeviceProof` for the
 * signature and never verify one themselves. `verifyDeviceProof` answers `ok: false` with one word
 * for every failure, so a product refuses with its own uniform code.
 */

const BIND_LIMIT = {
  bucket: "device-key-bind",
  max: 20,
  windowMs: 3_600_000,
} as const satisfies RateLimitRule;

const NOT_CONFIGURED = "device proof isn't set up for this environment yet";
const REFUSED_MESSAGE = "the device couldn't be verified; try again";

/** A WebAuthn value as the wire type that names it: the library's JSON and the contract describe the same document. */
const wireAs = <T>(value: unknown): T => value as T;

function party(): DeviceProofParty {
  const c = envConfig();
  if (!c.passkeyRpId) throw coded.failedPrecondition("identity_not_configured", NOT_CONFIGURED);
  return { rpId: c.passkeyRpId, rpName: "Academorix", nativeOrigins: c.passkeyNativeOrigins };
}

function purposeOf(v: unknown): DeviceProofPurpose {
  if (!isDeviceProofPurpose(v))
    throw coded.invalidArgument("invalid_input", "purpose must be oversight or workforce");
  return v;
}

const refusedError = () =>
  coded.invalidArgument("identity_passkey_could_not_be_verified_try", REFUSED_MESSAGE);

export interface DeviceKeyWire {
  /** The WebAuthn credential id (base64url): the handle to revoke this key by. */
  credentialId: string;
  purpose: DeviceProofPurpose;
  label: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  /** The platform's attestation format (`none`, `apple`, `android-key`, `packed` ...). */
  attestationFormat: string;
  /** False for `none` (a browser usually gives none): never "ok" for a missing attestation. */
  attestationVerified: boolean;
  /** `singleDevice`: the key never leaves this device; `multiDevice`: a synced passkey. */
  deviceType: string;
  backedUp: boolean;
}

export const deviceKeyWire = (r: DeviceKeyRow): DeviceKeyWire => ({
  credentialId: r.credential_id,
  purpose: r.purpose,
  label: r.label,
  createdAt: r.created_at.toISOString(),
  lastUsedAt: r.last_used_at ? r.last_used_at.toISOString() : null,
  attestationFormat: r.attestation_format,
  attestationVerified: r.attestation_verified,
  deviceType: r.device_type,
  backedUp: r.backed_up,
});

/* ------------------------------------------------------------------------------- binding */

export interface DeviceKeyOptionsRequest {
  purpose: DeviceProofPurpose;
}

export interface DeviceKeyOptionsResponse {
  /** PublicKeyCredentialCreationOptionsJSON: hand it to the platform passkey API as is. */
  options: PasskeyCreationOptionsWire;
}

/** `POST /identity/me/device-keys/options` — creation options for binding this device. */
export const deviceKeyOptions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/device-keys/options",
    tags: ["authority"],
  },
  async (req: DeviceKeyOptionsRequest): Promise<DeviceKeyOptionsResponse> =>
    guard(async () => {
      const a = caller();
      requireFreshSecondFactor(a);
      const purpose = purposeOf(req.purpose);
      const p = party();
      await hit(signupAttempts, BIND_LIMIT, a.userID);
      const userId = fromPublicId("user", a.userID);
      const user = await db.queryRow<{ email: string }>`
        SELECT email FROM "user" WHERE id = ${userId}`;
      if (!user) throw coded.unauthenticated("sign_in_required", "sign in required");
      const keys = await liveKeys(userId, purpose);
      const options = await bindingOptions({
        party: p,
        userId,
        purpose,
        userName: user.email,
        challenge: newBindingChallenge(),
        exclude: keys.map((k) => ({ credentialId: k.credential_id, transports: k.transports })),
      });
      await saveBindingChallenge(userId, purpose, challengeDigest(options.challenge));
      return { options: wireAs<PasskeyCreationOptionsWire>(options) };
    }),
);

export interface AddDeviceKeyRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  purpose: DeviceProofPurpose;
  /** A name the person gives this device ("Work phone"); at most 60 characters. */
  label?: string;
  /** RegistrationResponseJSON from the platform passkey API. */
  response: NativePasskeyRegistrationWire;
}

/** `POST /identity/me/device-keys` — verify and store the key the platform made. */
export const addDeviceKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/device-keys",
    tags: ["authority"],
  },
  async (req: AddDeviceKeyRequest): Promise<DeviceKeyWire> =>
    guard(async () => {
      const a = caller();
      requireFreshSecondFactor(a);
      const purpose = purposeOf(req.purpose);
      const p = party();
      const label = req.label?.trim().slice(0, 60) || null;
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `addDeviceKey:${a.userID}:${purpose}`,
          key: req.idempotencyKey,
        },
        async () => {
          const userId = fromPublicId("user", a.userID);
          const client = clientDataOf(
            req.response?.response?.clientDataJSON ?? "",
            "webauthn.create",
          );
          if (!client || !isChallengeShape(client.challenge)) throw refusedError();
          // Single use first: a replayed or foreign answer spends nothing of the person's.
          if (!(await takeBindingChallenge(userId, purpose, challengeDigest(client.challenge))))
            throw refusedError();
          const v = await verifyBinding({
            party: p,
            response: wireAs<RegistrationResponseJSON>(req.response),
            challenge: client.challenge,
          });
          if (!v.ok) throw refusedError();
          const row = await insertKey(userId, purpose, v.credential, label);
          if (!row)
            throw coded.resourceExhausted(
              "rate_limited",
              "this account has bound the most devices it can; remove one first",
            );
          await recordSecurityEvent({
            action: "passkey.added",
            actorId: a.userID,
            subjectId: a.userID,
            details: {
              kind: "device_key",
              purpose,
              attestation: v.credential.attestationFormat,
              attestation_verified: v.credential.attestationVerified,
            },
          });
          return deviceKeyWire(row);
        },
      );
    }),
);

/** `GET /identity/me/device-keys?purpose=` — the person's own live keys for a purpose. */
export const listDeviceKeys = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/me/device-keys",
    tags: ["authority"],
  },
  async (req: { purpose: DeviceProofPurpose }): Promise<{ keys: DeviceKeyWire[] }> =>
    guard(async () => {
      const a = caller();
      const purpose = purposeOf(req.purpose);
      const rows = await liveKeys(fromPublicId("user", a.userID), purpose);
      return { keys: rows.map(deviceKeyWire) };
    }),
);

/** `DELETE /identity/me/device-keys/:credentialId?purpose=` — revoke one of the person's own keys. */
export const removeDeviceKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/identity/me/device-keys/:credentialId",
    tags: ["authority"],
  },
  async (req: {
    credentialId: string;
    purpose: DeviceProofPurpose;
  }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = caller();
      const purpose = purposeOf(req.purpose);
      const userId = fromPublicId("user", a.userID);
      const row = await liveKeyByCredential(userId, purpose, req.credentialId);
      // Another person's key, a revoked one and an unknown one answer the same.
      if (!row || !(await revokeKey(userId, row.id)))
        throw coded.notFound("identity_not_found", "no such device");
      await recordSecurityEvent({
        action: "passkey.removed",
        actorId: a.userID,
        subjectId: a.userID,
        details: { kind: "device_key", purpose },
      });
      return { removed: true };
    }),
);

/* ------------------------------------------------------------------- products: the proof */

export interface DeviceProofOptionsRequest {
  /** The official's or member's public user id, from the calling service's own AuthData. */
  userId: string;
  purpose: DeviceProofPurpose;
  /** The product's single-use challenge (base64url, 256 bits). */
  challenge: string;
}

export interface DeviceProofOptionsResponse {
  /** PublicKeyCredentialRequestOptionsJSON for the platform passkey API. */
  options: PasskeyRequestOptionsWire;
  /** False = no live key for this purpose: the product asks the person to bind this device first. */
  bound: boolean;
}

/** internal `deviceProofOptions` — request options for signing a product's challenge on the device. */
export const deviceProofOptions = api(
  { expose: false, method: "POST", path: "/internal/identity/device-proof/options" },
  async (req: DeviceProofOptionsRequest): Promise<DeviceProofOptionsResponse> =>
    guard(async () => {
      const purpose = purposeOf(req.purpose);
      if (!isChallengeShape(req.challenge))
        throw coded.invalidArgument("identity_challenge_is_invalid", "challenge is invalid");
      const userId = tryFromPublicId("user", req.userId);
      const keys = userId ? await liveKeys(userId, purpose) : [];
      const options = proofRequestOptions({
        party: party(),
        challenge: req.challenge,
        keys: keys.map((k) => ({ credentialId: k.credential_id, transports: k.transports })),
      });
      return { options: wireAs<PasskeyRequestOptionsWire>(options), bound: keys.length > 0 };
    }),
);

export interface VerifyDeviceProofRequest {
  /** The official's or member's public user id, from the calling service's own AuthData. */
  userId: string;
  purpose: DeviceProofPurpose;
  /** The product's challenge, already checked live and unused by the product's own store. */
  challenge: string;
  /** AuthenticationResponseJSON from the platform passkey API. */
  response: NativePasskeyAssertionWire;
}

export interface VerifyDeviceProofResponse {
  ok: boolean;
  /** Set when `ok` is false: the one word for every failure. */
  refusal: string | null;
  /** The key that signed (when `ok`). */
  credentialId: string | null;
  /** What the key's binding attestation said, for the product's own record (when `ok`). */
  attestationFormat: string | null;
  attestationVerified: boolean;
  deviceType: string | null;
}

const NO_PROOF: VerifyDeviceProofResponse = {
  ok: false,
  refusal: DEVICE_PROOF_REFUSED,
  credentialId: null,
  attestationFormat: null,
  attestationVerified: false,
  deviceType: null,
};

/**
 * internal `verifyDeviceProof` — checks an assertion over the product's challenge with the person's
 * live key for the purpose and moves the key's counter forward. Never throws for a bad proof: it
 * answers `ok: false` and the product refuses with its own word.
 */
export const verifyDeviceProof = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/identity/device-proof/verify",
    sensitive: true,
  },
  async (req: VerifyDeviceProofRequest): Promise<VerifyDeviceProofResponse> =>
    guard(async () => {
      const purpose = purposeOf(req.purpose);
      if (!isChallengeShape(req.challenge)) return NO_PROOF;
      const userId = tryFromPublicId("user", req.userId);
      const credentialId = typeof req.response?.id === "string" ? req.response.id : "";
      if (!userId || !credentialId) return NO_PROOF;
      const row = await liveKeyByCredential(userId, purpose, credentialId);
      if (!row) return NO_PROOF;
      const from = counterOf(row);
      const v = await verifyProof({
        party: party(),
        response: wireAs<AuthenticationResponseJSON>(req.response),
        challenge: req.challenge,
        key: {
          credentialId: row.credential_id,
          publicKey: new Uint8Array(row.public_key),
          counter: from,
          transports: row.transports,
        },
      });
      if (!v.ok) return NO_PROOF;
      if (!(await advanceCounter(row.id, from, v.newCounter))) return NO_PROOF;
      return {
        ok: true,
        refusal: null,
        credentialId: row.credential_id,
        attestationFormat: row.attestation_format,
        attestationVerified: row.attestation_verified,
        deviceType: row.device_type,
      };
    }),
);
