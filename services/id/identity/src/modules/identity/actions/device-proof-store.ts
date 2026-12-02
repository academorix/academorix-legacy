import { uuidv7 } from "@academorix/db";

import { db } from "../../../database/database";
import {
  BINDING_CHALLENGE_TTL_MS,
  MAX_DEVICE_KEYS,
  type BoundCredential,
  type DeviceProofPurpose,
} from "./device-proof";

/*
 * The device keys and binding challenges (migration 40; ACA-810, ADR 0076). Global tables,
 * code-enforced: every function takes the user id the endpoint read from AuthData (or that the
 * calling service passed for its own official), never one from a request body.
 */

/** Open binding challenges a person may hold at once; the oldest beyond this are dropped. */
export const MAX_OPEN_BINDING_CHALLENGES = 3;

/** Keeps a new binding challenge (its digest only) and drops expired and surplus ones. */
export async function saveBindingChallenge(
  userId: string,
  purpose: DeviceProofPurpose,
  digest: string,
  now = new Date(),
): Promise<void> {
  const expires = new Date(now.getTime() + BINDING_CHALLENGE_TTL_MS);
  await db.exec`
    DELETE FROM device_binding_challenges WHERE user_id = ${userId} AND expires_at <= ${now}
  `;
  await db.exec`
    INSERT INTO device_binding_challenges (digest, user_id, purpose, expires_at)
    VALUES (${digest}, ${userId}, ${purpose}, ${expires})
  `;
  await db.exec`
    DELETE FROM device_binding_challenges
    WHERE user_id = ${userId}
      AND digest NOT IN (
        SELECT digest FROM device_binding_challenges WHERE user_id = ${userId}
        ORDER BY expires_at DESC LIMIT ${MAX_OPEN_BINDING_CHALLENGES}
      )
  `;
}

/** Uses a binding challenge once: true when it was this person's, for this purpose, and live. */
export async function takeBindingChallenge(
  userId: string,
  purpose: DeviceProofPurpose,
  digest: string,
  now = new Date(),
): Promise<boolean> {
  const row = await db.queryRow<{ expires_at: Date }>`
    DELETE FROM device_binding_challenges
    WHERE digest = ${digest} AND user_id = ${userId} AND purpose = ${purpose}
    RETURNING expires_at
  `;
  return !!row && row.expires_at.getTime() > now.getTime();
}

export interface DeviceKeyRow {
  id: string;
  user_id: string;
  purpose: DeviceProofPurpose;
  credential_id: string;
  public_key: Buffer;
  counter: string | number;
  transports: string[];
  aaguid: string;
  attestation_format: string;
  attestation_verified: boolean;
  device_type: "singleDevice" | "multiDevice";
  backed_up: boolean;
  origin: string;
  label: string | null;
  created_at: Date;
  last_used_at: Date | null;
}

/** The person's live keys for a purpose, newest first. */
export async function liveKeys(
  userId: string,
  purpose: DeviceProofPurpose,
): Promise<DeviceKeyRow[]> {
  const out: DeviceKeyRow[] = [];
  for await (const r of db.query<DeviceKeyRow>`
    SELECT id, user_id, purpose, credential_id, public_key, counter, transports, aaguid,
           attestation_format, attestation_verified, device_type, backed_up, origin, label,
           created_at, last_used_at
    FROM device_credentials
    WHERE user_id = ${userId} AND purpose = ${purpose} AND revoked_at IS NULL
    ORDER BY created_at DESC
  `)
    out.push(r);
  return out;
}

/** One live key of this person for this purpose, by its WebAuthn credential id; null otherwise. */
export async function liveKeyByCredential(
  userId: string,
  purpose: DeviceProofPurpose,
  credentialId: string,
): Promise<DeviceKeyRow | null> {
  return db.queryRow<DeviceKeyRow>`
    SELECT id, user_id, purpose, credential_id, public_key, counter, transports, aaguid,
           attestation_format, attestation_verified, device_type, backed_up, origin, label,
           created_at, last_used_at
    FROM device_credentials
    WHERE user_id = ${userId} AND purpose = ${purpose} AND credential_id = ${credentialId}
      AND revoked_at IS NULL
  `;
}

/** Stores a verified key; null when the person already holds `MAX_DEVICE_KEYS` live keys or the credential exists. */
export async function insertKey(
  userId: string,
  purpose: DeviceProofPurpose,
  c: BoundCredential,
  label: string | null,
): Promise<DeviceKeyRow | null> {
  const count = await db.queryRow<{ n: number }>`
    SELECT count(*)::int AS n FROM device_credentials
    WHERE user_id = ${userId} AND purpose = ${purpose} AND revoked_at IS NULL
  `;
  if ((count?.n ?? 0) >= MAX_DEVICE_KEYS) return null;
  return db.queryRow<DeviceKeyRow>`
    INSERT INTO device_credentials (
      id, user_id, purpose, credential_id, public_key, counter, transports, aaguid,
      attestation_format, attestation_verified, device_type, backed_up, origin, label
    ) VALUES (
      ${uuidv7()}, ${userId}, ${purpose}, ${c.credentialId}, ${Buffer.from(c.publicKey)},
      ${c.counter}, ${c.transports}, ${c.aaguid}, ${c.attestationFormat}, ${c.attestationVerified},
      ${c.deviceType}, ${c.backedUp}, ${c.origin}, ${label}
    )
    ON CONFLICT (credential_id) DO NOTHING
    RETURNING id, user_id, purpose, credential_id, public_key, counter, transports, aaguid,
              attestation_format, attestation_verified, device_type, backed_up, origin, label,
              created_at, last_used_at
  `;
}

/**
 * Moves a key's counter forward after a verified proof, only from the value the proof was checked
 * against (two proofs racing on one counter: the second finds it moved and is refused).
 */
export async function advanceCounter(
  id: string,
  from: number,
  to: number,
  now = new Date(),
): Promise<boolean> {
  const row = await db.queryRow<{ id: string }>`
    UPDATE device_credentials SET counter = ${to}, last_used_at = ${now}
    WHERE id = ${id} AND counter = ${from} AND revoked_at IS NULL
    RETURNING id
  `;
  return !!row;
}

/** Revokes one of the person's own keys; false when there is no such live key. */
export async function revokeKey(userId: string, id: string, now = new Date()): Promise<boolean> {
  const row = await db.queryRow<{ id: string }>`
    UPDATE device_credentials SET revoked_at = ${now}
    WHERE id = ${id} AND user_id = ${userId} AND revoked_at IS NULL
    RETURNING id
  `;
  return !!row;
}

export const counterOf = (r: Pick<DeviceKeyRow, "counter">): number => Number(r.counter);
