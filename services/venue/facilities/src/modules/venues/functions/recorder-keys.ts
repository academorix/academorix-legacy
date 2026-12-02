import { fromPublicId, pgArrayLiteral, toPublicId, withGlobal } from "@academorix/db";

import { getOrm } from "../../../database/orm";

/*
 * `recorder_keys` (global by design, migration 7; ACA-2832): the SHA-256 of a live pairing code or of a recorder's
 * credential, with the academy and the row it opens. Looked up before the academy is known (a code typed on the box,
 * the box's credential on every request), so it lives outside RLS and is code-enforced here: every statement names
 * one hash or one row, nothing lists the table, and no secret is ever stored. Ids are public ids outside this file.
 */

interface KeyRow {
  tenant_id: string;
  ref_id: string;
}

/** Store a new pairing code's hash for the code row `codeId` of academy `tenantId`, live until `expiresAt`. */
export async function putPairCodeKey(
  hash: string,
  tenantId: string,
  codeId: string,
  expiresAt: Date,
): Promise<void> {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO recorder_keys (key_hash, kind, tenant_id, ref_id, expires_at, created_at)
       VALUES (?, 'pair_code', ?::uuid, ?::uuid, ?, now())`,
      [hash, fromPublicId("tenant", tenantId), fromPublicId("recorderCode", codeId), expiresAt],
    ),
  );
}

/**
 * Redeem a pairing code: in ONE transaction the code's key is deleted (only while it has not expired) and the new
 * credential's key is stored for `recorderId` of the same academy. A second redeem of the same code finds nothing:
 * single use is this delete. Null when no live code has that hash.
 */
export async function redeemPairCode(
  codeHash: string,
  credentialHash: string,
  recorderId: string,
): Promise<{ tenantId: string; codeId: string } | null> {
  return withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<KeyRow[]>(
      `DELETE FROM recorder_keys
        WHERE key_hash = ? AND kind = 'pair_code' AND expires_at > now()
        RETURNING tenant_id::text AS tenant_id, ref_id::text AS ref_id`,
      [codeHash],
    );
    const hit = rows[0];
    if (!hit) return null;
    await em.execute(
      `INSERT INTO recorder_keys (key_hash, kind, tenant_id, ref_id, expires_at, created_at)
       VALUES (?, 'credential', ?::uuid, ?::uuid, NULL, now())`,
      [credentialHash, hit.tenant_id, fromPublicId("venueRecorder", recorderId)],
    );
    return {
      tenantId: toPublicId("tenant", hit.tenant_id),
      codeId: toPublicId("recorderCode", hit.ref_id),
    };
  });
}

/** The academy and recorder a credential's hash opens, or null. */
export async function credentialOwner(
  hash: string,
): Promise<{ tenantId: string; recorderId: string } | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<KeyRow[]>(
      `SELECT tenant_id::text AS tenant_id, ref_id::text AS ref_id
         FROM recorder_keys WHERE key_hash = ? AND kind = 'credential'`,
      [hash],
    ),
  );
  const hit = rows[0];
  return hit
    ? {
        tenantId: toPublicId("tenant", hit.tenant_id),
        recorderId: toPublicId("venueRecorder", hit.ref_id),
      }
    : null;
}

/**
 * Drop every key of these code rows, recorders or phone cameras (a cancelled or replaced code, an unpaired recorder,
 * a removed phone camera).
 */
export async function dropKeys(
  tenantId: string,
  refs: {
    codeIds?: readonly string[];
    recorderIds?: readonly string[];
    phoneCodeIds?: readonly string[];
    cameraIds?: readonly string[];
  },
): Promise<void> {
  const uuids = [
    ...(refs.codeIds ?? []).map((id) => fromPublicId("recorderCode", id)),
    ...(refs.recorderIds ?? []).map((id) => fromPublicId("venueRecorder", id)),
    ...(refs.phoneCodeIds ?? []).map((id) => fromPublicId("phoneCameraCode", id)),
    ...(refs.cameraIds ?? []).map((id) => fromPublicId("venueCamera", id)),
  ];
  if (!uuids.length) return;
  // One array literal (pgArrayLiteral), never the JavaScript array: MikroORM writes an array parameter
  // into the SQL as a comma list ('a', 'b'), so `ANY(?::uuid[])` answers 22P02 "malformed array literal"
  // for one id and 42601 (syntax error) for two or more; an empty array is a syntax error too.
  await withGlobal(await getOrm(), (em) =>
    em.execute(`DELETE FROM recorder_keys WHERE tenant_id = ?::uuid AND ref_id = ANY(?::uuid[])`, [
      fromPublicId("tenant", tenantId),
      pgArrayLiteral(uuids),
    ]),
  );
}

/** Delete pairing-code keys that ran out (the retention cron); returns how many went. */
export async function sweepExpiredCodeKeys(): Promise<number> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: string }[]>(
      `WITH gone AS (DELETE FROM recorder_keys
                     WHERE kind IN ('pair_code', 'phone_code') AND expires_at <= now() RETURNING 1)
       SELECT count(*)::text AS n FROM gone`,
    ),
  );
  return Number(rows[0]?.n ?? 0);
}

/** Remember that this academy has a recorder or a camera that streams itself (the crons' list); idempotent. */
export async function rememberAcademy(tenantId: string, hash: string): Promise<void> {
  const uuid = fromPublicId("tenant", tenantId);
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO recorder_keys (key_hash, kind, tenant_id, ref_id, expires_at, created_at)
       VALUES (?, 'academy', ?::uuid, ?::uuid, NULL, now()) ON CONFLICT (key_hash) DO NOTHING`,
      [hash, uuid, uuid],
    ),
  );
}

/** Every academy that ever paired a recorder or added a camera that streams itself (ids only). */
export async function recorderAcademies(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM recorder_keys WHERE kind = 'academy' ORDER BY tenant_id`,
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** Store a new phone pairing code's hash for the code row `codeId` of academy `tenantId` (ACA-2830). */
export async function putPhoneCodeKey(
  hash: string,
  tenantId: string,
  codeId: string,
  expiresAt: Date,
): Promise<void> {
  await withGlobal(await getOrm(), (em) =>
    em.execute(
      `INSERT INTO recorder_keys (key_hash, kind, tenant_id, ref_id, expires_at, created_at)
       VALUES (?, 'phone_code', ?::uuid, ?::uuid, ?, now())`,
      [hash, fromPublicId("tenant", tenantId), fromPublicId("phoneCameraCode", codeId), expiresAt],
    ),
  );
}

/**
 * Redeem a phone pairing code: in ONE transaction its key is deleted (only while it has not run out) and the phone's
 * credential key is stored for `cameraId` of the same academy. Single use is this delete. Null when no live code.
 */
export async function redeemPhoneCode(
  codeHash: string,
  credentialHash: string,
  cameraId: string,
): Promise<{ tenantId: string; codeId: string } | null> {
  return withGlobal(await getOrm(), async (em) => {
    const rows = await em.execute<KeyRow[]>(
      `DELETE FROM recorder_keys
        WHERE key_hash = ? AND kind = 'phone_code' AND expires_at > now()
        RETURNING tenant_id::text AS tenant_id, ref_id::text AS ref_id`,
      [codeHash],
    );
    const hit = rows[0];
    if (!hit) return null;
    await em.execute(
      `INSERT INTO recorder_keys (key_hash, kind, tenant_id, ref_id, expires_at, created_at)
       VALUES (?, 'phone_credential', ?::uuid, ?::uuid, NULL, now())`,
      [credentialHash, hit.tenant_id, fromPublicId("venueCamera", cameraId)],
    );
    return {
      tenantId: toPublicId("tenant", hit.tenant_id),
      codeId: toPublicId("phoneCameraCode", hit.ref_id),
    };
  });
}

/** The academy and phone camera a phone credential's hash opens, or null. */
export async function phoneCredentialOwner(
  hash: string,
): Promise<{ tenantId: string; cameraId: string } | null> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<KeyRow[]>(
      `SELECT tenant_id::text AS tenant_id, ref_id::text AS ref_id
         FROM recorder_keys WHERE key_hash = ? AND kind = 'phone_credential'`,
      [hash],
    ),
  );
  const hit = rows[0];
  return hit
    ? {
        tenantId: toPublicId("tenant", hit.tenant_id),
        cameraId: toPublicId("venueCamera", hit.ref_id),
      }
    : null;
}
