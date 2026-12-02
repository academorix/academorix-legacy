import {
  STAFF_PHOTO_PURGE_DAYS,
  checkRejectReason,
  isStaffRole,
  staffPhotoMode,
  staffPhotoStatus,
  type StaffPhotoMode,
  type StaffPhotoStatus,
} from "@academorix/domain";
import {
  fromPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
  pgArrayLiteral,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { error, info as logInfo, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { getAuthData } from "~encore/auth";
import { files, iam, identity, settings } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { memberAvatarMap, type MemberAvatar } from "#lib/member-avatars";
import { announce, recordChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import {
  grantChanged,
  type GrantChangedV1,
} from "../../../../../iam/src/modules/grants/events/events.event";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { recordAudit, recordSystemAudit } from "../../tenancy/functions/audit-publish.function";
import { idempotencyStore, staffPhotoLeaverWatermark } from "../../../infra/cache";
import {
  ensureOwnStaffRecord,
  loadAcademy,
  staffTitle,
  type Academy,
  type Caller,
  type Idem,
} from "../../tenancy/actions/console.action";
import { ScopeRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  familyNoticePending,
  initialsOnlyOwners,
} from "../../tenancy/actions/staff-photo-notice-gate";
import { staffPhotoNoticeReaders } from "../../tenancy/actions/staff-photo-notice-readers";
import { noticePhotoDecided, noticePhotoWaiting } from "../services/staff-photo-notices.service";
import {
  byStanding,
  changesByAcademy,
  leaverCheckLog,
  leaverWindow,
  nextWatermark,
} from "../../tenancy/actions/staff-photo-leaver-window";
import { gate } from "../../tenancy/actions/gate";
import { callerName } from "../../tenancy/actions/caller-name";

/*
 * Staff official photos (owner decision 2026-11-14; apps/academorix/docs/src/internal/standards/ui.md "Avatars" › "Staff
 * official photos"; plan .claude/worktrees/STAFF-PHOTOS-PLAN-2026-11-14.md).
 *
 * Every staff member of an academy has one official photo THERE (never on the account): they add
 * it themselves (`PUT /tenancy/staff/me/photo`), a holder of `staff.photos.review` approves or
 * rejects it with a reason, and only the approved one is ever shown. A reviewer may also add a
 * photo on a staff member's behalf (`PUT /tenancy/staff/:staffId/photo`): it is approved at once.
 * Nobody approves their own photo unless they are the academy's only reviewer (audited
 * `selfApproved`); "reviewer" counts every active holder of the permission as iam resolves it,
 * custom roles and direct grants included (`iam.effectiveHolders`). A staff member may remove
 * their own approved photo at any time, with no reviewer step (`DELETE /tenancy/staff/me/photo`,
 * CTO decision on SP-8, 2026-11-26): the file is deleted at once and the character shows again; a
 * new photo is reviewed as before.
 *
 * Being staff is iam's answer (`iam.activeStaff`): a built-in staff role or a custom role, started
 * and not expired. AuthData can't answer it (a custom role reaches it as plain permissions; its
 * grant dates are not applied there).
 *
 * Storage: `staff_official_photos` (RLS ENABLE + FORCE; ids, times and the rejection reason) and
 * the images as `staff_official_photo` file slots owned by the staff record. That purpose is
 * sealed from the generic download for everyone but its uploader, and a file belongs to one staff
 * record for good: every read goes through this file, which checks the reader and then signs the
 * EXIF-free derived copy only (256 / 1024 px, 5 minutes, `files.ownedFileUrls`), never the
 * original and never a public URL. Read models carry no file id and no URL: clients ask
 * `GET /tenancy/staff/photos/links` with user ids.
 *
 * Deleting files: a file the row lets go of (replaced, rejected, withdrawn, removed, purged,
 * erased) moves to `doomed_file_ids` in the same transaction, and leaves it only once the files
 * service confirmed the deletion. A failure keeps it there and the purge sweep retries it; only
 * ids captured under the row lock are ever deleted, never "every file of the record".
 *
 * Leaving: when a person holds no staff role in the academy any more (`iam.grant-changed`; the
 * leaver check `tenancy-staff-photo-leaver-check` every 15 minutes for an event that was lost and
 * for grants that expire or start, ACA-2935; and the purge sweep's full reconciliation every 6
 * hours), the photo stops being signed (`left_at`), on academy websites too; a staff role again
 * within 30 days restores it with no new approval; 30 days later
 * `tenancy-staff-photo-purge` claims the row under its lock, deletes the files and then the row.
 * The purge holds no transaction while it calls the files service (SP-3): a short one takes the
 * row's `purge_lease`, a second one deletes the row under that lease (or gives it back); while the
 * lease stands a write that attached a file meanwhile is refused and a return leaves `left_at`.
 * Account erasure records the user id in the global `staff_photo_erased_users` first, then deletes
 * the person's photos in every academy; no reviewer adds a photo for an erased account afterwards
 * (SP-3: iam may still list their roles), and the sweep marks due any row that appears for one.
 * Tenant erasure deletes the table (generic) and the schedule row (global).
 *
 * Idempotency: entries are bound to the caller (`op:<userId>`), authorisation runs before any
 * stored outcome is replayed, and only the stable outcome is stored: every answer, replays
 * included, is built fresh for the caller (today's state, new 5-minute links).
 *
 * No face detection, recognition or face matching of any kind: a photo is only ever shown. The
 * one comparison is platform/files' exact hash of the decoded pixels (ACA-683 #8d,
 * `staff-photo-hashes.ts`): an upload families would see that is the very same image as a staff
 * photo not cleared for them is refused. The hash is derived from the photo and can single out
 * that person's photo (anyone holding the image can compute it), so it is PERSONAL DATA, though
 * no face template: files keeps it linked to the staff record (#8d d5) and deletes it with the
 * person, never later: `finish()` below calls `files.removeStaffPhotoHashes` once the photo files
 * are confirmed gone (the 30-day leaver purge, a late return, the account erasure).
 * The audit records the staff id, status words, booleans and the rejection reason; never a file
 * id or the image. Each write publishes `record-changed` (ids only) so open lists refresh.
 */

export const STAFF_PHOTO_PURPOSE = "staff_official_photo";
/** Links handed out per request (one screen's avatars). */
export const MAX_LINK_USER_IDS = 200;
/** Files signed per `files.ownedFileUrls` call (its own limit). */
export const SIGN_BATCH = 300;
/** Users per `iam.activeStaff` call (its own limit). */
const STAFF_BATCH = 1000;
const SYSTEM = "Staff photos";
const DAY_MS = 86_400_000;

type Size = "256" | "1024";

/** Points where two writers can interleave (see `_staffPhotoRace`). */
export type StaffPhotoRacePoint =
  | "submit:before-lock"
  | "remove:after-commit"
  | "purge:before-claim"
  | "purge:before-remove-all";

/**
 * Test seam, never set in production: awaited at each `StaffPhotoRacePoint`, so a race test can
 * hold one request there (a barrier) while another runs.
 */
export const _staffPhotoRace: {
  at?: (point: StaffPhotoRacePoint, tenantId: string) => Promise<void>;
} = {};
const raceAt = async (point: StaffPhotoRacePoint, tenantId: string) => {
  await _staffPhotoRace.at?.(point, tenantId);
};

// --- wire ------------------------------------------------------------------------------------------

export interface MyStaffPhotoWire {
  /** The caller holds a staff role in this academy (only then may they add a photo). */
  eligible: boolean;
  /** Their staff record here; null until their first photo creates it (a founding owner). */
  staffId: string | null;
  status: StaffPhotoStatus;
  /** The approved photo (1024 px copy), while they hold a staff role here. */
  approved: { url: string; expiresAt: string; approvedAt: string } | null;
  /** The waiting photo: `url` once it is checked and its copy made (1024 px). */
  pending: {
    url: string | null;
    state: "checking" | "ready" | "failed";
    submittedAt: string;
  } | null;
  rejection: { reason: string; rejectedAt: string } | null;
  mode: StaffPhotoMode;
}

export interface StaffPhotoRowWire {
  staffId: string;
  userId: string;
  name: string;
  title: string;
  /** Their drawn character (preset ids): the picture to show while there is no photo. */
  avatar: MemberAvatar | null;
  status: StaffPhotoStatus;
  hasApproved: boolean;
  submittedAt: string | null;
  /** The waiting file the reviewer saw; send it back with the decision (optimistic check). */
  pendingFileId: string | null;
  /** The waiting photo, 1024 px (null while it is checked). */
  pendingUrl: string | null;
  /** The approved photo, 256 px. */
  approvedUrl: string | null;
  rejection: { reason: string; rejectedAt: string } | null;
  /** Active teams they coach. */
  onTeams: number;
}

export interface StaffPhotoQueueWire {
  mode: StaffPhotoMode;
  counts: { staff: number; approved: number; needed: number; pending: number };
  rows: StaffPhotoRowWire[];
}

export interface StaffPhotoLinkWire {
  userId: string;
  staffId: string;
  url: string;
  expiresAt: string;
}

export type StaffPhotoQueueFilter = "needed" | "pending" | "approved" | "all";
const FILTERS: readonly StaffPhotoQueueFilter[] = ["needed", "pending", "approved", "all"];

// --- the table -------------------------------------------------------------------------------------

interface PhotoRow {
  staff_id: string;
  user_id: string;
  approved_file_id: string | null;
  approved_at: Date | string | null;
  pending_file_id: string | null;
  submitted_at: Date | string | null;
  rejected_reason: string | null;
  rejected_at: Date | string | null;
  left_at: Date | string | null;
}

const COLS = `staff_id::text, user_id::text, approved_file_id::text, approved_at,
  pending_file_id::text, submitted_at, rejected_reason, rejected_at, left_at`;

const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());
const fileId = (uuid: string | null) => (uuid ? toPublicId("file", uuid) : null);
const today = (now = new Date()) => now.toISOString().slice(0, 10);
const opts = (as?: AuthData) => (as ? { authData: as } : undefined);

/** Minutes a purge's lease on a row stands (it is given back sooner; a crashed purge's lapses). */
const PURGE_LEASE_MINUTES = 15;
/** SQL: a purge is deleting this row's files now (its lease has not lapsed). Never NULL. */
const LEASED = `(purge_lease IS NOT NULL AND purge_lease > now() - make_interval(mins => ${PURGE_LEASE_MINUTES}))`;
/** SQL: the row's person is an erased account (`staff_photo_erased_users`, global, ids only). */
const ERASED = `EXISTS (SELECT 1 FROM staff_photo_erased_users e WHERE e.user_id = staff_official_photos.user_id)`;
const system = (tenantId: string) => authAs({ tenantID: tenantId, name: SYSTEM });

/** A Postgres uuid[] literal of these raw uuids (nulls dropped). */
const uuids = (ids: readonly (string | null | undefined)[]) =>
  pgArrayLiteral(ids.filter((u): u is string => !!u));

/** Status as everyone else sees it: a leaver's approved photo no longer counts. */
const statusOf = (r: PhotoRow | null | undefined) =>
  staffPhotoStatus(
    r && {
      approvedFileId: r.left_at ? null : r.approved_file_id,
      pendingFileId: r.pending_file_id,
      rejectedAt: r.rejected_at,
    },
  );

async function rowOf(em: EntityManager, staffId: string, lock = false): Promise<PhotoRow | null> {
  const [r] = await em.execute<PhotoRow[]>(
    `SELECT ${COLS} FROM staff_official_photos WHERE staff_id = ?::uuid${lock ? " FOR UPDATE" : ""}`,
    [fromPublicId("staff", staffId)],
  );
  return r ?? null;
}

async function allRows(em: EntityManager): Promise<PhotoRow[]> {
  return em.execute<PhotoRow[]>(`SELECT ${COLS} FROM staff_official_photos`);
}

/**
 * Make sure a row exists for the staff record. A write calls it BEFORE it attaches a file to the
 * record, so erasure and the purge (which visit rows) always reach that file, even when the write
 * is then refused ("still checking").
 */
async function ensureRow(em: EntityManager, tenantId: string, staffId: string, userId: string) {
  await em.execute(
    `INSERT INTO staff_official_photos (tenant_id, staff_id, user_id)
     VALUES (?::uuid, ?::uuid, ?::uuid) ON CONFLICT (tenant_id, staff_id) DO NOTHING`,
    [
      fromPublicId("tenant", tenantId),
      fromPublicId("staff", staffId),
      fromPublicId("user", userId),
    ],
  );
}

/**
 * The row under its lock for a write that has attached its file, or `tenancy_staff_photo_changed`
 * when the row is gone (the purge took it, and the file with it, while this request attached),
 * past its due date (it belongs to the purge) or leased by a purge deleting the record's files now
 * (`purge_lease`; the purge holds no lock across that call). `tenancy_staff_photo_not_staff` when
 * the person's account was erased meanwhile (the erasure's sweep reaches the attached file). Never
 * re-created here: that is what closes the race with the purge's delete-all.
 */
async function rowForWrite(em: EntityManager, staffId: string): Promise<PhotoRow> {
  const [r] = await em.execute<(PhotoRow & { due: boolean; erased: boolean })[]>(
    `SELECT ${COLS},
            ((left_at IS NOT NULL AND left_at <= now() - make_interval(days => ?)) OR ${LEASED}) AS due,
            ${ERASED} AS erased
       FROM staff_official_photos WHERE staff_id = ?::uuid FOR UPDATE`,
    [STAFF_PHOTO_PURGE_DAYS, fromPublicId("staff", staffId)],
  );
  if (r?.erased) throw notStaff();
  if (!r || r.due)
    throw coded.failedPrecondition(
      "tenancy_staff_photo_changed",
      "This photo has changed since you opened it; reload to see the new one",
    );
  return r;
}

/**
 * Keeps the global purge schedule at this tenant's next due work (or removes it): the earliest
 * leaver's 30th day, or today while any file waits to be deleted.
 */
async function reschedule(em: EntityManager, tenantId: string) {
  const uuid = fromPublicId("tenant", tenantId);
  const [r] = await em.execute<{ due: string | null }[]>(
    `SELECT LEAST(
              (min(left_at) + make_interval(days => ?))::date,
              CASE WHEN bool_or(cardinality(doomed_file_ids) > 0) THEN current_date END
            )::text AS due
       FROM staff_official_photos`,
    [STAFF_PHOTO_PURGE_DAYS],
  );
  // guard-queries: global staff_photo_purge_schedule holds tenant ids + due dates only.
  if (r?.due)
    await em.execute(
      `INSERT INTO staff_photo_purge_schedule (tenant_id, due_on) VALUES (?::uuid, ?::date)
       ON CONFLICT (tenant_id) DO UPDATE SET due_on = EXCLUDED.due_on`,
      [uuid, r.due],
    );
  else await em.execute(`DELETE FROM staff_photo_purge_schedule WHERE tenant_id = ?::uuid`, [uuid]);
}

/**
 * Delete the files this staff record's row let go of (`doomed_file_ids`), then forget exactly the
 * ids the files service confirmed gone. False when it couldn't: they stay for the purge sweep,
 * which is due today while any wait.
 */
async function flushDoomed(tenantId: string, staffId: string, as?: AuthData): Promise<boolean> {
  const orm = await getOrm();
  const ctx = { tenantID: tenantId };
  const staffUuid = fromPublicId("staff", staffId);
  const [r] = await withTenant(orm, ctx, (em) =>
    em.execute<{ doomed: string[] | null }[]>(
      `SELECT doomed_file_ids::text[] AS doomed FROM staff_official_photos WHERE staff_id = ?::uuid`,
      [staffUuid],
    ),
  );
  const ids = r?.doomed ?? [];
  if (!ids.length) return true;
  try {
    await files.removeOwnedFiles(
      {
        ownerId: staffId,
        purpose: STAFF_PHOTO_PURPOSE,
        fileIds: ids.map((u) => toPublicId("file", u)),
      },
      opts(as),
    );
  } catch (e) {
    warn("staff photo: file deletion failed; the purge sweep retries it", {
      staffId,
      files: ids.length,
      reason: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
  await withTenant(orm, ctx, async (em) => {
    await em.execute(
      `UPDATE staff_official_photos
          SET doomed_file_ids = ARRAY(SELECT unnest(doomed_file_ids) EXCEPT SELECT unnest(?::uuid[]))
        WHERE staff_id = ?::uuid`,
      [uuids(ids), staffUuid],
    );
    await reschedule(em, tenantId);
  });
  return true;
}

// --- reads from other services ---------------------------------------------------------------------

/** The academy's `staff.officialPhoto.missing` (unknown or unreadable values read as `warn`). */
async function modeOf(tenantId: string): Promise<StaffPhotoMode> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "staff." });
  return staffPhotoMode(entries.find((e) => e.key === "staff.officialPhoto.missing")?.value);
}

/**
 * A link signed a moment ago is handed out again until `REUSE_MARGIN_MS` before it expires (PL-6):
 * the picture is the same for everyone who may see it, so each screen refresh no longer makes a new
 * link (and a new browser download). The links stay 5-minute links to the derived copy and are only
 * given out after the caller's own checks; a link is never kept past its own expiry, and the cache
 * is per academy, file and size, in this instance only.
 */
const REUSE_MARGIN_MS = 30_000;
const LINK_CACHE_MAX = 2_000;
const linkCache = new Map<string, { url: string; expiresAt: string }>();
const linkKey = (tenantId: string, fileId: string, size: Size) => `${tenantId}|${fileId}|${size}`;

/** Tests: forget every reusable link. */
export const _resetStaffPhotoLinks = () => linkCache.clear();

/**
 * Signed derived copies for (file, staff record) pairs: file id → link. Never the original.
 * In batches of the files service's own limit, so no picture is silently left out. A link still
 * good for more than `REUSE_MARGIN_MS` is reused (see above).
 */
async function sign(items: { fileId: string; ownerId: string }[], size: Size, as?: AuthData) {
  const tenantId = (as ?? (getAuthData() as AuthData | null))?.tenantID ?? null;
  const out = new Map<string, { url: string; expiresAt: string }>();
  const fresh: typeof items = [];
  const now = Date.now();
  for (const it of items) {
    const hit = tenantId ? linkCache.get(linkKey(tenantId, it.fileId, size)) : undefined;
    if (hit && new Date(hit.expiresAt).getTime() - now > REUSE_MARGIN_MS) out.set(it.fileId, hit);
    else fresh.push(it);
  }
  const batches: (typeof items)[] = [];
  for (let i = 0; i < fresh.length; i += SIGN_BATCH) batches.push(fresh.slice(i, i + SIGN_BATCH));
  const answers = await Promise.all(
    batches.map((batch) =>
      files.ownedFileUrls({ items: batch, purpose: STAFF_PHOTO_PURPOSE, variant: size }, opts(as)),
    ),
  );
  for (const { urls } of answers)
    for (const u of urls) {
      const link = { url: u.url, expiresAt: u.expiresAt };
      out.set(u.fileId, link);
      if (tenantId) {
        if (linkCache.size >= LINK_CACHE_MAX) linkCache.delete(linkCache.keys().next().value!);
        linkCache.set(linkKey(tenantId, u.fileId, size), link);
      }
    }
  return out;
}

/** Which of these users hold a staff role here now, as iam resolves it. */
async function staffNow(userIds: readonly string[], as?: AuthData): Promise<Set<string>> {
  const ids = [...new Set(userIds)];
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += STAFF_BATCH) batches.push(ids.slice(i, i + STAFF_BATCH));
  const answers = await Promise.all(
    batches.map((batch) => iam.activeStaff({ userIds: batch }, opts(as))),
  );
  return new Set(answers.flatMap((a) => a.userIds));
}

const isStaffNow = async (a: Caller) => (await staffNow([a.userID])).has(a.userID);

/** Whether the caller holds a staff role here now (iam's answer; staff-photo-reuse.ts). */
export const isStaffNowFor = isStaffNow;

/**
 * Whether the caller is the academy's only `staff.photos.review` holder (self-approval rule):
 * every active holder counts, through a built-in role, a custom role or a direct grant.
 */
async function soleReviewer(a: Caller): Promise<boolean> {
  const { userIds } = await iam.effectiveHolders({ permission: "staff.photos.review" });
  return !userIds.some((u) => u !== a.userID);
}

async function rootPath(em: EntityManager) {
  return (await em.findOne(ScopeRow, { parentId: null }))?.path ?? "";
}

/**
 * Ask the files service to run this academy's notice sweep now (ACA-2993 item 5), so the library
 * copies of a photo that was just withdrawn, replaced, removed or whose person left are held at
 * once and not at the next 5-minute sweep. Best effort and never blocks the change: a failure is
 * logged and the cron sweep catches up. Called as the system for the academy (a subscription or a
 * cron has no caller); files runs it only for the academy in that session.
 */
async function sweepFilesNow(tenantId: string): Promise<void> {
  try {
    await files.noticeHoldSweepNow({ authData: system(tenantId) });
  } catch (e) {
    warn("staff photo: the files notice sweep could not be started; the cron sweep catches up", {
      reason: e instanceof Error ? e.message : String(e),
    });
  }
}

const changed = (tenantId: string, path: string, staffId: string) =>
  announce(recordChanged.publish(recordChange(tenantId, path, "staff", staffId, "update")));

function activeStaff(x: Academy, staffId: string) {
  fromPublicId("staff", staffId);
  const s = x.staff.find((z) => z.staffId === staffId && z.status === "active");
  if (!s) throw coded.notFound("tenancy_staff_member_not_found", "staff member not found");
  return s;
}

/** The caller's own active staff record id here, or null (a light read: no academy load). */
async function ownStaffId(em: EntityManager, a: Caller): Promise<string | null> {
  const [r] = await em.execute<{ staff_id: string }[]>(
    `SELECT staff_id::text AS staff_id FROM structure_staff
      WHERE tenant_id = ?::uuid AND profile->>'userId' = ? AND profile->>'status' = 'active'
      ORDER BY updated_at LIMIT 1`,
    [fromPublicId("tenant", a.tenantID), a.userID],
  );
  return r ? toPublicId("staff", r.staff_id) : null;
}

/** A title for a staff record made by a first photo (the title keys the staff list knows). */
function titleFor(a: Caller): { title: string; office: boolean } {
  const roles = new Set(a.grants.map((g) => g.role).filter(isStaffRole));
  if (roles.has("head_coach")) return { title: "head_coach", office: false };
  if (roles.has("coach")) return { title: "coach", office: false };
  if (roles.has("front_desk")) return { title: "front_desk", office: true };
  return { title: "admin", office: true };
}

/** A file the caller uploaded as a staff photo, or the refusal (checked before attaching). */
async function checkOwnUpload(a: Caller, id: string) {
  fromPublicId("file", id);
  const [f] = (await files.fileInfo({ fileIds: [id] })).files;
  if (!f || f.uploadedBy !== a.userID)
    throw coded.notFound("tenancy_file_not_found", "file not found");
  if (f.purpose !== STAFF_PHOTO_PURPOSE || !f.mime.startsWith("image/"))
    throw coded.invalidArgument(
      "tenancy_choose_photo_uploaded_as_staff_photo",
      "Choose a photo uploaded as a staff official photo",
    );
}

/**
 * A staff photo file belongs to one staff record for good: a second record needs its own upload.
 * (files' `attachFiles` enforces the same, atomically; this answers with a sentence first.)
 */
async function notUsedElsewhere(id: string, staffId: string) {
  const [o] = (await files.fileOwners({ fileIds: [id] })).owners;
  if (o?.ownerId && o.ownerId !== staffId)
    throw coded.invalidArgument(
      "tenancy_staff_photo_used_elsewhere",
      "This photo is already another staff member's official photo; upload it again for this person",
    );
}

// --- views -----------------------------------------------------------------------------------------

/** The caller's own photo here as it is now (the answer of every own-photo write). */
export const myStaffPhotoView = (a: Caller): Promise<MyStaffPhotoWire> => myView(a);

async function myView(a: Caller): Promise<MyStaffPhotoWire> {
  const { staffId, row } = await withTenant(await getOrm(), a, async (em) => {
    const staffIdInner = await ownStaffId(em, a);
    return { staffId: staffIdInner, row: staffIdInner ? await rowOf(em, staffIdInner) : null };
  });
  const [mode, eligible] = await Promise.all([modeOf(a.tenantID), isStaffNow(a)]);
  const { status } = statusOf(row);
  const approvedId = row && !row.left_at ? fileId(row.approved_file_id) : null;
  const pendingId = row ? fileId(row.pending_file_id) : null;
  const items = [approvedId, pendingId]
    .filter((f): f is string => !!f)
    .map((f) => ({ fileId: f, ownerId: staffId! }));
  const [links, info] = await Promise.all([
    sign(items, "1024"),
    pendingId ? files.fileInfo({ fileIds: [pendingId] }) : Promise.resolve({ files: [] }),
  ]);
  const scan = info.files[0]?.status;
  const approvedLink = approvedId ? links.get(approvedId) : undefined;
  return {
    eligible,
    staffId,
    status,
    approved:
      approvedLink && row?.approved_at
        ? { ...approvedLink, approvedAt: iso(row.approved_at)! }
        : null,
    pending:
      pendingId && row?.submitted_at
        ? {
            url: links.get(pendingId)?.url ?? null,
            state:
              scan === "infected" || scan === "unscannable"
                ? "failed"
                : scan === "clean"
                  ? "ready"
                  : "checking",
            submittedAt: iso(row.submitted_at)!,
          }
        : null,
    rejection:
      row?.rejected_at && row.rejected_reason
        ? { reason: row.rejected_reason, rejectedAt: iso(row.rejected_at)! }
        : null,
    mode,
  };
}

async function queueRows(
  x: Academy,
  rows: PhotoRow[],
  filter: StaffPhotoQueueFilter,
): Promise<{ counts: StaffPhotoQueueWire["counts"]; rows: StaffPhotoRowWire[] }> {
  const byStaff = new Map(rows.map((r) => [toPublicId("staff", r.staff_id), r]));
  // Active staff records with a login; a person who no longer holds a staff role here is out.
  const listed = x.staff
    .filter((s) => s.status === "active" && s.userId && !byStaff.get(s.staffId)?.left_at)
    .map((s) => ({ s, r: byStaff.get(s.staffId) ?? null, ...statusOf(byStaff.get(s.staffId)) }));
  const counts = {
    staff: listed.length,
    approved: listed.filter((l) => l.hasApproved).length,
    needed: listed.filter((l) => !l.hasApproved).length,
    pending: listed.filter((l) => l.status === "pending").length,
  };
  const shown = listed
    .filter((l) =>
      filter === "all"
        ? true
        : filter === "needed"
          ? !l.hasApproved
          : filter === "pending"
            ? l.status === "pending"
            : l.hasApproved,
    )
    .sort(
      (p, q) =>
        Number(q.status === "pending") - Number(p.status === "pending") ||
        p.s.name.localeCompare(q.s.name),
    );
  const pendingItems = shown.flatMap((l) =>
    l.r?.pending_file_id
      ? [{ fileId: toPublicId("file", l.r.pending_file_id), ownerId: l.s.staffId }]
      : [],
  );
  const approvedItems = shown.flatMap((l) =>
    l.hasApproved && l.r?.approved_file_id
      ? [{ fileId: toPublicId("file", l.r.approved_file_id), ownerId: l.s.staffId }]
      : [],
  );
  const [big, small, avatars] = await Promise.all([
    sign(pendingItems, "1024"),
    sign(approvedItems, "256"),
    memberAvatarMap(
      shown.map((l) => l.s.userId),
      (req) => identity.memberAvatars(req),
    ),
  ]);
  return {
    counts,
    rows: shown.map(({ s, r, status, hasApproved }) => {
      const pendingId = fileId(r?.pending_file_id ?? null);
      const approvedId = hasApproved ? fileId(r?.approved_file_id ?? null) : null;
      return {
        staffId: s.staffId,
        userId: s.userId!,
        name: s.name,
        title: staffTitle(s.title),
        avatar: avatars.get(s.userId!) ?? null,
        status,
        hasApproved,
        submittedAt: iso(r?.submitted_at ?? null),
        pendingFileId: pendingId,
        pendingUrl: pendingId ? (big.get(pendingId)?.url ?? null) : null,
        approvedUrl: approvedId ? (small.get(approvedId)?.url ?? null) : null,
        rejection:
          r?.rejected_at && r.rejected_reason
            ? { reason: r.rejected_reason, rejectedAt: iso(r.rejected_at)! }
            : null,
        onTeams: x.teams.filter(
          (t) => t.status === "active" && t.coaches.some((c) => c.staffId === s.staffId),
        ).length,
      };
    }),
  };
}

async function oneRow(a: Caller, staffId: string): Promise<StaffPhotoRowWire> {
  const { x, row } = await withTenant(await getOrm(), a, async (em) => ({
    x: await loadAcademy(em, a.tenantID),
    row: await rowOf(em, staffId),
  }));
  const out = await queueRows(
    { ...x, staff: x.staff.filter((s) => s.staffId === staffId) },
    row ? [row] : [],
    "all",
  );
  if (!out.rows[0])
    throw coded.notFound("tenancy_staff_member_not_found", "staff member not found");
  return out.rows[0];
}

/** The row, if `pendingFileId` is still its waiting photo (and its person still staff here). */
function stillWaiting(r: PhotoRow | null, pendingFileId: string): PhotoRow {
  // Someone who no longer holds a staff role here has nothing to review.
  if (r?.left_at) throw coded.notFound("tenancy_staff_member_not_found", "staff member not found");
  if (!r || fileId(r.pending_file_id) !== pendingFileId)
    throw coded.failedPrecondition(
      "tenancy_staff_photo_changed",
      "This photo has changed since you opened it; reload to see the new one",
    );
  return r;
}

const needReviewer = (a: Caller) => requirePermission(a, "staff.photos.review", null);

const notOwnReview = () =>
  coded.permissionDenied(
    "tenancy_staff_photo_not_own_review",
    "Another reviewer needs to approve your own photo",
  );

/** A reviewer add for someone who is not staff here now, or whose account was erased. */
const notStaff = () =>
  coded.failedPrecondition(
    "tenancy_staff_photo_not_staff",
    "This person holds no staff role in this academy; give them one before adding their photo",
  );

/** Whether identity erased this account (`staff_photo_erased_users`, written by the erasure). */
async function isErased(userId: string): Promise<boolean> {
  const [r] = await withGlobal(await getOrm(), (em) =>
    // guard-queries: global staff_photo_erased_users holds erased user ids only.
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM staff_photo_erased_users WHERE user_id = ?::uuid`,
      [fromPublicId("user", userId)],
    ),
  );
  return (r?.n ?? 0) > 0;
}

// --- endpoints: the staff member's own photo -------------------------------------------------------

/** `GET /tenancy/staff/me/photo` — the caller's own official photo in this academy. */
export const myStaffPhoto = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/staff/me/photo" },
  async (): Promise<MyStaffPhotoWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      return myView(a);
    }),
);

/**
 * `PUT /tenancy/staff/me/photo` — send a photo for approval (`fileId`: an image the caller
 * uploaded with purpose `staff_official_photo`), replacing any photo still waiting; or withdraw
 * the waiting photo (`null`). Needs a staff role here (iam's answer: custom roles count, grant
 * dates apply); the staff record is made on the first photo if there is none (a founding owner).
 * The approved photo keeps showing until a new one is approved; its owner removes it with
 * `DELETE /tenancy/staff/me/photo`. The answer is always the caller's photo as it is now, a retry
 * included.
 */
export const submitMyStaffPhoto = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/tenancy/staff/me/photo" },
  async (req: Idem & { fileId: string | null }): Promise<MyStaffPhotoWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      if (req.fileId !== null) {
        fromPublicId("file", req.fileId);
        // Authorised before any stored outcome is looked at.
        if (!(await isStaffNow(a)))
          throw coded.permissionDenied(
            "tenancy_no_staff_role_in_this_academy",
            "Only staff of this academy add an official photo",
          );
      }
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `submitMyStaffPhoto:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          if (req.fileId === null) await withdraw(a, req.idempotencyKey);
          else await submit(a, req.fileId, req.idempotencyKey);
          return { done: true };
        },
      );
      return myView(a);
    }),
);

/**
 * Send `id` (the caller's own `staff_official_photo` upload) as their waiting photo here; the
 * staff record is made on a first photo. Returns the staff record id. Used by the own-photo PUT and
 * by a reuse from another academy (staff-photo-reuse.ts, ACA-1473).
 */
export const submitOwnStaffPhoto = (a: Caller, id: string, idempotencyKey: string) =>
  submit(a, id, idempotencyKey);

/**
 * The caller's own active staff record here, made if they have none yet (a first photo; the
 * caller's staff role was checked with iam first). Used by `submit` and by a reuse, which names
 * the record in its consent row before the copy (staff-photo-reuse.ts, ACA-1473).
 */
export async function ownStaffRecordFor(a: Caller): Promise<string> {
  const { staffId } = await withTenant(await getOrm(), a, async (em) => {
    const own = await ownStaffId(em, a);
    const record = own
      ? { staffId: own }
      : await ensureOwnStaffRecord(
          em,
          a,
          { name: await callerName(a), ...titleFor(a), email: null },
          { staffVerified: true },
        );
    return record;
  });
  return staffId;
}

async function submit(a: Caller, id: string, idempotencyKey: string): Promise<string> {
  await checkOwnUpload(a, id);
  const orm = await getOrm();
  const staffId = await ownStaffRecordFor(a);
  await clearIfDue(a.tenantID, staffId);
  await withTenant(orm, a, (em) => ensureRow(em, a.tenantID, staffId, a.userID));
  await notUsedElsewhere(id, staffId);
  await files.attachFiles({ fileIds: [id], ownerId: staffId, readers: [] });
  await raceAt("submit:before-lock", a.tenantID);
  const out = await withTenant(orm, a, async (em) => {
    const r = await rowForWrite(em, staffId);
    // Re-checked under the lock: a second submit of the same file changes nothing.
    if (fileId(r.pending_file_id) === id || fileId(r.approved_file_id) === id) return null;
    await em.execute(
      `UPDATE staff_official_photos
          SET pending_file_id = ?::uuid, submitted_at = now(), rejected_reason = NULL,
              rejected_at = NULL, rejected_by = NULL, left_at = NULL,
              doomed_file_ids = array_remove(doomed_file_ids || ?::uuid[], ?::uuid),
              version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      // The new file leaves the cleanup list: it may be one whose deletion failed earlier.
      [
        fromPublicId("file", id),
        uuids([r.pending_file_id]),
        fromPublicId("file", id),
        fromPublicId("staff", staffId),
      ],
    );
    // `left_at` cleared: iam has just said this person holds a staff role here.
    await reschedule(em, a.tenantID);
    return {
      before: statusOf(r).status,
      replaced: r.pending_file_id !== null,
      path: await rootPath(em),
    };
  });
  if (!out) return staffId;
  await flushDoomed(a.tenantID, staffId);
  await changed(a.tenantID, out.path, staffId);
  await recordAudit(a, a.tenantID, {
    action: "staff_photo.submitted",
    scopePath: out.path,
    target: { type: "staff", id: staffId, label: await callerName(a) },
    changes: [
      { field: "status", before: out.before, after: "pending", class: "public" },
      { field: "replacedWaiting", after: out.replaced, class: "public" },
    ],
    idempotencyKey,
  });
  // ACA-1470: the reviewers (never the person who added it) hear a photo waits.
  await noticePhotoWaiting(a.tenantID, {
    staffId,
    fileId: id,
    addedBy: a.userID,
    rootPath: out.path,
  });
  return staffId;
}

async function withdraw(a: Caller, idempotencyKey: string) {
  const out = await withTenant(await getOrm(), a, async (em) => {
    const staffId = await ownStaffId(em, a);
    const r = staffId ? await rowOf(em, staffId, true) : null;
    if (!staffId || !r?.pending_file_id) return null;
    await em.execute(
      `UPDATE staff_official_photos
          SET pending_file_id = NULL, submitted_at = NULL,
              doomed_file_ids = doomed_file_ids || ?::uuid[],
              version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      [uuids([r.pending_file_id]), fromPublicId("staff", staffId)],
    );
    await reschedule(em, a.tenantID);
    return {
      staffId,
      after: statusOf({ ...r, pending_file_id: null }).status,
      path: await rootPath(em),
    };
  });
  if (!out) return;
  await flushDoomed(a.tenantID, out.staffId);
  await changed(a.tenantID, out.path, out.staffId);
  await sweepFilesNow(a.tenantID);
  await recordAudit(a, a.tenantID, {
    action: "staff_photo.withdrawn",
    scopePath: out.path,
    target: { type: "staff", id: out.staffId, label: await callerName(a) },
    changes: [{ field: "status", before: "pending", after: out.after, class: "public" }],
    idempotencyKey,
  });
}

/**
 * `DELETE /tenancy/staff/me/photo` — the caller removes their own approved official photo here, at
 * any time and with no reviewer step (CTO decision on SP-8, 2026-11-26, the more protective
 * choice). The approved file is deleted at once and everyone sees the person's character again. A
 * photo still waiting for approval stays waiting (withdraw it with `PUT … { fileId: null }`); a new
 * photo is reviewed as before. No staff role is needed: someone who has left can delete theirs
 * before the 30-day purge. Nothing to remove answers the photo as it is. Audited
 * `staff_photo.removed` with `byOwner`, ids and status words only (no name, never a file id).
 * The answer is always the caller's photo as it is now, a retry included.
 */
export const removeMyStaffPhoto = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/tenancy/staff/me/photo" },
  async (req: Idem): Promise<MyStaffPhotoWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `removeMyStaffPhoto:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          await removeOwnApproved(a, req.idempotencyKey);
          return { done: true };
        },
      );
      return myView(a);
    }),
);

async function removeOwnApproved(a: Caller, idempotencyKey: string) {
  const out = await withTenant(await getOrm(), a, async (em) => {
    const staffId = await ownStaffId(em, a);
    const r = staffId ? await rowOf(em, staffId, true) : null;
    if (!staffId || !r?.approved_file_id) return null;
    // Exactly the approved file this row holds now, captured under its lock.
    await em.execute(
      `UPDATE staff_official_photos
          SET approved_file_id = NULL, approved_at = NULL, approved_by = NULL,
              doomed_file_ids = doomed_file_ids || ?::uuid[],
              version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      [uuids([r.approved_file_id]), fromPublicId("staff", staffId)],
    );
    await reschedule(em, a.tenantID);
    return {
      staffId,
      before: statusOf(r).status,
      after: statusOf({ ...r, approved_file_id: null }).status,
      path: await rootPath(em),
    };
  });
  if (!out) return;
  await raceAt("remove:after-commit", a.tenantID);
  await flushDoomed(a.tenantID, out.staffId);
  await changed(a.tenantID, out.path, out.staffId);
  await sweepFilesNow(a.tenantID);
  await recordAudit(a, a.tenantID, {
    action: "staff_photo.removed",
    scopePath: out.path,
    // Ids only (SP-8): the staff record, never the person's name or the file.
    target: { type: "staff", id: out.staffId },
    changes: [
      { field: "status", before: out.before, after: out.after, class: "public" },
      { field: "byOwner", after: true, class: "public" },
    ],
    idempotencyKey,
  });
}

// --- endpoints: reviewers --------------------------------------------------------------------------

/**
 * `GET /tenancy/staff/photos?status=needed|pending|approved|all` (default `needed`) — the review
 * queue with counts (`staff.photos.review`). Waiting photos first, then by name; active staff
 * records with a login only; each row carries the person's drawn avatar for the fallback. Photos
 * are 5-minute links to the derived copies (signed in batches, so every row gets its picture).
 */
export const staffPhotoQueue = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/staff/photos" },
  async (req: { status?: Query<"status"> }): Promise<StaffPhotoQueueWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      needReviewer(a);
      const filter = (req.status ?? "needed") as StaffPhotoQueueFilter;
      if (!FILTERS.includes(filter))
        throw coded.invalidArgument(
          "tenancy_invalid_argument",
          "status is needed, pending, approved or all",
        );
      const { x, rows } = await withTenant(await getOrm(), a, async (em) => ({
        x: await loadAcademy(em, a.tenantID),
        rows: await allRows(em),
      }));
      const [mode, out] = await Promise.all([modeOf(a.tenantID), queueRows(x, rows, filter)]);
      return { mode, ...out };
    }),
);

/**
 * `POST /tenancy/staff/:staffId/photo/review` — approve or reject the waiting photo
 * (`staff.photos.review`). `pendingFileId` is the waiting file the reviewer saw: a newer one is
 * `failed_precondition` (`tenancy_staff_photo_changed`). Approving one's own photo is refused
 * unless the caller is the academy's only reviewer (then audited `selfApproved`). A photo still
 * being checked can't be approved yet. Rejecting needs a reason and deletes the waiting file.
 * The answer is the row as it is now (a retry included).
 */
export const reviewStaffPhoto = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/staff/:staffId/photo/review",
  },
  async (
    req: Idem & {
      staffId: string;
      decision: "approve" | "reject";
      pendingFileId: string;
      reason?: string | null;
    },
  ): Promise<StaffPhotoRowWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      needReviewer(a);
      fromPublicId("staff", req.staffId);
      fromPublicId("file", req.pendingFileId);
      if (req.decision !== "approve" && req.decision !== "reject")
        throw coded.invalidArgument("tenancy_invalid_argument", "decision is approve or reject");
      let rejectReason: string | null = null;
      if (req.decision === "reject") {
        const checked = checkRejectReason(req.reason);
        if (!checked.ok)
          throw coded.invalidArgument("tenancy_staff_photo_reason_needed", checked.error);
        rejectReason = checked.reason;
      }
      const { staffId } = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `reviewStaffPhoto:${a.userID}`,
          key: req.idempotencyKey,
        },
        () => decide(a, req, rejectReason),
      );
      return oneRow(a, staffId);
    }),
);

async function decide(
  a: Caller,
  req: Idem & { staffId: string; decision: "approve" | "reject"; pendingFileId: string },
  rejectReason: string | null,
): Promise<{ staffId: string }> {
  const orm = await getOrm();
  const { s, path } = await withTenant(orm, a, async (em) => {
    const x = await loadAcademy(em, a.tenantID);
    const member = activeStaff(x, req.staffId);
    // The optimistic check first (re-checked under the row lock below).
    stillWaiting(await rowOf(em, member.staffId), req.pendingFileId);
    return { s: member, path: x.root.path };
  });
  const selfApproved = req.decision === "approve" && s.userId === a.userID;
  if (selfApproved && !(await soleReviewer(a))) throw notOwnReview();
  if (req.decision === "approve") {
    const ready = await sign([{ fileId: req.pendingFileId, ownerId: s.staffId }], "256");
    if (!ready.has(req.pendingFileId))
      throw coded.failedPrecondition(
        "tenancy_staff_photo_still_checking",
        "This photo is still being checked; try again in a minute",
      );
  }
  const out = await withTenant(orm, a, async (em) => {
    const r = stillWaiting(await rowOf(em, s.staffId, true), req.pendingFileId);
    // Approve: the previous approved file goes. Reject: the waiting one goes.
    const doomed =
      req.decision === "approve"
        ? [r.approved_file_id !== r.pending_file_id ? r.approved_file_id : null]
        : [r.pending_file_id];
    if (req.decision === "approve")
      await em.execute(
        `UPDATE staff_official_photos
            SET approved_file_id = pending_file_id, approved_at = now(), approved_by = ?::uuid,
                pending_file_id = NULL, submitted_at = NULL, rejected_reason = NULL,
                rejected_at = NULL, rejected_by = NULL,
                doomed_file_ids = doomed_file_ids || ?::uuid[],
                version = version + 1, updated_at = now()
          WHERE staff_id = ?::uuid`,
        [fromPublicId("user", a.userID), uuids(doomed), fromPublicId("staff", s.staffId)],
      );
    else
      await em.execute(
        `UPDATE staff_official_photos
            SET pending_file_id = NULL, submitted_at = NULL, rejected_reason = ?,
                rejected_at = now(), rejected_by = ?::uuid,
                doomed_file_ids = doomed_file_ids || ?::uuid[],
                version = version + 1, updated_at = now()
          WHERE staff_id = ?::uuid`,
        [
          rejectReason,
          fromPublicId("user", a.userID),
          uuids(doomed),
          fromPublicId("staff", s.staffId),
        ],
      );
    await reschedule(em, a.tenantID);
    return { hadApproved: !!r.approved_file_id && !r.left_at };
  });
  await flushDoomed(a.tenantID, s.staffId);
  await changed(a.tenantID, path, s.staffId);
  await sweepFilesNow(a.tenantID);
  await recordAudit(a, a.tenantID, {
    action: req.decision === "approve" ? "staff_photo.approved" : "staff_photo.rejected",
    scopePath: path,
    target: { type: "staff", id: s.staffId, label: s.name },
    changes: [
      {
        field: "status",
        before: "pending",
        after: req.decision === "approve" ? "approved" : out.hadApproved ? "approved" : "rejected",
        class: "public",
      },
      ...(req.decision === "approve"
        ? [
            { field: "replacedApproved", after: out.hadApproved, class: "public" as const },
            { field: "selfApproved", after: selfApproved, class: "public" as const },
          ]
        : []),
    ],
    reason: rejectReason,
    idempotencyKey: req.idempotencyKey,
  });
  // ACA-1470: the staff member hears the outcome (the reason stays on their own profile).
  await noticePhotoDecided(a.tenantID, {
    staffId: s.staffId,
    fileId: req.pendingFileId,
    ownerUserId: s.userId ?? null,
    decidedBy: a.userID,
    outcome: req.decision === "approve" ? "approved" : "rejected",
  });
  return { staffId: s.staffId };
}

/**
 * `PUT /tenancy/staff/:staffId/photo` (`staff.photos.review`) — `null` removes the staff member's
 * official photo (approved and waiting files deleted, audited `staff_photo.removed`). A `fileId`
 * (an image the caller uploaded with purpose `staff_official_photo`, scanned and ready, not
 * already another staff member's) adds a photo on their behalf: it becomes the approved photo at
 * once, replacing any approved or waiting one, audited `staff_photo.approved` with
 * `addedByReviewer`. Only for someone who holds a staff role here now
 * (`tenancy_staff_photo_not_staff` otherwise: a leaver, a guardian-only login). One's own photo
 * this way follows the self-approval rule. The answer keeps its old shape; `photoFileId` is always
 * null (no file id leaves tenancy). Replaces the retired admin-set `profile_photo` (2026-11-14).
 */
export const setStaffPhoto = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/staff/:staffId/photo",
  },
  async (
    req: Idem & { staffId: string; fileId: string | null },
  ): Promise<{ staffId: string; photoFileId: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      needReviewer(a);
      fromPublicId("staff", req.staffId);
      if (req.fileId !== null) fromPublicId("file", req.fileId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `setStaffPhoto:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { s, path } = await withTenant(orm, a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            return { s: activeStaff(x, req.staffId), path: x.root.path };
          });
          if (req.fileId === null) await removeAll(a, s.staffId, s.name, path, req.idempotencyKey);
          else await addForStaff(a, s, req.fileId, path, req.idempotencyKey);
          return { staffId: s.staffId, photoFileId: null };
        },
      );
    }),
);

async function removeAll(a: Caller, staffId: string, name: string, path: string, key: string) {
  const r = await withTenant(await getOrm(), a, async (em) => {
    const row = await rowOf(em, staffId, true);
    if (!row || (!row.approved_file_id && !row.pending_file_id)) return null;
    // Exactly the files this row holds now, captured under its lock: never a replacement that
    // lands after this transaction.
    await em.execute(
      `UPDATE staff_official_photos
          SET approved_file_id = NULL, approved_at = NULL, approved_by = NULL,
              pending_file_id = NULL, submitted_at = NULL,
              doomed_file_ids = doomed_file_ids || ?::uuid[],
              version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      [uuids([row.approved_file_id, row.pending_file_id]), fromPublicId("staff", staffId)],
    );
    await reschedule(em, a.tenantID);
    return row;
  });
  if (!r) return;
  await raceAt("remove:after-commit", a.tenantID);
  await flushDoomed(a.tenantID, staffId);
  await changed(a.tenantID, path, staffId);
  await sweepFilesNow(a.tenantID);
  await recordAudit(a, a.tenantID, {
    action: "staff_photo.removed",
    scopePath: path,
    target: { type: "staff", id: staffId, label: name },
    changes: [{ field: "status", before: statusOf(r).status, after: "missing", class: "public" }],
    idempotencyKey: key,
  });
}

async function addForStaff(
  a: Caller,
  s: Academy["staff"][number],
  id: string,
  path: string,
  key: string,
) {
  if (!s.userId)
    throw coded.failedPrecondition(
      "tenancy_failed_precondition",
      "This staff member has no login yet; add their photo once they have joined",
    );
  // Only for someone who holds a staff role here now: never a leaver or a guardian-only login.
  if (!(await staffNow([s.userId])).has(s.userId)) throw notStaff();
  // Never for an erased account (SP-3): iam may still list its roles, and inside the erasure
  // window (its files not deleted yet) the past-due row must stay the erasure's, not start over.
  if (await isErased(s.userId)) throw notStaff();
  const selfApproved = s.userId === a.userID;
  if (selfApproved && !(await soleReviewer(a))) throw notOwnReview();
  await checkOwnUpload(a, id);
  await notUsedElsewhere(id, s.staffId);
  const orm = await getOrm();
  const current = await withTenant(orm, a, (em) => rowOf(em, s.staffId));
  if (current && fileId(current.approved_file_id) === id && !current.left_at) return;
  await clearIfDue(a.tenantID, s.staffId);
  await withTenant(orm, a, (em) => ensureRow(em, a.tenantID, s.staffId, s.userId!));
  await files.attachFiles({ fileIds: [id], ownerId: s.staffId, readers: [] });
  // Approved at once, so it must be checked and its copies made: never an unready photo.
  if (!(await sign([{ fileId: id, ownerId: s.staffId }], "256")).has(id))
    throw coded.failedPrecondition(
      "tenancy_staff_photo_still_checking",
      "This photo is still being checked; try again in a minute",
    );
  const newUuid = fromPublicId("file", id);
  const out = await withTenant(orm, a, async (em) => {
    const r = await rowForWrite(em, s.staffId);
    // `left_at` cleared: iam has just said this person holds a staff role here (a verified return).
    await em.execute(
      `UPDATE staff_official_photos
          SET approved_file_id = ?::uuid, approved_at = now(), approved_by = ?::uuid,
              pending_file_id = NULL, submitted_at = NULL, rejected_reason = NULL, rejected_at = NULL,
              rejected_by = NULL, left_at = NULL,
              doomed_file_ids = array_remove(doomed_file_ids || ?::uuid[], ?::uuid),
              version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      // The new file leaves the cleanup list: it may be one whose deletion failed earlier.
      [
        newUuid,
        fromPublicId("user", a.userID),
        uuids([r.approved_file_id, r.pending_file_id].filter((f) => f !== newUuid)),
        newUuid,
        fromPublicId("staff", s.staffId),
      ],
    );
    await reschedule(em, a.tenantID);
    return {
      before: statusOf(r).status,
      hadApproved: !!r.approved_file_id && !r.left_at,
    };
  });
  await flushDoomed(a.tenantID, s.staffId);
  await changed(a.tenantID, path, s.staffId);
  await sweepFilesNow(a.tenantID);
  await recordAudit(a, a.tenantID, {
    action: "staff_photo.approved",
    scopePath: path,
    target: { type: "staff", id: s.staffId, label: s.name },
    changes: [
      { field: "status", before: out.before, after: "approved", class: "public" },
      { field: "addedByReviewer", after: true, class: "public" },
      { field: "replacedApproved", after: out.hadApproved, class: "public" },
      { field: "selfApproved", after: selfApproved, class: "public" },
    ],
    idempotencyKey: key,
  });
  // ACA-1470: a photo set by a reviewer is approved at once (nothing waits for the other
  // reviewers); the staff member hears that their photo was added and approved.
  await noticePhotoDecided(a.tenantID, {
    staffId: s.staffId,
    fileId: id,
    ownerUserId: s.userId,
    decidedBy: a.userID,
    outcome: "approved",
  });
}

// --- endpoint: links for avatars -------------------------------------------------------------------

/** 5-minute signed links: no browser or shared cache keeps the answer. */
const NO_STORE = "private, no-store";

/**
 * `GET /tenancy/staff/photos/links?userIds=…&size=` — 5-minute links to the approved official
 * photos of these users in the caller's academy (any member: staff, guardian, athlete). Only
 * active staff records
 * whose person still holds a staff role here; anyone else is left out (no existence leak). At most
 * 200 ids (more are cut); invalid ids are dropped. `size` "256" (default) or "1024" (heroes).
 * While the academy asks for the staff notice line (ACA-683, `staff.photo.requireAcknowledgement`),
 * a caller who is not staff here (a guardian, an athlete) gets no link for a person who has not
 * acknowledged it, so their initials show; staff and the person themself are unchanged
 * (staff-photo-notice-gate.ts; an unknown state is initials).
 * A GET because it writes nothing: it keeps working while the academy is read-only (a lapsed
 * plan), so pickup and roll-call screens still show who is who. `Cache-Control: private,
 * no-store`: the links are signed for one viewer for 5 minutes.
 */
export const staffPhotoLinks = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/tenancy/staff/photos/links",
  },
  async (req: {
    userIds: Query<string[]>;
    size?: Query<string>;
  }): Promise<{ links: StaffPhotoLinkWire[]; cacheControl: Header<"Cache-Control"> }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("staff", a.tenantID);
      const size: Size = req.size === "1024" ? "1024" : "256";
      const ids = [
        ...new Set(
          (req.userIds ?? [])
            .map((u) => (typeof u === "string" ? tryFromPublicId("user", u) : null))
            .filter((u): u is string => !!u),
        ),
      ].slice(0, MAX_LINK_USER_IDS);
      if (!ids.length) return { links: [], cacheControl: NO_STORE };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ staff_id: string; user_id: string; approved_file_id: string }[]>(
          `SELECT p.staff_id::text, p.user_id::text, p.approved_file_id::text
             FROM staff_official_photos p
             JOIN structure_staff s ON s.tenant_id = p.tenant_id AND s.staff_id = p.staff_id
            WHERE p.user_id = ANY(?::uuid[]) AND p.approved_file_id IS NOT NULL
              AND p.left_at IS NULL AND s.profile->>'status' = 'active'`,
          [uuids(ids)],
        ),
      );
      const found = rows.map((r) => ({
        fileId: toPublicId("file", r.approved_file_id),
        ownerId: toPublicId("staff", r.staff_id),
        userId: toPublicId("user", r.user_id),
      }));
      // ACA-683: a family or athlete gets initials (the photo left out) until its person has
      // acknowledged the notice line; staff and the person themself as before. Fails safe.
      const initialsOnly = await initialsOnlyOwners(
        found.map((i) => i.userId),
        { userId: a.userID, grants: a.grants },
        staffPhotoNoticeReaders(a.tenantID, () => isStaffNow(a)),
      );
      const items = found.filter((i) => !initialsOnly.has(i.userId));
      const links = await sign(
        items.map(({ fileId: f, ownerId }) => ({ fileId: f, ownerId })),
        size,
      );
      return {
        links: items.flatMap((i) => {
          const l = links.get(i.fileId);
          return l ? [{ userId: i.userId, staffId: i.ownerId, ...l }] : [];
        }),
        cacheControl: NO_STORE,
      };
    }),
);

// --- internal: the vetting gate --------------------------------------------------------------------

/**
 * Internal (safety `staffClearance`): the academy's `staff.officialPhoto.missing` mode and which of
 * these staff records have no approved photo today (a leaver's counts as none).
 */
export const staffPhotoClearance = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/tenancy/staff-photo-clearance",
  },
  async (req: {
    staffIds: string[];
  }): Promise<{ mode: StaffPhotoMode; missingStaffIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.staffIds)];
      const staffUuids = ids
        .map((id) => tryFromPublicId("staff", id))
        .filter((u): u is string => !!u);
      const approved = staffUuids.length
        ? await withTenant(await getOrm(), a, (em) =>
            em.execute<{ staff_id: string }[]>(
              `SELECT staff_id::text FROM staff_official_photos
                WHERE staff_id = ANY(?::uuid[]) AND approved_file_id IS NOT NULL AND left_at IS NULL`,
              [uuids(staffUuids)],
            ),
          )
        : [];
      const ok = new Set(approved.map((r) => toPublicId("staff", r.staff_id)));
      return {
        mode: await modeOf(a.tenantID),
        missingStaffIds: ids.filter((id) => !ok.has(id)),
      };
    }),
);

// --- leavers, erasure and the purge ----------------------------------------------------------------

/**
 * Bring `left_at` in line with iam for these users (public ids) in one academy: set for anyone
 * who holds no staff role now, cleared for anyone who does again within the 30 days (after that
 * the row is the purge's; an erased account's rows are marked due at once, so they never come
 * back; a row a purge has leased stays as it is, the sweep's reconciliation catches up). Each
 * changed staff record
 * publishes `record-changed`, so open screens drop (or show again) the photo.
 */
async function applyMembership(
  tenantId: string,
  userIds: readonly string[],
  staff: ReadonlySet<string>,
): Promise<{ left: number; back: number }> {
  // Only people iam says hold no staff role here now are taken down (`byStanding`): a current
  // member, whose leaving date is in the future or who has none, is never in `gone` (ACA-2935 r2).
  const split = byStanding(userIds, staff);
  const stay = split.stay.map((u) => fromPublicId("user", u));
  const gone = split.gone.map((u) => fromPublicId("user", u));
  const out = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const back = stay.length
      ? await em.execute<{ staff_id: string }[]>(
          `UPDATE staff_official_photos SET left_at = NULL, version = version + 1, updated_at = now()
            WHERE user_id = ANY(?::uuid[]) AND left_at IS NOT NULL
              AND left_at > now() - make_interval(days => ?) AND NOT ${LEASED}
          RETURNING staff_id::text`,
          [uuids(stay), STAFF_PHOTO_PURGE_DAYS],
        )
      : [];
    const left = gone.length
      ? await em.execute<{ staff_id: string }[]>(
          `UPDATE staff_official_photos SET left_at = now(), version = version + 1, updated_at = now()
            WHERE user_id = ANY(?::uuid[]) AND left_at IS NULL RETURNING staff_id::text`,
          [uuids(gone)],
        )
      : [];
    if (!back.length && !left.length) return { back, left, path: "" };
    await reschedule(em, tenantId);
    return { back, left, path: await rootPath(em) };
  });
  for (const r of [...out.back, ...out.left])
    await changed(tenantId, out.path, toPublicId("staff", r.staff_id));
  // One sweep for the whole batch: leavers' library copies are held at once, a return's restored.
  if (out.back.length || out.left.length) await sweepFilesNow(tenantId);
  return { left: out.left.length, back: out.back.length };
}

/**
 * Handler of `tenancy-staff-photo-leavers` (exported for tests, which call it directly; `encore
 * test` also delivers the event to the subscription, asynchronously, so the outcome is the same
 * whichever runs first: it reads iam's answer now). A grant change that leaves the person with no staff role here (iam's answer: custom
 * roles count, dates apply) stops their photo at once (`left_at`) and plans its deletion; a staff
 * role again clears `left_at` (no new approval). Only people with a photo row here cost an iam
 * call. Grants that expire or start without an event, and an event that was lost, are caught by
 * the leaver check within 15 minutes (`checkStaffPhotoLeavers`, ACA-2935).
 */
export async function onStaffPhotoGrantChanged(
  msg: GrantChangedV1,
): Promise<{ left: number; back: number }> {
  if (msg.version !== 1) return { left: 0, back: 0 };
  const userUuid = tryFromPublicId("user", msg.userId);
  if (!userUuid) return { left: 0, back: 0 };
  const rows = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM staff_official_photos WHERE user_id = ?::uuid`,
      [userUuid],
    ),
  );
  if (!rows[0]?.n) return { left: 0, back: 0 };
  // The person's standing now, from iam (a redelivery or a late message reads the same answer).
  const staff = await staffNow([msg.userId], system(msg.tenantId));
  return applyMembership(msg.tenantId, [msg.userId], staff);
}

export const _staffPhotoLeavers = new Subscription(grantChanged, "tenancy-staff-photo-leavers", {
  handler: async (m) => {
    await onStaffPhotoGrantChanged(m);
  },
});

/**
 * Reconcile one academy's photo rows: first any row of an erased account that is not due yet (one
 * a write made after the erasure visited this academy) is marked due now, so this sweep deletes it
 * and any file attached to it; then the rest with iam (grants that expired or started, lost events).
 */
async function reconcile(
  tenantId: string,
): Promise<{ erased: number; left: number; back: number }> {
  const { users, erased } = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const marked = await em.execute<{ staff_id: string }[]>(
      `UPDATE staff_official_photos
            SET left_at = now() - make_interval(days => ?), version = version + 1, updated_at = now()
          WHERE ${ERASED}
            AND (left_at IS NULL OR left_at > now() - make_interval(days => ?))
        RETURNING staff_id::text`,
      [STAFF_PHOTO_PURGE_DAYS, STAFF_PHOTO_PURGE_DAYS],
    );
    if (marked.length) await reschedule(em, tenantId);
    const all = await em.execute<{ user_id: string }[]>(
      `SELECT DISTINCT user_id::text AS user_id FROM staff_official_photos`,
    );
    return { users: all, erased: marked.length };
  });
  const ids = users.map((u) => toPublicId("user", u.user_id));
  const r = ids.length
    ? await applyMembership(tenantId, ids, await staffNow(ids, system(tenantId)))
    : { left: 0, back: 0 };
  // ACA-2929: a photo still shown for someone who holds no staff role here (an event that never
  // arrived, a grant that ended) or for an erased account is drift: it is taken down above, and Ops
  // is told, with counts only (never a person, a staff record or a file).
  if (r.left > 0 || erased > 0)
    await recordSystemAudit(tenantId, SYSTEM, staffPhotoLeaverRepairAudit(r.left, erased));
  return { erased, left: r.left, back: r.back };
}

/** Every academy's public id (the tenant registry, ids only), to visit each under its RLS. */
async function allTenantIds(): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    // guard-queries: global the tenant registry (ids only) to visit each academy under its RLS.
    em.execute<{ id: string }[]>(`SELECT id::text FROM tenants`),
  );
  return rows.map((t) => toPublicId("tenant", t.id));
}

/**
 * Reconcile these academies in full (`reconcile`), one at a time; a failure in one is counted,
 * never stops the rest. The leaver check's fallback runs this too, so its log carries no academy
 * id and no error text (CTO, ACA-2935 r2: counts only); callers report the `failed` count.
 */
async function reconcileAcademies(
  tenantIds: readonly string[],
): Promise<{ academies: number; erased: number; left: number; back: number; failed: number }> {
  const out = { academies: 0, erased: 0, left: 0, back: 0, failed: 0 };
  for (const tenantId of tenantIds) {
    try {
      const r = await reconcile(tenantId);
      out.academies++;
      out.erased += r.erased;
      out.left += r.left;
      out.back += r.back;
    } catch {
      out.failed++;
      error("staff photo reconciliation failed for an academy; counted, retried next run");
    }
  }
  return out;
}

/**
 * The Ops alert (`consistency.staff_photo_leavers_repaired` → #acx-alerts-prod) for a
 * reconciliation that took photos down (pure; exported for tests). Counts only.
 *
 * @param left - photos of people who no longer hold a staff role, taken down now.
 * @param erased - photos of erased accounts marked for deletion now.
 */
export function staffPhotoLeaverRepairAudit(left: number, erased: number) {
  return {
    action: "consistency.staff_photo_leavers_repaired",
    scopePath: "",
    target: { type: "consistency_check", id: "tenancy-staff-photo-leavers", label: null },
    changes: [
      { field: "left", after: left, class: "internal" as const },
      { field: "removed", after: erased, class: "internal" as const },
    ],
    reason: "Staff photos were still shown for people who left or whose account was erased",
  };
}

// --- the leaver check (ACA-2935) --------------------------------------------------------------------

/** The leaver check's cache key (one watermark for the whole check). */
const LEAVER_CHECK = "leaver-check";

/** The end of the last good run's window (ISO), or null (never ran, evicted, cache down). */
async function leaverWatermark(): Promise<string | null> {
  try {
    return (await staffPhotoLeaverWatermark.get({ job: LEAVER_CHECK }))?.at ?? null;
  } catch {
    // No error text: the run's log is counts only (ACA-2935 r2).
    warn("staff photo leaver check: watermark unreadable, reading the fallback window");
    return null;
  }
}

/** Keep the watermark; a failed write only makes the next run read a longer window. */
async function keepLeaverWatermark(at: string): Promise<void> {
  try {
    await staffPhotoLeaverWatermark.set({ job: LEAVER_CHECK }, { at });
  } catch {
    warn("staff photo leaver check: watermark not kept");
  }
}

/**
 * One academy's part of the leaver check: of these people (public user ids), those with a photo
 * row here are brought in line with iam's answer now (`applyMembership`: a leaver's photo stops
 * showing, on the academy website too; someone staff again within 30 days gets it back). A leaver
 * found still shown raises the Ops alert (`consistency.staff_photo_leavers_repaired`, counts only).
 * Idempotent: a second run finds nothing to change and raises nothing.
 */
async function checkLeaversIn(
  tenantId: string,
  userIds: readonly string[],
): Promise<{ left: number; back: number }> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ user_id: string }[]>(
      `SELECT DISTINCT user_id::text AS user_id FROM staff_official_photos
        WHERE user_id = ANY(?::uuid[])`,
      [uuids(userIds.map((u) => tryFromPublicId("user", u)))],
    ),
  );
  if (!rows.length) return { left: 0, back: 0 };
  const ids = rows.map((r) => toPublicId("user", r.user_id));
  const r = await applyMembership(tenantId, ids, await staffNow(ids, system(tenantId)));
  // No log here: the run logs its counts once (`leaverCheckLog`); the alert carries counts only.
  if (r.left > 0) await recordSystemAudit(tenantId, SYSTEM, staffPhotoLeaverRepairAudit(r.left, 0));
  return r;
}

/** What one run of the leaver check did (counts only; the shape of `LeaverCheckCounts`). */
export interface StaffPhotoLeaverCheckWire {
  /** Academies checked. */
  academies: number;
  /** Photos taken down because the person holds no staff role there now. */
  left: number;
  /** Photos shown again because the person is staff there again (within 30 days). */
  back: number;
  /** Academies whose check failed (the watermark then stays, and the next run reads again). */
  failed: number;
  /** Whether iam had more changes than one answer holds, so every academy was reconciled in full. */
  full: boolean;
}

/**
 * The leaver check (cron `tenancy-staff-photo-leaver-check`, every 15 minutes; ACA-2935). Reads
 * only the people whose role grants changed since the last good run (`iam.staffStandingChanges`
 * over `(watermark, now - lag]`, `staff-photo-leaver-window.ts`), and of those only the ones with
 * a photo row cost an `activeStaff` call. A leaver whose `grant-changed` event was lost, or whose
 * grant ended by its date, is taken down within one run. When iam has more changes than one answer
 * holds (a bulk import), every academy is reconciled in full instead. The watermark moves only when
 * every academy was checked. Each run that reads a window logs one line of counts
 * (`leaverCheckLog`), never a name or an id. Exported for tests: `since` replaces the watermark (and
 * none is kept), `tenantIds` narrows the academies.
 */
export async function checkStaffPhotoLeavers(
  now = new Date(),
  o: { since?: Date; tenantIds?: string[] } = {},
): Promise<StaffPhotoLeaverCheckWire> {
  const out: StaffPhotoLeaverCheckWire = { academies: 0, left: 0, back: 0, failed: 0, full: false };
  const testRun = o.since !== undefined;
  const w = leaverWindow(now, testRun ? o.since!.toISOString() : await leaverWatermark());
  if (!w) return out;
  const { changes, truncated } = await iam.staffStandingChanges({
    since: w.since.toISOString(),
    until: w.until.toISOString(),
  });
  if (truncated) {
    out.full = true;
    const r = await reconcileAcademies(o.tenantIds ?? (await allTenantIds()));
    Object.assign(out, {
      academies: r.academies,
      left: r.left + r.erased,
      back: r.back,
      failed: r.failed,
    });
  } else {
    for (const [tenantId, userIds] of changesByAcademy(changes, o.tenantIds)) {
      try {
        const r = await checkLeaversIn(tenantId, userIds);
        out.academies++;
        out.left += r.left;
        out.back += r.back;
      } catch {
        // Counted, never named: the run's log carries the count (ACA-2935 r2).
        out.failed++;
      }
    }
  }
  const next = testRun ? null : nextWatermark(w, out.failed);
  if (next) await keepLeaverWatermark(next);
  // One line per run, counts only: never a name or an id (CTO, ACA-2935 r2).
  const line = "staff photo leaver check ran";
  if (out.left > 0 || out.failed > 0) warn(line, leaverCheckLog(out));
  else logInfo(line, leaverCheckLog(out));
  return out;
}

/** Internal (cron `tenancy-staff-photo-leaver-check`): the leaver check. */
export const staffPhotoLeaverCheck = api(
  { expose: false, method: "POST", path: "/internal/tenancy/staff-photos/leaver-check" },
  async (): Promise<StaffPhotoLeaverCheckWire> => guard(() => checkStaffPhotoLeavers()),
);

/**
 * Take the files off rows matching `cond` under their lock: approved and waiting files move to
 * `doomed_file_ids`; `erase` also marks the row due for the purge now. Returns the rows as they
 * were. The purge's `cond` re-checks `left_at` inside the lock, so a member who came back first
 * keeps their photo.
 */
async function claim(
  em: EntityManager,
  cond: string,
  params: unknown[],
  erase: boolean,
): Promise<PhotoRow[]> {
  return em.execute<PhotoRow[]>(
    `WITH old AS (SELECT * FROM staff_official_photos WHERE ${cond} FOR UPDATE)
     UPDATE staff_official_photos p
        SET doomed_file_ids = p.doomed_file_ids
              || array_remove(ARRAY[p.approved_file_id, p.pending_file_id], NULL),
            approved_file_id = NULL, approved_at = NULL, approved_by = NULL,
            pending_file_id = NULL, submitted_at = NULL,
            ${erase ? "left_at = now() - make_interval(days => ?)," : ""}
            version = p.version + 1, updated_at = now()
       FROM old
      WHERE p.tenant_id = old.tenant_id AND p.staff_id = old.staff_id
     RETURNING old.staff_id::text AS staff_id, old.user_id::text AS user_id,
               old.approved_file_id::text AS approved_file_id, old.approved_at,
               old.pending_file_id::text AS pending_file_id, old.submitted_at,
               old.rejected_reason, old.rejected_at, old.left_at`,
    erase ? [...params, STAFF_PHOTO_PURGE_DAYS] : params,
  );
}

/** Audit each claimed row that lost a photo (system actor; status words only). */
async function auditClaimed(
  tenantId: string,
  path: string,
  rows: PhotoRow[],
  reason: string,
  dedupe: string,
) {
  let any = false;
  for (const r of rows) {
    if (!r.approved_file_id && !r.pending_file_id) continue;
    any = true;
    const staffId = toPublicId("staff", r.staff_id);
    await changed(tenantId, path, staffId);
    await recordSystemAudit(tenantId, SYSTEM, {
      action: "staff_photo.removed",
      scopePath: path,
      target: { type: "staff", id: staffId, label: null },
      changes: [{ field: "status", before: statusOf(r).status, after: "missing", class: "public" }],
      reason,
      dedupeKey: `staff_photo.removed:${dedupe}:${staffId}`,
    });
  }
  // One sweep for the batch (ACA-2993 item 5).
  if (any) await sweepFilesNow(tenantId);
}

/**
 * Finish a claimed row: delete its recorded files, then any other file the staff record still
 * owns, then its photo hashes in files (#8d d5), then the row itself once nothing is left on it
 * and it is still due (`cutoff`; null = the
 * database's own 30 days ago). False when a file deletion failed, or another purge is deleting this
 * row's files right now: the row stays for the next sweep.
 *
 * No connection is held while the files service works (SP-3): (1) a short transaction checks the
 * row under its lock and takes its `purge_lease`; (2) the files service deletes every file of this
 * purpose the record owns, with no transaction open; (3) a second short transaction deletes the
 * row only under that same lease, still due and empty, or gives the lease back. While the lease
 * stands a write that attached a file meanwhile is refused (`rowForWrite`), a return does not
 * clear `left_at` (`applyMembership`) and no other purge takes the row, so the row is never
 * deleted and made again while this delete-all runs, and no row points at a file it removed.
 */
async function finish(
  tenantId: string,
  staffUuid: string,
  cutoff: string | null,
  as: AuthData,
): Promise<{ ok: boolean; deleted: boolean }> {
  const staffId = toPublicId("staff", staffUuid);
  if (!(await flushDoomed(tenantId, staffId, as))) return { ok: false, deleted: false };
  const orm = await getOrm();
  const ctx = { tenantID: tenantId };
  const DUE_AND_EMPTY = `staff_id = ?::uuid AND left_at IS NOT NULL
          AND left_at <= COALESCE(?::timestamptz, now() - make_interval(days => ?))
          AND approved_file_id IS NULL AND pending_file_id IS NULL
          AND cardinality(doomed_file_ids) = 0`;
  const params = [staffUuid, cutoff, STAFF_PHOTO_PURGE_DAYS];
  // (1) Check and lease, in one short transaction.
  const lease = await withTenant(orm, ctx, async (em) => {
    const [still] = await em.execute<{ busy: boolean }[]>(
      `SELECT ${LEASED} AS busy FROM staff_official_photos WHERE ${DUE_AND_EMPTY} FOR UPDATE`,
      params,
    );
    if (!still) return { state: "none" as const };
    if (still.busy) return { state: "busy" as const };
    const [held] = await em.execute<{ lease: string }[]>(
      `UPDATE staff_official_photos SET purge_lease = clock_timestamp()
        WHERE staff_id = ?::uuid RETURNING purge_lease::text AS lease`,
      [staffUuid],
    );
    if (!held) return { state: "none" as const };
    return { state: "held" as const, lease: held.lease };
  });
  if (lease.state === "none") return { ok: true, deleted: false };
  if (lease.state === "busy") return { ok: false, deleted: false };
  await raceAt("purge:before-remove-all", tenantId);
  // (2) Then every file of this purpose the staff record still owns: one attached but never
  // recorded (a refused "still checking" add, a write refused after its attach). Once they are
  // gone, the person's photo hashes go too (ACA-683 #8d d5: personal data, deleted with the
  // person; files touches only rows whose file is gone, so a new photo keeps its rows). Whatever
  // the flag says. A failure of either keeps the row and is retried like a failed deletion.
  let removed = true;
  try {
    await files.removeOwnedFiles({ ownerId: staffId, purpose: STAFF_PHOTO_PURPOSE }, opts(as));
    await files.removeStaffPhotoHashes({ staffIds: [staffId] }, opts(as));
  } catch (e) {
    warn("staff photo: file or photo hash deletion failed; the purge sweep retries it", {
      staffId,
      reason: e instanceof Error ? e.message : String(e),
    });
    removed = false;
  }
  // (3) The row goes under our own lease, or the lease is given back.
  return withTenant(orm, ctx, async (em) => {
    const d = removed
      ? await em.execute<{ staff_id: string }[]>(
          `DELETE FROM staff_official_photos
            WHERE ${DUE_AND_EMPTY} AND purge_lease = ?::timestamptz RETURNING staff_id::text`,
          [...params, lease.lease],
        )
      : [];
    if (d.length) {
      await reschedule(em, tenantId);
      return { ok: true, deleted: true };
    }
    await em.execute(
      `UPDATE staff_official_photos SET purge_lease = NULL
        WHERE staff_id = ?::uuid AND purge_lease = ?::timestamptz`,
      [staffUuid, lease.lease],
    );
    return { ok: removed, deleted: false };
  });
}

const PURGE_REASON = `No staff role in the academy for ${STAFF_PHOTO_PURGE_DAYS} days`;

/**
 * Before a write for someone iam has just confirmed is staff: if their row is past its purge date
 * (back more than 30 days after leaving, the sweep not run yet), finish the purge for that one row
 * now — the same claim, audit and locked delete-all as the sweep — so the new photo starts on a
 * fresh row. It runs before the write attaches its own file, and every delete-all holds the row
 * lock, so it can't remove the new file. `tenancy_staff_photo_clearing` when the files service
 * couldn't delete the old files yet (the sweep keeps retrying).
 */
async function clearIfDue(tenantId: string, staffId: string) {
  const staffUuid = fromPublicId("staff", staffId);
  const { rows, path } = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const claimed = await claim(
      em,
      "staff_id = ?::uuid AND left_at IS NOT NULL AND left_at <= now() - make_interval(days => ?)",
      [staffUuid, STAFF_PHOTO_PURGE_DAYS],
      false,
    );
    return { rows: claimed, path: claimed.length ? await rootPath(em) : "" };
  });
  if (!rows.length) return;
  await auditClaimed(tenantId, path, rows, PURGE_REASON, `left:${today()}`);
  if (!(await finish(tenantId, staffUuid, null, system(tenantId))).ok)
    throw coded.failedPrecondition(
      "tenancy_staff_photo_clearing",
      "Your previous photo is still being cleared. Try again in a few hours.",
    );
}

/**
 * Handler of `tenancy-staff-photo-account-erased` (exported for tests): the erased person's
 * official photos in every academy — rows and files — are deleted. The photos stop showing at
 * once; a file the files service couldn't delete keeps its row (due for the purge now) and the
 * handler fails, so the message is redelivered and the sweep retries too. `removed` counts rows
 * really gone.
 */
export async function onStaffPhotoAccountErased(
  msg: AccountErasedV1,
): Promise<{ removed: number }> {
  if (msg.version !== 1) return { removed: 0 };
  const userUuid = tryFromPublicId("user", msg.userId);
  if (!userUuid) return { removed: 0 };
  const orm = await getOrm();
  // First, for good: no reviewer adds a photo for this account from now on (SP-3), in any academy.
  await withGlobal(orm, (em) =>
    // guard-queries: global staff_photo_erased_users holds erased user ids only.
    em.execute(
      `INSERT INTO staff_photo_erased_users (user_id) VALUES (?::uuid) ON CONFLICT DO NOTHING`,
      [userUuid],
    ),
  );
  const tenants = await withGlobal(orm, (em) =>
    // guard-queries: global the tenant registry (ids only) to visit each academy under its RLS.
    em.execute<{ id: string }[]>(`SELECT id::text FROM tenants`),
  );
  let removed = 0;
  let failed = 0;
  for (const { id } of tenants) {
    const tenantId = toPublicId("tenant", id);
    const { rows, path } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      // ACA-1473: the person's reuse consent records go with them.
      await em.execute(`DELETE FROM staff_photo_reuse_consents WHERE user_id = ?::uuid`, [
        userUuid,
      ]);
      const claimed = await claim(em, "user_id = ?::uuid", [userUuid], true);
      if (claimed.length) await reschedule(em, tenantId);
      return { rows: claimed, path: claimed.length ? await rootPath(em) : "" };
    });
    if (!rows.length) continue;
    await auditClaimed(tenantId, path, rows, "The account was erased", `erased:${msg.userId}`);
    const as = system(tenantId);
    for (const r of rows) {
      const done = await finish(tenantId, r.staff_id, null, as);
      if (done.deleted) removed++;
      if (!done.ok) failed++;
    }
  }
  if (failed)
    throw new Error(
      `staff photos of an erased account: ${failed} not deleted yet; retried by redelivery and the purge sweep`,
    );
  return { removed };
}

export const _staffPhotoAccountErased = new Subscription(
  accountErased,
  "tenancy-staff-photo-account-erased",
  {
    handler: async (m) => {
      await alertOnLastAttempt("tenancy-staff-photo-account-erased", m.userId, () =>
        onStaffPhotoAccountErased(m),
      );
    },
    // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);

/**
 * The purge sweep (cron `tenancy-staff-photo-purge`, exported with a clock for tests; `tenantIds`
 * narrows it to some academies, for tests). First every academy's photo rows are reconciled with
 * iam (grants that expired or started without an event). Then, in academies whose schedule is
 * due: files waiting to be deleted are retried, and photos of people who left 30 or more days ago
 * are claimed under their row lock (re-checked there), their files deleted, then the row.
 * `removed` counts rows really gone; `failed` rows whose files couldn't be deleted (kept, retried
 * next run).
 */
export async function sweepStaffPhotoPurge(
  now = new Date(),
  only: { tenantIds?: string[] } = {},
): Promise<{ tenants: number; removed: number; failed: number; reconciled: number }> {
  const orm = await getOrm();
  const out = { tenants: 0, removed: 0, failed: 0, reconciled: 0 };
  const r = await reconcileAcademies(only.tenantIds ?? (await allTenantIds()));
  out.reconciled = r.erased + r.left + r.back;
  // Oldest due first: an academy whose deletions keep failing is due again today, behind the rest.
  const due = await withGlobal(orm, (em) =>
    // guard-queries: global staff_photo_purge_schedule holds tenant ids + due dates only.
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text FROM staff_photo_purge_schedule
        WHERE due_on <= ?::date ${only.tenantIds ? "AND tenant_id = ANY(?::uuid[])" : ""}
        ORDER BY due_on, tenant_id
        LIMIT 100`,
      only.tenantIds
        ? [today(now), uuids(only.tenantIds.map((t) => fromPublicId("tenant", t)))]
        : [today(now)],
    ),
  );
  const cutoff = new Date(now.getTime() - STAFF_PHOTO_PURGE_DAYS * DAY_MS).toISOString();
  const reason = PURGE_REASON;
  for (const { tenant_id } of due) {
    const tenantId = toPublicId("tenant", tenant_id);
    const as = system(tenantId);
    try {
      const work = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<{ staff_id: string; leaver: boolean }[]>(
          `SELECT staff_id::text,
                  (left_at IS NOT NULL AND left_at <= ?::timestamptz) AS leaver
             FROM staff_official_photos
            WHERE (left_at IS NOT NULL AND left_at <= ?::timestamptz)
               OR cardinality(doomed_file_ids) > 0`,
          [cutoff, cutoff],
        ),
      );
      await raceAt("purge:before-claim", tenantId);
      for (const w of work) {
        if (w.leaver) {
          const { rows, path } = await withTenant(orm, { tenantID: tenantId }, async (em) => {
            const claimed = await claim(
              em,
              "staff_id = ?::uuid AND left_at IS NOT NULL AND left_at <= ?::timestamptz",
              [w.staff_id, cutoff],
              false,
            );
            return { rows: claimed, path: claimed.length ? await rootPath(em) : "" };
          });
          await auditClaimed(tenantId, path, rows, reason, `left:${today(now)}`);
        }
        const done = await finish(tenantId, w.staff_id, cutoff, as);
        if (done.deleted) out.removed++;
        if (!done.ok) out.failed++;
      }
      await withTenant(orm, { tenantID: tenantId }, (em) => reschedule(em, tenantId));
      out.tenants++;
    } catch (e) {
      error("staff photo purge failed for a tenant", {
        tenantId,
        reason: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return out;
}

/** Internal (cron): the purge sweep. */
export const staffPhotoPurgeSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/staff-photos/purge" },
  async (): Promise<{ tenants: number; removed: number; failed: number; reconciled: number }> =>
    guard(() => sweepStaffPhotoPurge()),
);

/**
 * The media library's check for staff official photos (ACA-893): platform/files lists a
 * `staff_official_photo` only while it is the staff record's APPROVED photo and the person still
 * holds a staff role here (`left_at` unset), exactly what every other read of the photo requires.
 * A waiting, rejected or replaced photo is never in the library. Internal; the tenant is named by
 * files; ids only go back.
 *
 * For a use that reaches families (`forFamilies`: Showcase's picker, renders and posts, ACA-683
 * promotion #8b) it also names the shown photos whose staff member has not acknowledged the notice
 * line while the academy asks for it (`staff.photo.requireAcknowledgement`, on by default); files
 * keeps them out of those uses. Unknown counts as not acknowledged (staff-photo-notice-gate.ts).
 */
export const staffPhotosShown = api(
  { expose: false, method: "POST", path: "/internal/tenancy/staff-photos-shown" },
  async (req: {
    tenantId: string;
    items: { fileId: string; ownerId: string }[];
    /**
     * The use reaches families (Showcase, ACA-683 promotion #8b): also answer which of the shown
     * photos wait for their staff member's acknowledgement of the notice line (`noticePending`).
     */
    forFamilies?: boolean;
  }): Promise<{
    fileIds: string[];
    /** Shown photos a family-facing use must not take yet (only when `forFamilies`). */
    noticePending: string[];
  }> =>
    guard(async () => {
      const items = req.items.slice(0, 500).flatMap((i) => {
        const staff = tryFromPublicId("staff", i.ownerId);
        const file = tryFromPublicId("file", i.fileId);
        return staff && file ? [{ fileId: i.fileId, staff, file }] : [];
      });
      if (items.length === 0) return { fileIds: [], noticePending: [] };
      const rows = await withTenant(await getOrm(), { tenantID: req.tenantId }, (em) =>
        em.execute<PhotoRow[]>(
          `SELECT ${COLS} FROM staff_official_photos WHERE staff_id = ANY(?::uuid[])`,
          [uuids(items.map((i) => i.staff))],
        ),
      );
      const approved = new Map(
        rows
          .filter((r) => !r.left_at && r.approved_file_id)
          .map((r) => [r.staff_id, { file: r.approved_file_id, userId: r.user_id }]),
      );
      const shown = items.flatMap((i) => {
        const a = approved.get(i.staff);
        return a && a.file === i.file
          ? [{ fileId: i.fileId, userId: toPublicId("user", a.userId) }]
          : [];
      });
      const noticePending = req.forFamilies
        ? await familyNoticePending(shown, staffPhotoNoticeReaders(req.tenantId))
        : [];
      return { fileIds: shown.map((i) => i.fileId), noticePending };
    }),
);
