import { fromPublicId, toPublicId, withGlobal, withTenant, pgArrayLiteral } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { coded, guard } from "../../../../../service-kit/errors";
import { recordAudit } from "../functions/audit-publish.function";
import { errorClass, isObjectNotFound, variantKey, variantMime } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { FileRow } from "../../../database/entities/entities";
import { REMOVING_STATUS } from "../services/storage-retry.service";
import { NOTICE_HIDE_FLAG, STAFF_PHOTO_PURPOSE } from "./notice-hold";
import { getOrm } from "../../../database/orm";
import { cleanStaffPhotoHashes, linkStaffPhotoHashRows } from "./staff-photo-hash-removal";
import {
  hashCheckedUpload,
  hashRecordingAllowed,
  imageHashes,
  matchVerdict,
  MAX_SNIFF_BYTES,
  ORIENTED,
  sniffedMime,
  ORIGINAL,
  pixelCandidates,
  type ImageHashes,
  type StaffPhotoMatch,
} from "./staff-photo-hash";

/*
 * Staff photo content match (ACA-683 promotion #8d, d1), the I/O part; the rules are pure in
 * `staff-photo-hash.ts`. Behind the flag `staffPhoto.hideUnacknowledgedPublished` (the #8c flag,
 * off everywhere until the adversarial verify passes), read per academy (#8d d4b).
 *
 *   - Hash store: every staff official photo's decoded-image hash and byte hash, for its original
 *     and for each derived width (256 / 1024 px WebP, the only copies anyone is ever handed), in
 *     `staff_photo_hashes` (migration 15; tenant-owned, RLS ENABLE + FORCE). A row holds a file id,
 *     a width word, two hashes and, once the file is attached, the staff record's id (migration 17,
 *     #8d d5): no name, no person or user id, no image. A hash can single out one person's photo,
 *     so it is personal data. It is written when the photo is uploaded (`completeUpload`, the reuse
 *     path, `copyStaffPhoto`, i.e. before it is submitted, so before any approval) and when its
 *     widths are derived. It outlives the FILE (a withdrawn, replaced or rejected photo keeps
 *     matching while the person is staff or inside the 30-day leaver window), not the PERSON: the
 *     leaver purge, a late return and the account erasure delete it (`removeStaffPhotoHashes`,
 *     `staff-photo-hash-removal.ts`), and rows of an upload never attached go after a day.
 *   - Flag off = no processing (#8d d4, CTO ruling 0 + option (b); `hashRecordingAllowed`): every
 *     path that records (upload / completeUpload, the reuse path, the cross-academy copy, the
 *     256 / 1024 px widths, the oriented row, the backfill) reads the flag FIRST, for its academy
 *     (#8d d4b: per academy, `matchFlagOn(tenantId)`), and, unless it is on there, returns before
 *     reading a byte, decoding or writing a row. When the flag turns on, the
 *     backfill hashes the staff photos that exist then; a photo withdrawn or deleted while it was
 *     off can't be matched (accepted: ACA-2993 item 15).
 *   - Backfill: the `files-staff-photo-hash-backfill` cron (every 15 minutes, per academy, under
 *     the academy's own RLS context) hashes every staff photo file (original and widths) that has
 *     none yet, and the check below does the same for its academy first, so the store is complete
 *     before any comparison. It reads the flag for each academy and returns before that academy's
 *     first read with it off. Photos deleted before this shipped are gone and cannot be hashed.
 *   - Check: an upload into a family-visible slot (`hashCheckedUpload`) is hashed from the STORED
 *     bytes once they can no longer change (after `completeUpload` moved the row out of `pending`,
 *     so no upload link stores into it again) and compared; a match with any staff photo that is
 *     not a shown, acknowledged one is refused with `files_upload_matches_staff_photo`: the row,
 *     its object and its scan entry go, nothing is kept. Audited `file.staff_photo_match_refused`
 *     with the refused file id and the matched staff photo file ids only (never a hash, a name or
 *     an image). With the flag off nothing is downloaded, decoded or compared.
 */

const TABLE = "staff_photo_hashes";
/** Staff photo files hashed on demand per check at most (the rest is the backfill's). */
const ON_DEMAND_LIMIT = 50;
/** Staff photo files hashed per academy per backfill run at most. */
const BACKFILL_LIMIT = 200;
/** Uploads above this are refused by `completeUpload` anyway (its own size check). */
const MAX_BYTES = 10 * 1024 * 1024;
/** A width whose object is gone: nothing to compare; a row stops the retry. Never a real hash. */
const NOTHING = "";
/** tenancy's `staffPhotosShown` answers at most this many items a call. */
const ASK_MAX = 500;

export const MATCH_CODE = "files_upload_matches_staff_photo";
export const MATCH_MESSAGE =
  "This photo is a staff member's official photo that isn't cleared for families yet, so it can't be used here.";

/**
 * The flag for THIS academy (#8d d4b, CTO 1 Dec: per academy, a pilot academy first; OFF at the
 * global or the academy level is off, config's `academyCapabilityFlag`); null when the store did
 * not answer (counts as on for a match, as off for recording: `hashRecordingAllowed`).
 */
export async function matchFlagOn(tenantId: string): Promise<boolean | null> {
  try {
    const f = await config.academyCapabilityFlag({ key: NOTICE_HIDE_FLAG, tenantId });
    return f.source === "store" ? f.on : null;
  } catch (e) {
    warn("files: the staff photo notice flag could not be read", { error: errorClass(e) });
    return null;
  }
}

const fileUuid = (id: string) => fromPublicId("file", id);

/**
 * Write one image's hashes for a staff photo file (a row already there is kept). An original with
 * an EXIF orientation also keeps its oriented form (`ORIENTED`, #8d d3: a stripper that bakes the
 * rotation in must still match), in the same statement, so the backfill never sees one without
 * the other.
 */
async function writeHash(
  em: EntityManager,
  tenantId: string,
  fileId: string,
  variant: string,
  h: ImageHashes,
): Promise<void> {
  const tenant = fromPublicId("tenant", tenantId);
  const rows: [string, string | null, string][] = [[variant, h.pixel, h.bytes]];
  if (variant === ORIGINAL && h.oriented) rows.push([ORIENTED, h.oriented, NOTHING]);
  await em.execute(
    `INSERT INTO ${TABLE} (tenant_id, file_id, variant, pixel_sha256, byte_sha256, recorded_at)
     VALUES ${rows.map(() => "(?::uuid, ?::uuid, ?, ?, ?, now())").join(", ")}
     ON CONFLICT (tenant_id, file_id, variant) DO NOTHING`,
    rows.flatMap(([v, px, b]) => [tenant, fileUuid(fileId), v, px, b]),
  );
}

/**
 * Link a freshly written row to its staff record when the file is attached already (a width
 * derived after the attach; the backfill). Uploads are hashed before the attach: `attachFiles`
 * links those (`linkAttachedStaffPhotoHashes`), and the backfill cron catches up (#8d d5).
 */
async function linkWritten(em: EntityManager, tenantId: string, fileId: string): Promise<void> {
  const [f] = await em.execute<{ owner_id: string | null }[]>(
    `SELECT owner_id FROM files WHERE id = ?::uuid AND purpose = '${STAFF_PHOTO_PURPOSE}'`,
    [fileUuid(fileId)],
  );
  if (f?.owner_id) await linkStaffPhotoHashRows(tenantId, [{ fileId, ownerId: f.owner_id }], em);
}

/**
 * `attachFiles`' step for staff photo files (#8d d5): link their hash rows to the staff record they
 * were attached to, so the leaver purge and the erasure find them after the file is gone. Linking
 * is recording: only with the flag on for the academy (an unread flag links nothing; the backfill
 * cron links later). Best effort: a failure is logged, the backfill cron catches up.
 */
export async function linkAttachedStaffPhotoHashes(
  tenantId: string,
  links: readonly { fileId: string; ownerId: string | null }[],
): Promise<void> {
  if (links.length === 0 || !(await hashRecordingOn(tenantId))) return;
  try {
    await linkStaffPhotoHashRows(tenantId, links);
  } catch (e) {
    warn("files: staff photo hashes could not be linked; the backfill retries", {
      error: errorClass(e),
    });
  }
}

/** Whether this academy's staff photo hashes may be worked out and stored now (#8d d4 / d4b). */
export async function hashRecordingOn(tenantId: string): Promise<boolean> {
  return hashRecordingAllowed(await matchFlagOn(tenantId));
}

/** Decode and store one image's hashes (the flag already read on). Best effort, as below. */
async function recordHash(
  tenantId: string,
  fileId: string,
  variant: string,
  bytes: Uint8Array,
  mime: string,
): Promise<void> {
  try {
    const h = await imageHashes(bytes, mime);
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      await writeHash(em, tenantId, fileId, variant, h);
      await linkWritten(em, tenantId, fileId);
    });
  } catch (e) {
    warn("files: a staff photo hash could not be recorded; the backfill retries", {
      error: errorClass(e),
    });
  }
}

/**
 * Record a staff photo image's hashes (its original: `variant` ORIGINAL, with its oriented form; a
 * derived width: its size word). Every caller (upload reuse, the cross-academy copy, derive's
 * widths) goes through here: with the flag not on nothing is decoded and no row is written (#8d
 * d4). Best effort: a failure is logged and the backfill picks the file up again.
 */
export async function noteStaffPhotoHash(
  tenantId: string,
  fileId: string,
  variant: string,
  bytes: Uint8Array,
  mime: string,
): Promise<void> {
  if (!(await hashRecordingOn(tenantId))) return;
  await recordHash(tenantId, fileId, variant, bytes, mime);
}

/** A staff photo file (scanning or clean) that misses a hash: its original's or a width's. */
const MISSING_WHERE = `
   f.purpose = '${STAFF_PHOTO_PURPOSE}'
   AND f.status IN ('scanning', 'clean')
   AND (NOT EXISTS (SELECT 1 FROM ${TABLE} h
                     WHERE h.tenant_id = f.tenant_id AND h.file_id = f.id AND h.variant = '')
        OR EXISTS (SELECT 1 FROM unnest(f.variants) v
                    WHERE NOT EXISTS (SELECT 1 FROM ${TABLE} h
                                       WHERE h.tenant_id = f.tenant_id AND h.file_id = f.id
                                         AND h.variant = v)))`;

/** The current academy's staff photo files missing a hash, with the widths already hashed. */
const MISSING_SQL = `
  SELECT f.id::text AS id, f.object_key, f.mime, f.variants,
         ARRAY(SELECT h.variant FROM ${TABLE} h
                WHERE h.tenant_id = f.tenant_id AND h.file_id = f.id) AS done
    FROM files f
   WHERE ${MISSING_WHERE}`;

interface MissingRow {
  id: string;
  object_key: string;
  mime: string;
  variants: string[];
  done: string[];
}

/**
 * Hash this academy's staff photo files that have no hash yet (originals and widths), at most
 * `limit` files. `incomplete` when a stored object could not be read (other than gone) or more
 * files are left: the store is then not known to be complete. `flagOn` as already read (read here
 * when not given). Not on (#8d d4): no byte is read or hashed and no row written; only whether a
 * file is missing a hash is looked up (rows, never bytes), so a match can still refuse on it.
 */
export async function hashMissingStaffPhotos(
  tenantId: string,
  limit: number,
  flagOn?: boolean | null,
): Promise<{ hashed: number; incomplete: boolean }> {
  const on = hashRecordingAllowed(flagOn === undefined ? await matchFlagOn(tenantId) : flagOn);
  const orm = await getOrm();
  if (!on) {
    const missing = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<{ id: string }[]>(
        `SELECT f.id::text AS id FROM files f WHERE ${MISSING_WHERE} LIMIT 1`,
      ),
    );
    return { hashed: 0, incomplete: missing.length > 0 };
  }
  const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute<MissingRow[]>(`${MISSING_SQL} ORDER BY f.created_at LIMIT ?`, [limit + 1]),
  );
  let incomplete = rows.length > limit;
  let hashed = 0;
  for (const r of rows.slice(0, limit)) {
    const fileId = toPublicId("file", r.id);
    const want = [ORIGINAL, ...(r.variants ?? [])].filter((v) => !(r.done ?? []).includes(v));
    for (const v of want) {
      const key = v === ORIGINAL ? r.object_key : variantKey(r.object_key, v);
      const mime = v === ORIGINAL ? r.mime : variantMime(v);
      let h: ImageHashes;
      try {
        const bytes = await careFiles.download(key);
        h = await imageHashes(bytes, mime);
      } catch (e) {
        if (!isObjectNotFound(e)) {
          warn("files: a staff photo could not be read for its hash", { error: errorClass(e) });
          incomplete = true;
          continue;
        }
        // Gone from the bucket: nothing anyone can download to compare; stop retrying it.
        h = { pixel: null, bytes: NOTHING };
      }
      await withTenant(orm, { tenantID: tenantId }, async (em) => {
        await writeHash(em, tenantId, fileId, v, h);
        await linkWritten(em, tenantId, fileId);
      });
      hashed++;
    }
  }
  return { hashed, incomplete };
}

/** Whether the academy has, or ever had, a staff photo to compare with (no decode otherwise). */
async function hasStaffPhotos(tenantId: string): Promise<boolean> {
  const [r] = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ any: boolean }[]>(
      `SELECT (EXISTS (SELECT 1 FROM ${TABLE})
               OR EXISTS (SELECT 1 FROM files WHERE purpose = '${STAFF_PHOTO_PURPOSE}')) AS any`,
    ),
  );
  return r?.any === true;
}

/** The staff photo hash rows these hashes match, with whether their file is still there. */
async function matchesOf(tenantId: string, h: ImageHashes): Promise<StaffPhotoMatch[]> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ file_id: string; live: boolean; owner_id: string | null }[]>(
      `SELECT DISTINCT h.file_id::text AS file_id,
              (f.id IS NOT NULL AND f.status IN ('pending', 'scanning', 'clean')) AS live,
              f.owner_id
         FROM ${TABLE} h
         LEFT JOIN files f
           ON f.id = h.file_id AND f.tenant_id = h.tenant_id AND f.purpose = '${STAFF_PHOTO_PURPOSE}'
        WHERE (h.pixel_sha256 = ANY(?::text[]) OR (h.byte_sha256 = ? AND h.byte_sha256 <> ''))`,
      // Every decoded form of the upload (as stored, oriented, each frame); an undecodable upload
      // compares by its bytes only, and '' (a form with no stored file) never matches bytes. The
      // forms go as ONE Postgres array literal: MikroORM 7.2.10 writes a JS array param as 'a', 'b'
      // (22P02 for one element, 42601 for two or more), so the raw array never worked (#8d d6).
      [pgArrayLiteral(pixelCandidates(h)), h.bytes],
    ),
  );
  return rows.map((r) => ({
    fileId: toPublicId("file", r.file_id),
    live: r.live === true,
    ownerId: r.owner_id ?? null,
  }));
}

/**
 * The live, attached matches that are shown to families right now: tenancy's shown photos
 * (approved, staff member still here) minus those waiting for the notice acknowledgement. Null when
 * tenancy did not answer.
 */
async function clearedOf(
  tenantId: string,
  matches: readonly StaffPhotoMatch[],
): Promise<Set<string> | null> {
  const items = matches.flatMap((m) =>
    m.live && m.ownerId ? [{ fileId: m.fileId, ownerId: m.ownerId }] : [],
  );
  const out = new Set<string>();
  try {
    for (let i = 0; i < items.length; i += ASK_MAX) {
      const r = await tenancy.staffPhotosShown({
        tenantId,
        items: items.slice(i, i + ASK_MAX),
        forFamilies: true,
      });
      const waiting = new Set(r.noticePending);
      for (const id of r.fileIds) if (!waiting.has(id)) out.add(id);
    }
    return out;
  } catch (e) {
    warn("files: the staff photo state could not be read; the upload is refused", {
      error: errorClass(e),
    });
    return null;
  }
}

/**
 * The verdict on these bytes for an upload of `purpose` / `mime` (see `matchVerdict`). Never
 * throws: anything that fails on the way, with the flag on, is an unknown state and refuses.
 */
export async function staffPhotoMatch(
  tenantId: string,
  purpose: string,
  mime: string,
  bytes: () => Promise<Uint8Array>,
  sizeBytes?: number,
): Promise<{ refused: boolean; fileIds: string[] }> {
  const none = { refused: false, fileIds: [] };
  if (!hashCheckedUpload(purpose, mime)) return none;
  // A declared video is read for an image only when it is small enough to be one (item 2).
  if (sniffedMime(mime) && sizeBytes !== undefined && sizeBytes > MAX_SNIFF_BYTES) return none;
  const flagOn = await matchFlagOn(tenantId);
  if (flagOn === false) return none;
  try {
    if (!(await hasStaffPhotos(tenantId))) return none;
    const fill = await hashMissingStaffPhotos(tenantId, ON_DEMAND_LIMIT, flagOn);
    const h = await imageHashes(await bytes(), mime);
    const matches = await matchesOf(tenantId, h);
    const cleared = matches.some((m) => m.live && m.ownerId)
      ? await clearedOf(tenantId, matches)
      : new Set<string>();
    // A long animation not read to its last frame is an unknown state (ACA-2993 item 3).
    return matchVerdict({
      flagOn,
      purpose,
      mime,
      matches,
      cleared,
      incomplete: fill.incomplete || h.truncated === true,
    });
  } catch (e) {
    warn("files: the staff photo match failed; the upload is refused", { error: errorClass(e) });
    return { refused: true, fileIds: [] };
  }
}

/** Audit a refusal (ids only) and throw the refusal. */
async function refuse(
  a: AuthData & { tenantID: string },
  fileId: string,
  purpose: string,
  matched: readonly string[],
  idempotencyKey: string,
): Promise<never> {
  await recordAudit(a, a.tenantID, {
    action: "file.staff_photo_match_refused",
    scopePath: a.grantedPaths[0] ?? "",
    // The purpose word only, never a file name; the matched staff photos by file id only.
    target: { type: "file", id: fileId, label: purpose },
    changes: [
      { field: "matchedStaffPhotos", after: matched.join(","), class: "internal" },
      { field: "stateUnknown", after: matched.length === 0, class: "internal" },
    ],
    idempotencyKey,
  });
  throw coded.failedPrecondition(MATCH_CODE, MATCH_MESSAGE);
}

/**
 * `completeUpload`'s check, after its transaction moved the row out of `pending` (the stored bytes
 * can no longer change). Refused: the row, its scan entry and its object go, then the refusal is
 * audited and thrown. A staff photo upload records its hash here instead, only with the flag on
 * (#8d d4: off, its bytes are not even downloaded).
 */
export async function staffPhotoUploadGate(
  a: AuthData & { tenantID: string },
  f: { fileId: string; objectKey: string; purpose: string; mime: string; sizeBytes?: number },
  idempotencyKey: string,
): Promise<void> {
  if (f.purpose === STAFF_PHOTO_PURPOSE) {
    if (!(await hashRecordingOn(a.tenantID))) return;
    const bytes = await careFiles.download(f.objectKey).catch(() => null);
    if (bytes) await recordHash(a.tenantID, f.fileId, ORIGINAL, bytes, f.mime);
    return;
  }
  const v = await staffPhotoMatch(
    a.tenantID,
    f.purpose,
    f.mime,
    async () => {
      const bytes = await careFiles.download(f.objectKey);
      if (bytes.length > MAX_BYTES) throw new Error("upload larger than the slot allows");
      return bytes;
    },
    f.sizeBytes,
  );
  if (!v.refused) return;
  await discardRefusedFile(a, f);
  await refuse(a, f.fileId, f.purpose, v.fileIds, idempotencyKey);
}

/**
 * Take a refused file away (ACA-2993 item 6). The row is first marked `removing` (never signed,
 * never attached, left alone by a scan verdict: the state `removeOwnedFiles` uses), so that if
 * the delete below fails the file can never be marked clean and used without a check; then its
 * scan entry, its object and its row go, each best effort. A failure is logged, the refusal is
 * still thrown by the caller.
 */
async function discardRefusedFile(
  a: AuthData & { tenantID: string },
  f: { fileId: string; objectKey: string },
): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, a, (em) =>
    em.nativeUpdate(FileRow, { id: f.fileId as never }, { status: REMOVING_STATUS }),
  ).catch((e: unknown) =>
    warn("files: a refused staff photo match could not be marked removing", {
      error: errorClass(e),
    }),
  );
  // The scan queue entry (as `scan.ts` dequeueScan; not imported: scan → derive → here).
  await withGlobal(orm, (em) =>
    em.execute("DELETE FROM scan_queue WHERE object_key = ?", [f.objectKey]),
  ).catch(() => undefined);
  await careFiles.remove(f.objectKey).catch(() => undefined);
  await withTenant(orm, a, (em) => em.nativeDelete(FileRow, { id: f.fileId as never })).catch(
    (e: unknown) =>
      warn("files: a refused staff photo file row could not be deleted; it stays removing", {
        error: errorClass(e),
      }),
  );
}

/**
 * The media library's copy, after its row exists (ACA-2993 item 7): compared again like an upload.
 * `copyLibraryMedia` checks before it stores anything (so a refusal costs no copy); this second
 * check closes the gap to its insert transaction, because once the row exists the sweep covers
 * every later change. Refused: the copy's row and object go (`discardRefusedFile`), then audited
 * and thrown as `refuseStaffPhotoCopy` does.
 */
export async function refuseStaffPhotoCopyRow(
  a: AuthData & { tenantID: string },
  f: { copyId: string; objectKey: string; sourceId: string; purpose: string; mime: string },
  bytes: Uint8Array,
  idempotencyKey: string,
): Promise<void> {
  const v = await staffPhotoMatch(a.tenantID, f.purpose, f.mime, async () => bytes, bytes.length);
  if (!v.refused) return;
  await discardRefusedFile(a, { fileId: f.copyId, objectKey: f.objectKey });
  await refuse(a, f.sourceId, f.purpose, v.fileIds, idempotencyKey);
}

/**
 * The media library's check (#8d d3, adversarial verify): the bytes a library copy into a
 * family-visible slot would carry (the item's derived WebP) are compared like an upload, so a copy
 * whose chain says nothing (a community photo or a goal photo uploaded before the staff photo
 * existed, or the same picture made another staff member's photo and cleared there) can't carry a
 * staff photo that is not cleared. Refused: audited with the library item's id and the matched
 * staff photo ids only, and thrown with `files_upload_matches_staff_photo`; nothing is copied.
 */
export async function refuseStaffPhotoCopy(
  a: AuthData & { tenantID: string },
  f: { sourceId: string; purpose: string; mime: string; bytes: Uint8Array },
  idempotencyKey: string,
): Promise<void> {
  const v = await staffPhotoMatch(
    a.tenantID,
    f.purpose,
    f.mime,
    async () => f.bytes,
    f.bytes.length,
  );
  if (v.refused) await refuse(a, f.sourceId, f.purpose, v.fileIds, idempotencyKey);
}

/**
 * The reuse path's check (`requestUpload` reusing the caller's identical earlier upload): the
 * bytes are in hand, nothing is stored yet. Refused: audited and thrown, no copy is made.
 */
export async function refuseStaffPhotoBytes(
  a: AuthData & { tenantID: string },
  f: { fileId: string; purpose: string; mime: string; bytes: Uint8Array },
  idempotencyKey: string,
): Promise<void> {
  const v = await staffPhotoMatch(
    a.tenantID,
    f.purpose,
    f.mime,
    async () => f.bytes,
    f.bytes.length,
  );
  if (v.refused) await refuse(a, f.fileId, f.purpose, v.fileIds, idempotencyKey);
}

// --- backfill ----------------------------------------------------------------------------------------

/** The academies with a staff photo file still missing a hash (read across academies). */
async function backfillTenants(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT DISTINCT f.tenant_id::text AS tenant_id FROM files f WHERE ${MISSING_WHERE}`,
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * One backfill run over every academy (cron; also safe to trigger by hand). CTO ruling 0 (#8d d4),
 * per academy (#8d d4b): the flag is read for each academy before anything of that academy is
 * read, so an academy with it off (at either level) is skipped before its first read (no bucket
 * read, no decode, no `staff_photo_hashes` row, no call beyond the flag read). Only the list of
 * academy ids with a staff photo missing a hash is read across academies first (ids, no bytes).
 */
export async function backfillStaffPhotoHashes(): Promise<{
  tenants: number;
  hashed: number;
  incomplete: number;
}> {
  const out = { tenants: 0, hashed: 0, incomplete: 0 };
  for (const tenantId of await backfillTenants()) {
    try {
      const flagOn = await matchFlagOn(tenantId);
      if (!hashRecordingAllowed(flagOn)) continue;
      const r = await hashMissingStaffPhotos(tenantId, BACKFILL_LIMIT, flagOn);
      out.tenants += 1;
      out.hashed += r.hashed;
      if (r.incomplete) out.incomplete += 1;
    } catch (e) {
      warn("files: a staff photo hash backfill failed for an academy", {
        tenant: tenantId,
        error: errorClass(e),
      });
      out.incomplete += 1;
    }
  }
  return out;
}

/** What one run of the backfill cron did. */
export interface StaffPhotoHashCronResult {
  tenants: number;
  hashed: number;
  incomplete: number;
  /** Rows linked to their staff record (flag on only). */
  linked: number;
  /** Rows deleted: uploads never attached whose file is gone (flag on or off). */
  unattachedRemoved: number;
}

/**
 * The backfill cron's run (#8d d5): the backfill (per academy, only with the flag on), then the
 * hash rows' upkeep: link unlinked rows to their staff record (flag on only) and delete the rows of
 * uploads never attached whose file is gone (`ORPHAN_HASH_DAYS`), which runs with the flag off:
 * deleting personal data needs no flag.
 */
export async function runStaffPhotoHashCron(now = new Date()): Promise<StaffPhotoHashCronResult> {
  const b = await backfillStaffPhotoHashes();
  const c = await cleanStaffPhotoHashes(
    async (tenantId) => hashRecordingAllowed(await matchFlagOn(tenantId)),
    now,
  );
  return { ...b, linked: c.linked, unattachedRemoved: c.removed };
}

/** Internal (cron): hash the staff photos that have no hash yet; clean unattached rows. */
export const staffPhotoHashBackfill = api(
  { expose: false, method: "POST", path: "/internal/files/staff-photo-hash-backfill" },
  async (): Promise<StaffPhotoHashCronResult> => guard(() => runStaffPhotoHashCron()),
);
