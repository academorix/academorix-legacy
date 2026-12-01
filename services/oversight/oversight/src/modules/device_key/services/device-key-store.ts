import type { Keyring } from "@academorix/backend-kit/token-crypto";
import { warn } from "encore.dev/log";

import { appendAuditLine } from "../../audit/services/audit-store";
import {
  withAuthority,
  withDeviceKeyPurgeList,
  type Em,
} from "../../oversight/functions/authority-context";
import {
  answerExpiresAt,
  DEVICE_KEY_PREVIOUS_DAYS,
  issuedAudit,
  newDeviceKeyId,
  newDeviceKeyValue,
  offeredPrevious,
  openDeviceKey,
  planDeviceKey,
  purgedAudit,
  rotateAtFor,
  rotatedAudit,
  sealDeviceKey,
  type StoredDeviceKey,
} from "../functions/device-key";
import { getOrm } from "../../../database/orm";

/*
 * The store of the inspectors' device keys (ACA-860). Every statement runs inside `withAuthority` (RLS
 * on `authority_id`), except the purge job's list of authorities, which is SELECT only. A key's value
 * leaves this file only in the answer to its own official; it is never logged, audited or cached.
 */

/** The previous key handed out beside the current one, for re-sealing what the device holds. */
export interface PreviousDeviceKeyAnswer {
  keyId: string;
  key: string;
  retiredAt: string;
}

/** What `getInspectorDeviceKey` answers (the contract's `InspectorDeviceKey`). */
export interface DeviceKeyAnswer {
  keyId: string;
  key: string;
  officialId: string;
  issuedAt: string;
  expiresAt: string;
  previous: PreviousDeviceKeyAnswer | null;
}

interface KeySqlRow {
  slot: string;
  key_id: string;
  seal_key_id: string;
  key_blob: string;
  issued_at: Date | string;
  rotate_at: Date | string;
  retired_at: Date | string | null;
}

const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

const stored = (r: KeySqlRow): StoredDeviceKey => ({
  keyId: r.key_id,
  sealed: { keyId: r.seal_key_id, blob: r.key_blob },
  issuedAt: asDate(r.issued_at),
  rotateAt: asDate(r.rotate_at),
  retiredAt: r.retired_at === null ? null : asDate(r.retired_at),
});

type Official = { userId: string; role: string };

/** A key opened for answering: its id, value and times. */
interface OpenKey {
  keyId: string;
  value: string;
  issuedAt: Date;
  rotateAt: Date;
  retiredAt: Date | null;
}

/** A key opened for its official, or null when it will not open (changed, or its sealing key is gone). */
function tryOpen(
  ring: Keyring,
  authorityId: string,
  officialId: string,
  k: StoredDeviceKey,
): string | null {
  try {
    return openDeviceKey(ring, authorityId, officialId, k.keyId, k.sealed);
  } catch {
    // The authority id only: never the official, the key id or the value.
    warn("oversight device key would not open; it is replaced", { authorityId });
    return null;
  }
}

async function deleteSlot(em: Em, officialId: string, slot: "current" | "previous") {
  await em.execute(`DELETE FROM inspector_device_keys WHERE official_id = ? AND slot = ?`, [
    officialId,
    slot,
  ]);
}

/** Draws, seals and stores a new current key for the official. Answers its id, value and times. */
async function insertCurrent(
  em: Em,
  ring: Keyring,
  authorityId: string,
  officialId: string,
  now: Date,
): Promise<OpenKey> {
  const keyId = newDeviceKeyId();
  const value = newDeviceKeyValue();
  const sealed = sealDeviceKey(ring, authorityId, officialId, keyId, value);
  const rotateAt = rotateAtFor(now);
  await em.execute(
    `INSERT INTO inspector_device_keys
       (authority_id, official_id, slot, key_id, seal_key_id, key_blob, issued_at, rotate_at, retired_at)
     VALUES (?, ?, 'current', ?, ?, ?, ?, ?, NULL)`,
    [authorityId, officialId, keyId, sealed.keyId, sealed.blob, now, rotateAt],
  );
  return { keyId, value, issuedAt: now, rotateAt, retiredAt: null };
}

/**
 * The official's key at `now`, drawn on the first ask and rotated on the first ask after its `rotateAt`,
 * with the previous key while it is still usable. Serialised per official (two tabs asking at once get
 * the same key). A first key and a rotation are each one audit line, in the same transaction; answering
 * the same key again writes nothing.
 */
export async function askDeviceKey(
  ring: Keyring,
  authorityId: string,
  by: Official,
  now: Date,
): Promise<DeviceKeyAnswer> {
  const officialId = by.userId;
  return withAuthority(await getOrm(), authorityId, async (em) => {
    await em.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
      `oversight-device-key:${authorityId}:${officialId}`,
    ]);
    const rows = await em.execute<KeySqlRow[]>(
      `SELECT slot, key_id, seal_key_id, key_blob, issued_at, rotate_at, retired_at
         FROM inspector_device_keys WHERE official_id = ?`,
      [officialId],
    );
    /** Opens a slot's key; one that will not open is deleted (what was sealed under it is lost too). */
    const openSlot = async (slot: "current" | "previous"): Promise<OpenKey | null> => {
      const row = rows.find((r) => r.slot === slot);
      if (!row) return null;
      const k = stored(row);
      const value = tryOpen(ring, authorityId, officialId, k);
      if (value === null) {
        await deleteSlot(em, officialId, slot);
        return null;
      }
      return {
        keyId: k.keyId,
        value,
        issuedAt: k.issuedAt,
        rotateAt: k.rotateAt,
        retiredAt: k.retiredAt,
      };
    };
    let current = await openSlot("current");
    let previous = await openSlot("previous");

    const plan = planDeviceKey(current, previous, now);
    if (plan.kind !== "rotate" && plan.dropPrevious && previous) {
      await deleteSlot(em, officialId, "previous");
      previous = null;
    }
    if (plan.kind === "rotate" && current) {
      const replaced = current;
      await deleteSlot(em, officialId, "previous");
      if (plan.keepAsPrevious) {
        await em.execute(
          `UPDATE inspector_device_keys SET slot = 'previous', retired_at = ?
            WHERE official_id = ? AND slot = 'current'`,
          [now, officialId],
        );
        previous = { ...replaced, retiredAt: now };
      } else {
        await deleteSlot(em, officialId, "current");
        previous = null;
      }
      current = await insertCurrent(em, ring, authorityId, officialId, now);
      await appendAuditLine(em, authorityId, rotatedAudit(by, current.keyId, replaced.keyId), now);
    } else if (plan.kind === "issue" || !current) {
      current = await insertCurrent(em, ring, authorityId, officialId, now);
      await appendAuditLine(em, authorityId, issuedAudit(by, current.keyId), now);
    }

    const handed = offeredPrevious(previous, now);
    return {
      keyId: current.keyId,
      key: current.value,
      officialId,
      issuedAt: current.issuedAt.toISOString(),
      expiresAt: answerExpiresAt(current.rotateAt, now).toISOString(),
      previous: handed
        ? {
            keyId: handed.keyId,
            key: handed.value,
            retiredAt: (handed.retiredAt ?? handed.rotateAt).toISOString(),
          }
        : null,
    };
  });
}

/** The cut-off of the purge: a key whose `rotateAt` is at or before it is past its last usable day. */
export const purgeCutoff = (now: Date): Date =>
  new Date(now.getTime() - DEVICE_KEY_PREVIOUS_DAYS * 86_400_000);

/** The authorities holding a key past its last usable day (SELECT only, the job's list policy). */
export async function authoritiesWithSpentDeviceKeys(now: Date): Promise<string[]> {
  return withDeviceKeyPurgeList(await getOrm(), async (em) => {
    const rows = await em.execute<{ authority_id: string }[]>(
      `SELECT DISTINCT authority_id FROM inspector_device_keys WHERE rotate_at <= ?
        ORDER BY authority_id`,
      [purgeCutoff(now)],
    );
    return rows.map((r) => r.authority_id);
  });
}

/**
 * Deletes one authority's keys past their last usable day, current or previous, and writes one system
 * line with how many, in the same transaction. Answers how many went.
 */
export async function purgeSpentDeviceKeys(authorityId: string, now: Date): Promise<number> {
  return withAuthority(await getOrm(), authorityId, async (em) => {
    const gone = await em.execute<{ key_id: string }[]>(
      `DELETE FROM inspector_device_keys WHERE rotate_at <= ? RETURNING key_id`,
      [purgeCutoff(now)],
    );
    if (gone.length > 0) await appendAuditLine(em, authorityId, purgedAudit(gone.length), now);
    return gone.length;
  });
}
