import { storageRefusalBytes } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { community, development, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { readOnlyError } from "#lib/read-only";
import {
  assertRoomFor,
  fileObjectKeys,
  fileWire,
  SHOWCASE_OUTPUT_PURPOSE,
  storedBytes,
  type StoredFileWire,
} from "./api.action";
import { recordAudit, recordSystemAudit } from "../functions/audit-publish.function";
import { errorClass, variantKey, variantMime } from "../services/bucket.service";
import { careFiles } from "../../../infra/buckets";
import { idempotencyStore } from "../../../infra/cache";
import { isDerivable } from "../../images/listeners/derive.listener";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import { fileDerive } from "../../../infra/topics";
import { cleanupRows, recordCleanup } from "./object-cleanup.action";
import { copyChain, noticeHideOn, sourcePhotoRow } from "./notice-holds";
import { copyRefusedForNotice, copySourceOf, familyVisibleTarget } from "./notice-hold";
import { getOrm } from "../../../database/orm";
import { sha256Of } from "../functions/reuse.function";
import { assertCareCopiesOpen } from "./scan.action";
import { hashRecordingAllowed } from "./staff-photo-hash";
import { refuseStaffPhotoCopy, refuseStaffPhotoCopyRow } from "./staff-photo-hashes";
import {
  DEFAULT_MEDIA_TAKEDOWN_DAYS,
  MEDIA_TAKEDOWN_DAYS_RANGE,
} from "../functions/settings-definitions.function";

/*
 * The academy's media library (ACA-893, lead ruling).
 *
 * What it holds: only files the academy already keeps under three consented purposes —
 * `community_media` (a community post's photo), `goal_photo` (a goal check-in's photo) and
 * `staff_official_photo` (a staff member's approved photo) — once their owner service attached
 * them, scanned clean and with their EXIF-free 256 px copy made. Every item is read through its
 * owner service's own consent check on each list (`communityMediaShown`, `goalPhotosShown`,
 * `staffPhotosShown`): an item whose post is held, whose child's photo consent is gone or whose
 * staff photo is no longer the approved one is left out. Only derived copies are ever signed
 * (5 minutes, private bucket), never an original and never a public URL: the public
 * `brand-assets` bucket is not used (owner decision 2026-10-11 #2).
 *
 * Take-down: staff with `media.manage` (owner and admin) take an item down with a reason. It is
 * hidden at once (`hidden_at`) on every surface — files signs it for nobody, through any route —
 * an audit entry records the actor, the reason and the item id (never a file name), and its
 * objects are recorded in `object_cleanup` to be deleted after the files retention window
 * (`files.media.takedownDays`, default 30 days). A family's consent withdrawal reaches the same
 * path through the owner service (`takeDownOwnedMedia`). A copy made from an item
 * (`copyLibraryMedia`) is taken down with it.
 *
 * Use: the console's MediaPicker copies an item's derived 1024 px WebP into a new file of the
 * slot's purpose for the caller, for the slots that may take library media (`MEDIA_USE_TARGETS`);
 * the copy remembers its source, so a take-down of the source reaches it.
 *
 * Staff photo notice (ACA-683 promotion #8c, flag `staffPhoto.hideUnacknowledgedPublished`, off
 * everywhere): a copy into a slot families see (`familyVisibleTarget`: a community post) is refused
 * while the staff photo it carries (the item, or the original a copy chain starts at) waits for its
 * staff member's notice acknowledgement, or when anything in its chain is held
 * (`files_media_staff_photo_notice_pending`). Copies already made are held by `notice-holds.ts`
 * until the acknowledgement; a held item is offered to no family-facing use (Showcase). The bytes
 * a family-visible copy would carry are also compared with the staff photos' content hashes
 * (#8d d3, `refuseStaffPhotoCopy`: `files_upload_matches_staff_photo`), as an upload is.
 */

/** The consented purposes the library lists, and nothing else. */
export const MEDIA_LIBRARY_PURPOSES = [
  "community_media",
  "goal_photo",
  "staff_official_photo",
] as const;
export type MediaPurpose = (typeof MEDIA_LIBRARY_PURPOSES)[number];
const isMediaPurpose = (p: string): p is MediaPurpose =>
  (MEDIA_LIBRARY_PURPOSES as readonly string[]).includes(p);

/**
 * The upload slots a library item may be copied into: a community post (whose own tag and photo
 * consent checks still run when it is posted) and an Activity comment (staff only). Never a
 * safety record, a document, a staff photo or the academy logo (the public bucket).
 */
export const MEDIA_USE_TARGETS: readonly string[] = ["community_media", "activity_attachment"];

const THUMB = "256";
const PREVIEW = "1024";
const DOWNLOAD_TTL_S = 5 * 60;
const DAY_MS = 86_400_000;
const MAX_LIMIT = 60;
const DEFAULT_LIMIT = 30;
const MAX_REASON = 500;
/** How deep a take-down follows copies of copies. */
const MAX_COPY_DEPTH = 5;

/** One library item, as staff see it: no file name, no uploader, no owner record. */
export interface MediaItemWire {
  id: string;
  purpose: string;
  mime: string;
  uploadedAt: string;
  /** The EXIF-free 256 px copy, signed for 5 minutes. */
  thumbnailUrl: string;
  /** The EXIF-free 1024 px copy (the 256 px one until it is made), signed for 5 minutes. */
  previewUrl: string;
  expiresAt: string;
}

export interface MediaTakedownWire {
  id: string;
  hiddenAt: string;
  /** When the objects are deleted (the files retention window after the take-down). */
  deleteAfter: string;
  /** Copies made from this item that went with it. */
  copies: number;
}

// --- owner consent checks ---------------------------------------------------------------------------

export interface MediaOwnerItem {
  fileId: string;
  ownerId: string;
}

/**
 * Test seam, never set in production: answers the owner services' consent check, so a files test
 * does not need a community post, a goal check-in or a staff record behind each file.
 */
export const _mediaOwners: {
  check?: (
    tenantId: string,
    purpose: MediaPurpose,
    items: readonly MediaOwnerItem[],
  ) => Promise<readonly string[]>;
  /** Stands in for tenancy's `noticePending` answer (staff photos asked `forFamilies`). */
  noticePending?: (
    tenantId: string,
    items: readonly MediaOwnerItem[],
  ) => Promise<readonly string[]>;
} = {};

/** What an owner service answers: the items shown now, and those a family-facing use must skip. */
interface OwnerAnswer {
  shown: ReadonlySet<string>;
  /**
   * Shown staff photos whose staff member has not acknowledged the notice line yet (ACA-683
   * promotion #8b): asked only for a use that reaches families (Showcase), empty otherwise.
   */
  noticePending: ReadonlySet<string>;
}

/**
 * The file ids its owner service says may be shown now. A failed check shows nothing of that
 * purpose (fail closed); the other purposes still list. With `forFamilies`, tenancy also names the
 * staff photos still waiting for the notice acknowledgement (its own unknown counts as waiting).
 */
async function ownerAnswer(
  tenantId: string,
  purpose: MediaPurpose,
  items: readonly MediaOwnerItem[],
  forFamilies = false,
): Promise<OwnerAnswer> {
  const none: OwnerAnswer = { shown: new Set(), noticePending: new Set() };
  if (items.length === 0) return none;
  const askNotice = forFamilies && purpose === "staff_official_photo";
  try {
    if (_mediaOwners.check)
      return {
        shown: new Set(await _mediaOwners.check(tenantId, purpose, items)),
        noticePending: new Set(
          askNotice && _mediaOwners.noticePending
            ? await _mediaOwners.noticePending(tenantId, items)
            : [],
        ),
      };
    const req = { tenantId, items: [...items] };
    if (purpose === "staff_official_photo") {
      const r = await tenancy.staffPhotosShown({ ...req, forFamilies: askNotice });
      return {
        shown: new Set(r.fileIds),
        noticePending: new Set(askNotice ? r.noticePending : []),
      };
    }
    const r =
      purpose === "community_media"
        ? await community.communityMediaShown(req)
        : await development.goalPhotosShown(req);
    return { shown: new Set(r.fileIds), noticePending: new Set() };
  } catch (e) {
    warn("files: a media library consent check failed; its items are left out", {
      purpose,
      error: errorClass(e),
    });
    return none;
  }
}

/** The file ids its owner service says may be shown now (staff semantics; see `ownerAnswer`). */
async function shownByOwner(
  tenantId: string,
  purpose: MediaPurpose,
  items: readonly MediaOwnerItem[],
): Promise<ReadonlySet<string>> {
  return (await ownerAnswer(tenantId, purpose, items)).shown;
}

/**
 * Does the staff photo notice refuse copying `src` into a `target` slot (ACA-683 #8c, ACA-2965)?
 * Only for a family-visible target and with the flag not off (unreadable counts as on). The chain
 * is read back to its original; unknown provenance, a held link, or an original staff photo whose
 * notice is pending (or unknown) refuses (`copyRefusedForNotice`).
 */
async function noticeRefusesCopy(
  a: AuthData & { tenantID: string },
  src: FileEntity,
  target: string,
): Promise<boolean> {
  if (!familyVisibleTarget(target)) return false;
  const flagOn = await noticeHideOn(a.tenantID);
  if (flagOn === false) return false;
  const orm = await getOrm();
  const chain = await withTenant(orm, a, (em) => copyChain(em, src));
  // The staff photo it carries, per source photo id (recorded, or the chain's original).
  const sourceId = copySourceOf(chain);
  let rootPending: boolean | null = false;
  if (sourceId) {
    const row = await withTenant(orm, a, (em) => sourcePhotoRow(em, sourceId));
    if (row.gone || !row.ownerId) rootPending = true;
    else {
      // #8d d2: cleared only while it is the current approved photo, its staff member is still
      // here and the notice is acknowledged; a failed check shows nothing (fail closed).
      const item = { fileId: sourceId, ownerId: row.ownerId };
      const ans = await ownerAnswer(a.tenantID, "staff_official_photo", [item], true);
      rootPending = !ans.shown.has(sourceId) || ans.noticePending.has(sourceId);
    }
  }
  return copyRefusedForNotice({ flagOn, target, chain, rootPending });
}

// --- helpers ------------------------------------------------------------------------------------------

/** `media.manage` on the academy root: the library is the academy's, never a branch's (ACA-2649). */
function requireManage(a: AuthData): void {
  if (!can(a, "media.manage", academyRootOf(a)))
    throw coded.permissionDenied(
      "files_media_manage_required",
      "Only the academy's owners and admins manage its media library",
    );
}

function libraryPurpose(purpose: string): MediaPurpose {
  if (!isMediaPurpose(purpose))
    throw coded.invalidArgument(
      "files_media_purpose_not_in_library",
      "The media library holds community, goal and staff photos only",
    );
  return purpose;
}

/** The platform's `files.media.takedownDays` (Ops only, 1 to 90); the default when unreadable. */
export async function takedownDays(): Promise<number> {
  try {
    const { values } = await settings.platformValues({ keys: ["files.media.takedownDays"] });
    const v = values["files.media.takedownDays"];
    return typeof v === "number" &&
      Number.isInteger(v) &&
      v >= MEDIA_TAKEDOWN_DAYS_RANGE.min &&
      v <= MEDIA_TAKEDOWN_DAYS_RANGE.max
      ? v
      : DEFAULT_MEDIA_TAKEDOWN_DAYS;
  } catch {
    return DEFAULT_MEDIA_TAKEDOWN_DAYS;
  }
}

interface Cursor {
  at: Date;
  id: string;
}

const encodeCursor = (f: Pick<FileEntity, "createdAt" | "id">): string =>
  Buffer.from(`${f.createdAt.toISOString()}~${f.id}`).toString("base64url");

function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  const [iso, id] = Buffer.from(raw, "base64url").toString("utf8").split("~");
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime()) || !id || !tryFromPublicId("file", id))
    throw coded.invalidArgument("files_invalid_argument", "That page link has expired. Reload.");
  return { at, id };
}

/**
 * Hide these rows and every copy made from them, inside the caller's transaction, and record
 * their objects for deletion after `days`. Returns every row it hid (sources first).
 */
export async function hideMedia(
  em: EntityManager,
  tenantId: string,
  rows: readonly FileEntity[],
  days: number,
  now = new Date(),
): Promise<{ hidden: FileEntity[]; sourceOf: Map<string, string> }> {
  const hidden: FileEntity[] = [];
  const sourceOf = new Map<string, string>();
  const seen = new Set<string>();
  let wave: readonly FileEntity[] = rows.filter((f) => !f.hiddenAt);
  for (let depth = 0; wave.length > 0 && depth <= MAX_COPY_DEPTH; depth++) {
    for (const f of wave) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      f.hiddenAt = now;
      hidden.push(f);
    }
    const ids = wave.map((f) => f.id);
    const copies = await em.find(FileRow, {
      mediaSourceId: { $in: ids as never[] },
      hiddenAt: null,
    });
    for (const c of copies) sourceOf.set(c.id, c.mediaSourceId as string);
    wave = copies.filter((c) => !seen.has(c.id));
  }
  await recordCleanup(em, cleanupRows(tenantId, "media_takedown", hidden.flatMap(fileObjectKeys)), {
    notBefore: new Date(now.getTime() + days * DAY_MS),
  });
  return { hidden, sourceOf };
}

const takedownChanges = (f: FileEntity, deleteAfter: Date, sourceOf: Map<string, string>) => [
  {
    field: "hiddenAt",
    after: (f.hiddenAt ?? new Date()).toISOString(),
    class: "internal" as const,
  },
  { field: "deleteAfter", after: deleteAfter.toISOString(), class: "internal" as const },
  ...(sourceOf.has(f.id)
    ? [{ field: "takenDownWith", after: sourceOf.get(f.id)!, class: "internal" as const }]
    : []),
];

// --- the library ------------------------------------------------------------------------------------

/**
 * `GET /files/media` — the academy's media library, newest first, for `media.manage`. A purpose
 * outside the three is refused. A page may hold fewer than `limit` items (an owner check left some
 * out); follow `nextCursor` until it is null.
 */
export const mediaLibrary = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/files/media" },
  async (req: {
    purpose?: Query<"purpose">;
    cursor?: Query<"cursor">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: MediaItemWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      requireManage(a);
      return listLibrary(a, req);
    }),
);

/**
 * The library's listing for one caller (the media library page, and Showcase for `showcase.edit`):
 * newest first, only clean attached items with their 256 px copy, each passing its owner's
 * consent check now. Only derived copies are signed (5 minutes). `forFamilies` (Showcase's picker,
 * whose renders reach families) also leaves out a staff photo still waiting for its staff member's
 * notice acknowledgement (ACA-683 promotion #8b); a page may then hold fewer than `limit` items.
 */
async function listLibrary(
  a: AuthData & { tenantID: string },
  req: { purpose?: string; cursor?: string; limit?: number },
  forFamilies = false,
): Promise<{ items: MediaItemWire[]; nextCursor: string | null }> {
  const purposes: readonly MediaPurpose[] = req.purpose
    ? [libraryPurpose(req.purpose)]
    : MEDIA_LIBRARY_PURPOSES;
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.trunc(req.limit ?? DEFAULT_LIMIT)));
  const cursor = decodeCursor(req.cursor);
  const rows = await withTenant(await getOrm(), a, (em) =>
    em.find(
      FileRow,
      {
        purpose: { $in: [...purposes] },
        ownerId: { $ne: null },
        status: "clean",
        hiddenAt: null,
        ...(cursor
          ? {
              $or: [
                { createdAt: { $lt: cursor.at } },
                {
                  createdAt: cursor.at,
                  id: { $lt: toPublicId("file", fromPublicId("file", cursor.id)) },
                },
              ],
            }
          : {}),
      },
      { orderBy: { createdAt: "desc", id: "desc" }, limit: limit + 1 },
    ),
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > limit && last ? encodeCursor(last) : null;
  // A file held for a staff photo notice (ACA-683 #8c) is offered to no family-facing use.
  const ready = page.filter(
    (f) => f.variants.includes(THUMB) && !(forFamilies && f.noticeHeldAt != null),
  );
  const shown = new Set<string>();
  for (const purpose of purposes) {
    const items = ready
      .filter((f) => f.purpose === purpose)
      .map((f) => ({ fileId: String(f.id), ownerId: f.ownerId ?? "" }));
    const r = await ownerAnswer(a.tenantID, purpose, items, forFamilies);
    for (const id of r.shown) if (!r.noticePending.has(id)) shown.add(id);
  }
  const expiresAt = new Date(Date.now() + DOWNLOAD_TTL_S * 1000).toISOString();
  const items: MediaItemWire[] = [];
  for (const f of ready) {
    if (!shown.has(f.id)) continue;
    const thumb = await careFiles.signedDownloadUrl(variantKey(f.objectKey, THUMB), {
      ttl: DOWNLOAD_TTL_S,
    });
    const preview = f.variants.includes(PREVIEW)
      ? await careFiles.signedDownloadUrl(variantKey(f.objectKey, PREVIEW), {
          ttl: DOWNLOAD_TTL_S,
        })
      : thumb;
    items.push({
      id: f.id,
      purpose: f.purpose,
      mime: variantMime(THUMB),
      uploadedAt: (f.uploadedAt ?? f.createdAt).toISOString(),
      thumbnailUrl: thumb.url,
      previewUrl: preview.url,
      expiresAt,
    });
  }
  return { items, nextCursor };
}

/**
 * `POST /files/media/:fileId/takedown` — staff with `media.manage` take an item down: hidden at
 * once everywhere, audited (actor, reason, item id), deleted after the retention window. A second
 * take-down of the same item answers as the first did.
 */
export const takeDownMedia = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/files/media/:fileId/takedown",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fileId: string;
    reason: string;
  }): Promise<MediaTakedownWire> =>
    guard(async () => {
      const a = tenantCaller();
      requireManage(a);
      fromPublicId("file", req.fileId);
      const reason = (req.reason ?? "").trim();
      if (!reason || reason.length > MAX_REASON)
        throw coded.invalidArgument(
          "files_media_takedown_reason_required",
          `Say why the item is taken down (up to ${MAX_REASON} characters)`,
        );
      const days = await takedownDays();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "takeDownMedia",
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const deleteAfter = new Date(now.getTime() + days * DAY_MS);
          const out = await withTenant(await getOrm(), a, async (em) => {
            const f = await em.findOne(FileRow, { id: req.fileId as never });
            if (!f || !isMediaPurpose(f.purpose) || f.ownerId === null)
              throw coded.notFound("files_file_not_found", "file not found");
            if (f.hiddenAt)
              return {
                already: true,
                wire: {
                  id: f.id as string,
                  hiddenAt: f.hiddenAt.toISOString(),
                  deleteAfter: new Date(f.hiddenAt.getTime() + days * DAY_MS).toISOString(),
                  copies: 0,
                },
                hidden: [] as FileEntity[],
                sourceOf: new Map<string, string>(),
              };
            const r = await hideMedia(em, a.tenantID, [f], days, now);
            return {
              already: false,
              wire: {
                id: f.id as string,
                hiddenAt: now.toISOString(),
                deleteAfter: deleteAfter.toISOString(),
                copies: r.hidden.length - 1,
              },
              ...r,
            };
          });
          if (!out.already)
            for (const f of out.hidden)
              await recordAudit(a, a.tenantID, {
                action: "file.taken_down",
                scopePath: a.grantedPaths[0] ?? "",
                // The purpose word only: a file name may carry a child's name.
                target: { type: "file", id: f.id as string, label: f.purpose },
                changes: takedownChanges(f, deleteAfter, out.sourceOf),
                reason,
                idempotencyKey: `${req.idempotencyKey}:${f.id}`,
              });
          return out.wire;
        },
      );
    }),
);

/**
 * `POST /files/media/:fileId/copy` — copy a library item into a new file of `purpose` for the
 * caller (the MediaPicker of an upload slot that may take library media). The copy is the item's
 * EXIF-free 1024 px WebP (else the 256 px one), already clean, owned by nobody until the slot's
 * service attaches it, and remembers its source so a take-down reaches it.
 */
export const copyLibraryMedia = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/files/media/:fileId/copy" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    fileId: string;
    purpose: string;
  }): Promise<{ file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      if (a.tenantReadOnly === true) throw readOnlyError();
      requireManage(a);
      fromPublicId("file", req.fileId);
      if (!MEDIA_USE_TARGETS.includes(req.purpose))
        throw coded.invalidArgument(
          "files_media_cannot_be_used_here",
          "Library media can't be used here. Upload a file instead.",
        );
      const file = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "copyLibraryMedia",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const src = await withTenant(orm, a, (em) =>
            em.findOne(FileRow, { id: req.fileId as never }),
          );
          if (
            !src ||
            !isMediaPurpose(src.purpose) ||
            src.ownerId === null ||
            src.hiddenAt ||
            src.status !== "clean"
          )
            throw coded.notFound("files_file_not_found", "file not found");
          const variant = src.variants.includes(PREVIEW)
            ? PREVIEW
            : src.variants.includes(THUMB)
              ? THUMB
              : null;
          if (!variant)
            throw coded.failedPrecondition(
              "files_this_file_is_not_ready",
              "This file is not ready",
            );
          // The owner's consent check, again, for this one item.
          const shown = await shownByOwner(a.tenantID, src.purpose, [
            { fileId: src.id as string, ownerId: src.ownerId as string },
          ]);
          if (!shown.has(src.id)) throw coded.notFound("files_file_not_found", "file not found");
          // ACA-683 #8c: never a waiting staff photo into a slot families see.
          if (await noticeRefusesCopy(a, src, req.purpose))
            throw coded.failedPrecondition(
              "files_media_staff_photo_notice_pending",
              "This photo can't go where families see it until the staff member in it acknowledges the photo notice.",
            );
          // Care-files writes refused by the flag (ACA-3142): no copy.
          await assertCareCopiesOpen();
          const bytes = Buffer.from(await careFiles.download(variantKey(src.objectKey, variant)));
          const mime = variantMime(variant);
          // ACA-683 #8d d3: what the copy carries is compared with the staff photos like an
          // upload (a chain says nothing about a photo uploaded before it was someone's staff
          // photo, or the same picture cleared on another staff record). Flag off: no check.
          if (familyVisibleTarget(req.purpose))
            await refuseStaffPhotoCopy(
              a,
              { sourceId: src.id as string, purpose: req.purpose, mime, bytes },
              req.idempotencyKey,
            );
          const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
          // #8d d4 (option (b)): the copy's source photo id is stored only with the flag on for
          // this academy (#8d d4b).
          const recordSource = hashRecordingAllowed(await noticeHideOn(a.tenantID));
          const id = newPublicId("file");
          const key = `${fromPublicId("tenant", a.tenantID)}/${fromPublicId("file", id)}`;
          await careFiles.upload(key, bytes, { contentType: mime });
          const now = new Date();
          const row = await withTenant(orm, a, async (em) => {
            // Taken down meanwhile: no copy.
            const still = await em.findOne(FileRow, { id: src.id, hiddenAt: null });
            if (!still) throw coded.notFound("files_file_not_found", "file not found");
            if (allowance !== null)
              assertRoomFor(req.purpose, allowance, await storedBytes(em), bytes.length);
            // #8d d2: the staff photo the copy carries, per source photo id, so a later deleted
            // link (a withdrawn or replaced photo) never loses it. #8d d4: only with the flag on;
            // off, the chain isn't walked for it and nothing is written (the sweep records it
            // once the flag is on, while the chain still stands).
            const carried = recordSource ? copySourceOf(await copyChain(em, still)) : null;
            return em.create(FileRow, {
              id: id as never,
              tenantId: a.tenantID as never,
              purpose: req.purpose,
              ownerId: null,
              name: "library-photo.webp",
              mime,
              sizeBytes: bytes.length,
              sha256: sha256Of(bytes),
              durationSeconds: null,
              objectKey: key,
              status: "clean",
              uploadedBy: a.userID as never,
              requestKey: req.idempotencyKey,
              readers: [],
              variants: [],
              createdAt: now,
              uploadedAt: now,
              // The source's verdict: the copy is its own derived image, never re-scanned.
              scannedAt: src.scannedAt ?? now,
              hiddenAt: null,
              mediaSourceId: src.id as never,
              staffPhotoSourceId: (carried ?? null) as never,
            });
          }).catch(async (e: unknown) => {
            await careFiles.remove(key).catch(() => undefined);
            throw e;
          });
          // ACA-2993 item 7: the check above ran before the insert transaction; once the row
          // exists the sweep covers any later change, so a second look now leaves no gap.
          if (familyVisibleTarget(req.purpose))
            await refuseStaffPhotoCopyRow(
              a,
              {
                copyId: row.id as string,
                objectKey: key,
                sourceId: src.id as string,
                purpose: req.purpose,
                mime,
              },
              bytes,
              req.idempotencyKey,
            );
          await recordAudit(a, a.tenantID, {
            action: "file.uploaded",
            scopePath: a.grantedPaths[0] ?? "",
            target: { type: "file", id: row.id as string, label: row.purpose },
            changes: [
              { field: "mime", after: row.mime, class: "internal" },
              { field: "sizeBytes", after: row.sizeBytes, class: "internal" },
              { field: "mediaSource", after: src.id as string, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          if (isDerivable(row))
            await fileDerive.publish({
              version: 1,
              dedupeKey: `file-derive:${row.id}`,
              tenantId: a.tenantID,
              fileId: row.id as string,
            });
          return fileWire(row);
        },
      );
      return { file };
    }),
);

// --- internal (owner services) ------------------------------------------------------------------

/**
 * A family's consent withdrawal (community: a child's photo consent gone, its tagged posts held;
 * development: a minor's photo consent withdrawn): the owner service takes down every library item
 * it owns on those records, through the same path as a staff take-down. Audited as the system
 * ("Consent withdrawal"), reason `consent_withdrawn`. Idempotent: an item already hidden is left as
 * it is.
 */
export const takeDownOwnedMedia = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/media/take-down-owned",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerIds: string[];
    purpose: string;
    /** Why: only a consent withdrawal reaches this path. */
    reason: string;
  }): Promise<{ hidden: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const purpose = libraryPurpose(req.purpose);
      if (req.reason !== "consent_withdrawn")
        throw coded.invalidArgument("files_invalid_argument", "unknown take-down reason");
      const ownerIds = [...new Set(req.ownerIds)].slice(0, 1000);
      if (ownerIds.length === 0) return { hidden: 0 };
      const days = await takedownDays();
      const now = new Date();
      const deleteAfter = new Date(now.getTime() + days * DAY_MS);
      const r = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(FileRow, {
          purpose,
          ownerId: { $in: ownerIds },
          hiddenAt: null,
        });
        return hideMedia(em, a.tenantID, rows, days, now);
      });
      for (const f of r.hidden)
        await recordSystemAudit(a.tenantID, "Consent withdrawal", {
          action: "file.taken_down",
          scopePath: "",
          target: { type: "file", id: f.id as string, label: f.purpose },
          changes: takedownChanges(f, deleteAfter, r.sourceOf),
          reason: "consent_withdrawn",
          dedupeKey: `file.taken_down:${f.id}`,
        });
      return { hidden: r.hidden.length };
    }),
);

// --- Showcase (spec 059, services/comms/showcase) -------------------------------------------------

/**
 * The library as Showcase lists it for its makers (`showcase.edit`; Showcase checks the
 * permission and its module before calling): the same items through the same owner consent
 * checks, without `media.manage` and never a take-down (requirement 7.2). A Showcase render
 * reaches families, so a staff photo whose staff member has not acknowledged the notice line yet
 * is not offered (ACA-683 promotion #8b); it appears once they acknowledge.
 */
export const showcaseLibrary = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/media/showcase-library" },
  async (req: {
    purpose?: string;
    cursor?: string;
    limit?: number;
  }): Promise<{ items: MediaItemWire[]; nextCursor: string | null }> =>
    guard(async () => listLibrary(tenantCaller(), req, true)),
);

const fileIdOf = (id: string) =>
  tryFromPublicId("file", id) === null ? null : toPublicId("file", fromPublicId("file", id));

/**
 * Which of these files the library lists right now (clean, attached, not taken down, a derived
 * copy made, the owner's consent check passing), with their purpose and owner record. Showcase
 * asks at every moment the spec names (adding, queueing, rendering, publishing, every read).
 *
 * `noticePending` names the listed staff photos whose staff member has not acknowledged the notice
 * line yet (ACA-683 promotion #8b): Showcase refuses to add, render or publish them, since a
 * render reaches families. They stay in `items`, so the take-down sweep (a final act) never reads
 * a wait for the acknowledgement as a take-down.
 */
export const libraryMediaShown = api(
  { expose: false, auth: true, method: "POST", path: "/internal/files/media/shown" },
  async (req: {
    fileIds: string[];
  }): Promise<{
    items: { fileId: string; purpose: string; ownerId: string }[];
    noticePending: string[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.fileIds.slice(0, 500).map(fileIdOf))].filter(
        (x): x is NonNullable<typeof x> => x !== null,
      );
      if (ids.length === 0) return { items: [], noticePending: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(FileRow, {
          id: { $in: ids },
          purpose: { $in: [...MEDIA_LIBRARY_PURPOSES] },
          ownerId: { $ne: null },
          status: "clean",
          hiddenAt: null,
        }),
      );
      const ready = rows.filter((f) => f.variants.includes(THUMB));
      const shown = new Set<string>();
      const noticePending = new Set<string>();
      for (const purpose of MEDIA_LIBRARY_PURPOSES) {
        const items = ready
          .filter((f) => f.purpose === purpose)
          .map((f) => ({ fileId: String(f.id), ownerId: f.ownerId ?? "" }));
        const r = await ownerAnswer(a.tenantID, purpose, items, true);
        for (const id of r.shown) {
          shown.add(id);
          if (r.noticePending.has(id)) noticePending.add(id);
        }
      }
      // A file held for a staff photo notice (ACA-683 #8c) waits like the photo it carries.
      for (const f of ready) if (f.noticeHeldAt != null && shown.has(f.id)) noticePending.add(f.id);
      const listed = ready.filter((f) => shown.has(f.id));
      return {
        items: listed.map((f) => ({
          fileId: String(f.id),
          purpose: f.purpose,
          ownerId: f.ownerId ?? "",
        })),
        noticePending: listed.filter((f) => noticePending.has(f.id)).map((f) => String(f.id)),
      };
    }),
);

/**
 * The bytes of a listed item's derived copy (the EXIF-free 1024 px WebP, else the 256 px one),
 * for Showcase's renderer only: checked again here, never the original, never stored by the caller.
 * A staff photo still waiting for its staff member's notice acknowledgement is refused like an
 * unlisted item (ACA-683 promotion #8b: a render reaches families).
 */
export const libraryMediaContent = api(
  {
    expose: false,
    auth: true,
    sensitive: true, // a child's photo: never in a trace
    method: "POST",
    path: "/internal/files/media/content",
  },
  async (req: { fileId: string }): Promise<{ mime: string; base64: string }> =>
    guard(async () => {
      const a = tenantCaller();
      const id = fileIdOf(req.fileId);
      if (!id) throw coded.notFound("files_file_not_found", "file not found");
      const f = await withTenant(await getOrm(), a, (em) => em.findOne(FileRow, { id }));
      const purpose = f?.purpose ?? "";
      if (
        !f ||
        !isMediaPurpose(purpose) ||
        !f.ownerId ||
        f.hiddenAt ||
        f.noticeHeldAt ||
        f.status !== "clean"
      )
        throw coded.notFound("files_file_not_found", "file not found");
      const variant = f.variants.includes(PREVIEW)
        ? PREVIEW
        : f.variants.includes(THUMB)
          ? THUMB
          : null;
      if (!variant)
        throw coded.failedPrecondition("files_this_file_is_not_ready", "This file is not ready");
      const r = await ownerAnswer(
        a.tenantID,
        purpose,
        [{ fileId: String(f.id), ownerId: f.ownerId }],
        true,
      );
      if (!r.shown.has(f.id) || r.noticePending.has(f.id))
        throw coded.notFound("files_file_not_found", "file not found");
      const bytes = await careFiles.download(variantKey(f.objectKey, variant));
      return { mime: variantMime(variant), base64: Buffer.from(bytes).toString("base64") };
    }),
);

const SHOWCASE_TAKEDOWN_REASONS: readonly string[] = [
  "source_taken_down",
  "consent_withdrawn",
  "athlete_archived",
  "post_removed",
];

/**
 * A Showcase take-down (spec 059 requirement 6): the outputs' files are hidden at once on every
 * route, with every copy made from them (the community copy of a published output included), and
 * deleted after the files retention window, unless Showcase holds them for an open review
 * (`holdShowcaseOutputs`, requirement 6.6). Audited as the system, with the reason code only.
 */
export const takeDownShowcaseOutputs = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/showcase/take-down",
    tags: ["writes-as-caller"],
  },
  async (req: { outputIds: string[]; reason: string }): Promise<{ hidden: number }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!SHOWCASE_TAKEDOWN_REASONS.includes(req.reason))
        throw coded.invalidArgument("files_invalid_argument", "unknown take-down reason");
      const ownerIds = [...new Set(req.outputIds)].slice(0, 500);
      if (ownerIds.length === 0) return { hidden: 0 };
      const days = await takedownDays();
      const now = new Date();
      const deleteAfter = new Date(now.getTime() + days * DAY_MS);
      const r = await withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(FileRow, {
          purpose: SHOWCASE_OUTPUT_PURPOSE,
          ownerId: { $in: ownerIds },
          hiddenAt: null,
        });
        return hideMedia(em, a.tenantID, rows, days, now);
      });
      for (const f of r.hidden)
        await recordSystemAudit(a.tenantID, "Showcase", {
          action: "file.taken_down",
          scopePath: "",
          target: { type: "file", id: String(f.id), label: f.purpose },
          changes: takedownChanges(f, deleteAfter, r.sourceOf),
          reason: req.reason,
          dedupeKey: `file.taken_down:${f.id}`,
        });
      return { hidden: r.hidden.length };
    }),
);

/**
 * A Showcase review hold (spec 059 requirement 6.6, spec 055 CD-19): a taken-down output whose
 * community post is under an open report, a child-safety hold or an escalation to the safeguarding
 * lead is kept, hidden, with its objects, until the review closes. `held: true` keeps the objects
 * of the outputs' files and of every copy made from them out of the `media_takedown` cleanup (due
 * never, recorded ahead if the hide has not landed yet); `held: false` lets them go
 * `files.media.takedownDays` from now (closing starts the window again), and drops a held entry
 * for a file not hidden yet so its hide records the window as usual. Hidden stays hidden either
 * way. Showcase decides when; files only keeps or lets go.
 */
export const holdShowcaseOutputs = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/showcase/hold",
    tags: ["writes-as-caller"],
  },
  async (req: { outputIds: string[]; held: boolean }): Promise<{ objects: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const ownerIds = [...new Set(req.outputIds)].slice(0, 500);
      if (ownerIds.length === 0) return { objects: 0 };
      const days = req.held ? 0 : await takedownDays();
      const due = new Date(Date.now() + days * DAY_MS);
      const objects = await withTenant(await getOrm(), a, async (em) => {
        const roots = await em.find(FileRow, {
          purpose: SHOWCASE_OUTPUT_PURPOSE,
          ownerId: { $in: ownerIds },
        });
        const all = await withCopies(em, roots);
        return req.held
          ? holdCleanup(em, a.tenantID, all)
          : releaseCleanup(em, a.tenantID, all, due);
      });
      return { objects };
    }),
);

/** These files and every copy made from them (copies of copies to `MAX_COPY_DEPTH`), hidden or not. */
async function withCopies(em: EntityManager, roots: readonly FileEntity[]): Promise<FileEntity[]> {
  const all: FileEntity[] = [];
  const seen = new Set<string>();
  let wave: readonly FileEntity[] = roots;
  for (let depth = 0; wave.length > 0 && depth <= MAX_COPY_DEPTH; depth++) {
    const fresh = wave.filter((f) => !seen.has(f.id));
    if (fresh.length === 0) break;
    for (const f of fresh) {
      seen.add(f.id);
      all.push(f);
    }
    wave = await em.find(FileRow, {
      mediaSourceId: { $in: fresh.map((f) => toPublicId("file", fromPublicId("file", f.id))) },
    });
  }
  return all;
}

/** The SQL row list `(bucket, object_key) IN (...)` and its parameters for these files' objects. */
function objectKeyList(files: readonly FileEntity[]): { list: string; params: string[] } {
  const keys = files.flatMap(fileObjectKeys);
  return {
    list: keys.map(() => "(?, ?)").join(", "),
    params: keys.flatMap((k) => [k.bucket, k.objectKey]),
  };
}

/** Keep these files' objects out of the take-down cleanup until released. Returns the key count. */
async function holdCleanup(
  em: EntityManager,
  tenantId: string,
  files: readonly FileEntity[],
): Promise<number> {
  const rows = cleanupRows(tenantId, "media_takedown", files.flatMap(fileObjectKeys));
  if (rows.length === 0) return 0;
  const values = rows.map(() => "(?, ?, ?::uuid, ?, 'infinity'::timestamptz)").join(", ");
  await em.execute(
    `INSERT INTO object_cleanup (bucket, object_key, tenant_id, reason, next_attempt_at)
     VALUES ${values}
     ON CONFLICT (bucket, object_key) DO UPDATE SET next_attempt_at = 'infinity'::timestamptz
     WHERE object_cleanup.reason = 'media_takedown'`,
    rows.flatMap((r) => [r.bucket, r.objectKey, fromPublicId("tenant", r.tenantId), r.reason]),
  );
  return rows.length;
}

/** Let held objects go at `due`; a held entry for a file not hidden yet is dropped. */
async function releaseCleanup(
  em: EntityManager,
  tenantId: string,
  files: readonly FileEntity[],
  due: Date,
): Promise<number> {
  const tenant = fromPublicId("tenant", tenantId);
  const held = `tenant_id = ?::uuid AND reason = 'media_takedown'
     AND next_attempt_at = 'infinity'::timestamptz AND (bucket, object_key) IN`;
  const hidden = objectKeyList(files.filter((f) => f.hiddenAt));
  const visible = objectKeyList(files.filter((f) => !f.hiddenAt));
  if (hidden.params.length)
    await em.execute(
      `UPDATE object_cleanup SET next_attempt_at = ? WHERE ${held} (${hidden.list})`,
      [due, tenant, ...hidden.params],
    );
  if (visible.params.length)
    await em.execute(`DELETE FROM object_cleanup WHERE ${held} (${visible.list})`, [
      tenant,
      ...visible.params,
    ]);
  return (hidden.params.length + visible.params.length) / 2;
}

/**
 * The community copy of a Showcase output (spec 059 requirement 3.4): a new `community_media`
 * file for the caller (the Publisher), unattached until the community post takes it, remembering
 * its source so the output's take-down reaches it. Pictures only.
 */
export const copyShowcaseOutput = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/showcase/copy",
    tags: ["writes-as-caller"],
  },
  async (req: { fileId: string; outputId: string }): Promise<{ file: StoredFileWire }> =>
    guard(async () => {
      const a = tenantCaller();
      if (a.tenantReadOnly === true) throw readOnlyError();
      const id = fileIdOf(req.fileId);
      if (!id) throw coded.notFound("files_file_not_found", "file not found");
      const orm = await getOrm();
      const src = await withTenant(orm, a, (em) =>
        em.findOne(FileRow, { id, purpose: SHOWCASE_OUTPUT_PURPOSE, ownerId: req.outputId }),
      );
      if (!src || src.hiddenAt || src.status !== "clean")
        throw coded.notFound("files_file_not_found", "file not found");
      if (!src.mime.startsWith("image/"))
        throw coded.failedPrecondition(
          "files_media_cannot_be_used_here",
          "Only pictures go to the academy community.",
        );
      // Care-files writes refused by the flag (ACA-3142): no copy.
      await assertCareCopiesOpen();
      const bytes = Buffer.from(await careFiles.download(src.objectKey));
      const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
      const newId = newPublicId("file");
      const key = `${fromPublicId("tenant", a.tenantID)}/${fromPublicId("file", newId)}`;
      await careFiles.upload(key, bytes, { contentType: src.mime });
      const now = new Date();
      const row = await withTenant(orm, a, async (em) => {
        const still = await em.findOne(FileRow, { id: src.id, hiddenAt: null });
        if (!still) throw coded.notFound("files_file_not_found", "file not found");
        if (allowance !== null)
          assertRoomFor("community_media", allowance, await storedBytes(em), bytes.length);
        return em.create(FileRow, {
          id: newId,
          tenantId: toPublicId("tenant", fromPublicId("tenant", a.tenantID)),
          purpose: "community_media",
          ownerId: null,
          name: "showcase.png",
          mime: src.mime,
          sizeBytes: bytes.length,
          sha256: sha256Of(bytes),
          durationSeconds: null,
          objectKey: key,
          status: "clean",
          uploadedBy: toPublicId("user", fromPublicId("user", a.userID)),
          requestKey: `showcase:${req.outputId}`,
          readers: [],
          variants: [],
          createdAt: now,
          uploadedAt: now,
          // The source's verdict: the copy is the same rendered picture, never re-scanned.
          scannedAt: src.scannedAt ?? now,
          hiddenAt: null,
          mediaSourceId: src.id,
        });
      }).catch(async (e: unknown) => {
        await careFiles.remove(key).catch(() => undefined);
        throw e;
      });
      await recordAudit(a, a.tenantID, {
        action: "file.uploaded",
        scopePath: a.grantedPaths[0] ?? "",
        target: { type: "file", id: String(row.id), label: row.purpose },
        changes: [
          { field: "mime", after: row.mime, class: "internal" },
          { field: "sizeBytes", after: row.sizeBytes, class: "internal" },
          { field: "mediaSource", after: String(src.id), class: "internal" },
        ],
        idempotencyKey: `showcase-copy:${String(src.id)}:${String(row.id)}`,
      });
      if (isDerivable(row))
        await fileDerive.publish({
          version: 1,
          dedupeKey: `file-derive:${row.id}`,
          tenantId: a.tenantID,
          fileId: String(row.id),
        });
      return { file: fileWire(row) };
    }),
);
