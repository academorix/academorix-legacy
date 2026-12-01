import { randomBytes } from "node:crypto";

import { uuidv7 } from "@academorix/db";
import type { Transaction } from "encore.dev/storage/sqldb";

import { db } from "../../../database/database";
import { authSecret } from "../services/secrets.service";
import {
  deviceTokenHash,
  expiryFor,
  newDeviceToken,
  TRUSTED_DEVICES_PER_ACCOUNT,
  type DeviceClient,
  type StoredDevice,
} from "./trusted-device-rule";

/*
 * The trusted-device table (migration 55; ACA-2770, the rules and threat model in
 * trusted-device-rule.ts). Every read and write is by a token's HMAC or by the caller's own user id:
 * the table is global by design and code-enforced, like "session". Never logs a token or a hash.
 */

// Without a configured key (local runs, tests) a per-process one: a token made before a restart then
// simply asks again.
let localKey: Buffer | null = null;
function hmacKey(): string | Buffer {
  const s = authSecret();
  if (s) return s;
  localKey ??= randomBytes(32);
  return localKey;
}

/** The stored HMAC of a device token. */
export const hashOf = (token: string): string => deviceTokenHash(hmacKey(), token);

interface Row {
  id: string;
  user_id: string;
  client: DeviceClient;
  browser: string;
  os: string | null;
  created_at: Date;
  last_used_at: Date | null;
  expires_at: Date;
}

export interface TrustedDeviceRow extends StoredDevice {
  id: string;
  lastUsedAt: Date | null;
}

const COLUMNS =
  "id::text AS id, user_id, client, browser, os, created_at, last_used_at, expires_at";

const toDevice = (r: Row): TrustedDeviceRow => ({
  id: r.id,
  userId: r.user_id,
  client: r.client === "app" ? "app" : "web",
  browser: r.browser,
  os: r.os,
  createdAt: new Date(r.created_at),
  lastUsedAt: r.last_used_at ? new Date(r.last_used_at) : null,
  expiresAt: new Date(r.expires_at),
});

/**
 * Trust a device for `days` from now, made from the sign-in session `sessionId`. Returns its token
 * (for the cookie or the app's storage, never stored) or null when that session already trusted one.
 * Beyond `TRUSTED_DEVICES_PER_ACCOUNT` the oldest of the account's devices are forgotten.
 */
export async function trustDevice(input: {
  userUuid: string;
  sessionId: string;
  client: DeviceClient;
  browser: string;
  os: string | null;
  days: number;
}): Promise<{ token: string; id: string; expiresAt: Date } | null> {
  const token = newDeviceToken();
  const now = new Date();
  const expiresAt = expiryFor(now, input.days);
  const id = uuidv7();
  const tx = await db.begin();
  try {
    // One writer per account at a time: the cap below counts a settled set.
    await tx.queryRow`SELECT id FROM "user" WHERE id = ${input.userUuid} FOR UPDATE`;
    const made = await tx.queryRow<{ id: string }>`
      INSERT INTO trusted_devices (id, user_id, token_hash, client, browser, os, session_id,
                                   created_at, expires_at)
      VALUES (${id}, ${input.userUuid}, ${hashOf(token)}, ${input.client}, ${input.browser},
              ${input.os}, ${input.sessionId}, ${now}, ${expiresAt})
      ON CONFLICT (session_id) DO NOTHING
      RETURNING id::text AS id`;
    if (!made) {
      await tx.rollback();
      return null;
    }
    await tx.exec`
      DELETE FROM trusted_devices
      WHERE user_id = ${input.userUuid}
        AND id NOT IN (
          SELECT id FROM trusted_devices WHERE user_id = ${input.userUuid}
          ORDER BY created_at DESC, id DESC LIMIT ${TRUSTED_DEVICES_PER_ACCOUNT})`;
    await tx.commit();
    return { token, id, expiresAt };
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/** The device a token names now, or null. */
export async function deviceByToken(token: string): Promise<TrustedDeviceRow | null> {
  const r = await db.rawQueryRow<Row>(
    `SELECT ${COLUMNS} FROM trusted_devices WHERE token_hash = $1`,
    hashOf(token),
  );
  return r ? toDevice(r) : null;
}

/** The device a token named BEFORE its last use, or null (a copy shown after the device moved on). */
export async function deviceByPreviousToken(token: string): Promise<TrustedDeviceRow | null> {
  const r = await db.rawQueryRow<Row>(
    `SELECT ${COLUMNS} FROM trusted_devices WHERE prev_token_hash = $1`,
    hashOf(token),
  );
  return r ? toDevice(r) : null;
}

/**
 * Spend the token on a use: the device gets a new one and its last use is now. Compare-and-swap on the
 * token's hash, so of two requests showing the same token only one moves on. Returns the new token, or
 * null when the token was no longer the device's.
 */
export async function spendDeviceToken(
  deviceId: string,
  token: string,
): Promise<{ token: string; expiresAt: Date } | null> {
  const next = newDeviceToken();
  const r = await db.queryRow<{ expires_at: Date }>`
    UPDATE trusted_devices
    SET prev_token_hash = token_hash, token_hash = ${hashOf(next)}, last_used_at = now()
    WHERE id = ${deviceId}::uuid AND token_hash = ${hashOf(token)} AND expires_at > now()
    RETURNING expires_at`;
  return r ? { token: next, expiresAt: new Date(r.expires_at) } : null;
}

/** The account's devices still trusted, newest first. */
export async function devicesOf(userUuid: string): Promise<TrustedDeviceRow[]> {
  const rows = await db.rawQueryAll<Row>(
    `SELECT ${COLUMNS} FROM trusted_devices
     WHERE user_id = $1 AND expires_at > now()
     ORDER BY created_at DESC, id DESC`,
    userUuid,
  );
  return rows.map(toDevice);
}

/** Forget one of the account's devices; false when it is not the account's (or already gone). */
export async function forgetDevice(userUuid: string, deviceId: string): Promise<boolean> {
  const r = await db.queryRow<{ id: string }>`
    DELETE FROM trusted_devices WHERE id = ${deviceId}::uuid AND user_id = ${userUuid}
    RETURNING id::text AS id`;
  return r !== null;
}

/** Forget a device by its id alone (a reuse, an expired row): the caller already knows whose it is. */
export async function dropDevice(deviceId: string): Promise<void> {
  await db.exec`DELETE FROM trusted_devices WHERE id = ${deviceId}::uuid`;
}

/** Forget every device of the account (ours, and any Better Auth trust row left). */
export async function forgetAllDevices(userUuid: string): Promise<number> {
  const tx = await db.begin();
  try {
    const n = await forgetAllDevicesIn(tx, userUuid);
    await tx.commit();
    return n;
  } catch (e) {
    await tx.rollback();
    throw e;
  }
}

/**
 * The same inside the caller's transaction (T6: a password change, an email change, a factor reset or
 * a recovery commits with its devices forgotten, or not at all). Better Auth's own trust rows
 * (`trust-device-…`, value the user id) go too, in case one was left from before migration 55.
 */
export async function forgetAllDevicesIn(tx: Transaction, userUuid: string): Promise<number> {
  const ours = await tx.queryRow<{ n: number }>`
    WITH gone AS (DELETE FROM trusted_devices WHERE user_id = ${userUuid} RETURNING 1)
    SELECT count(*)::int AS n FROM gone`;
  const theirs = await tx.queryRow<{ n: number }>`
    WITH gone AS (
      DELETE FROM verification
      WHERE identifier LIKE 'trust-device-%' AND value = ${userUuid}
      RETURNING 1)
    SELECT count(*)::int AS n FROM gone`;
  return (ours?.n ?? 0) + (theirs?.n ?? 0);
}
