import { randomBytes } from "node:crypto";

import type { Keyring, Sealed } from "@academorix/backend-kit/token-crypto";

import type { AuditDraft } from "../../audit/functions/audit";

/*
 * The key an inspector's device seals its offline outbox with (ACA-860, row IN-7; spec "Offline";
 * `@academorix/oversight-api` `getInspectorDeviceKey` and `device-vault`). Pure: the rules of a key's
 * life, its sealing at rest and its audit lines. The store is device-key-store.ts, the route
 * device-key-api.ts.
 *
 * - One key per official of an authority: 32 random bytes from the server's CSPRNG, never derived
 *   from anything. The device imports it non-extractable and keeps it in memory only.
 * - At rest the server keeps it sealed: AES-256-GCM under the `OversightDeviceKeyEncryptionKey`
 *   keyring, with the authority, the official and the key id as additional data, so a sealed key
 *   copied to another row (or another official) will not open.
 * - The same key is answered until its `rotateAt` (30 days after it was drawn). The first ask after
 *   that rotates: a new key becomes current and the old one is handed beside it as `previous` until
 *   14 days after its `rotateAt`, so a device re-seals what it still holds under it instead of losing
 *   an unsent visit. After those 14 days no key is handed out again and the purge job deletes it.
 * - A device that holds the key only in memory loses it with the session: ending the official's
 *   sessions (sign-out everywhere, removal from the authority) leaves the device with ciphertext only.
 */

/** The key's length: AES-256. */
export const DEVICE_KEY_BYTES = 32;
/** How long one key is answered before the next ask rotates it. */
export const DEVICE_KEY_ROTATE_AFTER_DAYS = 30;
/**
 * How long after its `rotateAt` a retired key is still handed out as `previous` (and then deleted).
 * Equal to the device vault's `OTHER_OFFICIAL_MAX_AGE_DAYS`: what a device holds sealed is never kept
 * longer than that for anyone else either.
 */
export const DEVICE_KEY_PREVIOUS_DAYS = 14;
/** The answer's `expiresAt` is at most this far ahead: then the device asks again. */
export const DEVICE_KEY_ASK_AGAIN_MS = 12 * 3_600_000;
/** A key id: `dk-` and 24 hex characters (96 random bits). Code-like, so an audit line may carry it. */
export const DEVICE_KEY_ID = /^dk-[0-9a-f]{24}$/;

const DAY_MS = 86_400_000;
const AAD_PREFIX = "oversight.device-key.v1";
const BASE64URL_32 = /^[A-Za-z0-9_-]{43}$/;

/** One key as the store holds it: sealed, with the times that rule it. */
export interface StoredDeviceKey {
  keyId: string;
  sealed: Sealed;
  issuedAt: Date;
  rotateAt: Date;
  /** When a rotation retired it; null while it is the current key. */
  retiredAt: Date | null;
}

/** A fresh key id. */
export const newDeviceKeyId = (): string => `dk-${randomBytes(12).toString("hex")}`;

/** A fresh key: 32 random bytes, base64url (43 characters, no padding). */
export const newDeviceKeyValue = (): string => randomBytes(DEVICE_KEY_BYTES).toString("base64url");

/** Whether `value` is a key as the device expects it: 32 bytes, base64url without padding. */
export function isDeviceKeyValue(value: string): boolean {
  return BASE64URL_32.test(value) && Buffer.from(value, "base64url").length === DEVICE_KEY_BYTES;
}

/** The additional data a sealed key is bound to: the authority, the official and the key id. */
export const deviceKeyAad = (authorityId: string, officialId: string, keyId: string): string =>
  [AAD_PREFIX, authorityId, officialId, keyId].join("|");

/** Seals a key for the store. */
export function sealDeviceKey(
  ring: Keyring,
  authorityId: string,
  officialId: string,
  keyId: string,
  value: string,
): Sealed {
  if (!DEVICE_KEY_ID.test(keyId)) throw new Error("oversight device key: bad key id");
  if (!isDeviceKeyValue(value)) throw new Error("oversight device key: not 32 bytes");
  return ring.seal(value, deviceKeyAad(authorityId, officialId, keyId));
}

/** Opens a stored key. Throws when it was changed, moved to another row or is not a key. */
export function openDeviceKey(
  ring: Keyring,
  authorityId: string,
  officialId: string,
  keyId: string,
  sealed: Sealed,
): string {
  const value = ring.open(sealed, deviceKeyAad(authorityId, officialId, keyId));
  if (!isDeviceKeyValue(value)) throw new Error("oversight device key: not 32 bytes");
  return value;
}

/** When a key drawn at `issuedAt` is rotated. */
export const rotateAtFor = (issuedAt: Date): Date =>
  new Date(issuedAt.getTime() + DEVICE_KEY_ROTATE_AFTER_DAYS * DAY_MS);

/** The last moment a key is handed out at all (as current or as previous); then it is deleted. */
export const usableUntil = (k: Pick<StoredDeviceKey, "rotateAt">): Date =>
  new Date(k.rotateAt.getTime() + DEVICE_KEY_PREVIOUS_DAYS * DAY_MS);

/** Whether a key may still be handed out at `now`. */
export const stillUsable = (k: Pick<StoredDeviceKey, "rotateAt">, now: Date): boolean =>
  now.getTime() < usableUntil(k).getTime();

/** What an ask does with the official's two slots. */
export type DeviceKeyPlan =
  /** The current key is within its time: answer it. */
  | { kind: "answer"; dropPrevious: boolean }
  /** No current key: draw the first one (or the first after a purge). */
  | { kind: "issue"; dropPrevious: boolean }
  /** The current key is past its `rotateAt`: draw a new one; the old one becomes `previous` or goes. */
  | { kind: "rotate"; keepAsPrevious: boolean };

/**
 * Pure rule: what an ask at `now` does. A previous key past its usable time is dropped; a rotation
 * always replaces the previous slot, and keeps the retiring key there only while it is still usable.
 */
export function planDeviceKey(
  current: Pick<StoredDeviceKey, "rotateAt"> | null,
  previous: Pick<StoredDeviceKey, "rotateAt"> | null,
  now: Date,
): DeviceKeyPlan {
  const dropPrevious = previous !== null && !stillUsable(previous, now);
  if (current === null) return { kind: "issue", dropPrevious };
  if (now.getTime() < current.rotateAt.getTime()) return { kind: "answer", dropPrevious };
  return { kind: "rotate", keepAsPrevious: stillUsable(current, now) };
}

/** The answer's `expiresAt`: twelve hours ahead, never past the key's own `rotateAt`. */
export const answerExpiresAt = (rotateAt: Date, now: Date): Date =>
  new Date(Math.min(now.getTime() + DEVICE_KEY_ASK_AGAIN_MS, rotateAt.getTime()));

/** The previous key handed out beside the current one at `now`, or null. */
export const offeredPrevious = <K extends Pick<StoredDeviceKey, "rotateAt">>(
  previous: K | null,
  now: Date,
): K | null => (previous !== null && stillUsable(previous, now) ? previous : null);

type Official = { userId: string; role: string };

/** The official's first key was drawn. The key id only, never the key. */
export function issuedAudit(by: Official, keyId: string): AuditDraft {
  return {
    actor: { kind: "official", userId: by.userId, role: by.role },
    kind: "granted",
    what: { key: "oversight.audit.text.device_key_issued", params: { key: keyId } },
    academy: null,
  };
}

/** The official's key was rotated on their ask: the new key id and the one it replaced. */
export function rotatedAudit(by: Official, keyId: string, replacedKeyId: string): AuditDraft {
  return {
    actor: { kind: "official", userId: by.userId, role: by.role },
    kind: "granted",
    what: {
      key: "oversight.audit.text.device_key_rotated",
      params: { key: keyId, replaced: replacedKeyId },
    },
    academy: null,
  };
}

/** The purge job deleted `count` keys of an authority past their last usable day. */
export function purgedAudit(count: number): AuditDraft {
  return {
    actor: { kind: "system" },
    kind: "system",
    what: { key: "oversight.audit.text.device_keys_purged", params: { count } },
    academy: null,
  };
}
