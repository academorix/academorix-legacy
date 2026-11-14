import {
  STAFF_PHOTO_PURGE_DAYS,
  checkRejectReason,
  isStaffRole,
  staffPhotoMode,
  staffPhotoStatus,
  type StaffPhotoMode,
  type StaffPhotoStatus,
} from "@academorix/domain";
import { fromPublicId, toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { files, iam, settings } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { holdsStaffRole } from "../../lib/staff-role";
import { authAs } from "../../lib/synthetic-auth";
import { accountErased, type AccountErasedV1 } from "../identity/events";
import { grantChanged, type GrantChangedV1 } from "../iam/events";
import { recordChanged } from "../live/events";
import { recordAudit, recordSystemAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import {
  ensureOwnStaffRecord,
  loadAcademy,
  staffTitle,
  type Academy,
  type Caller,
  type Idem,
} from "./console";
import { ScopeRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Staff official photos (owner decision 2026-11-14; docs/standards/ui.md "Avatars" › "Staff
 * official photos"; plan .claude/worktrees/STAFF-PHOTOS-PLAN-2026-11-14.md).
 *
 * Every staff member of an academy has one official photo THERE (never on the account): they add
 * it themselves (`PUT /tenancy/staff/me/photo`), a holder of `staff.photos.review` approves or
 * rejects it with a reason, and only the approved one is ever shown. A reviewer may also add a
 * photo on a staff member's behalf (`PUT /tenancy/staff/:staffId/photo`): it is approved at once.
 * Nobody approves their own photo unless they are the academy's only reviewer (audited
 * `selfApproved`).
 *
 * Storage: `staff_official_photos` (RLS ENABLE + FORCE; ids, times and the rejection reason) and
 * the images as `staff_official_photo` file slots owned by the staff record. That purpose is
 * sealed from the generic download for everyone but its uploader: every read goes through this
 * file, which checks the reader and then signs the EXIF-free derived copy only (256 / 1024 px,
 * 5 minutes, `files.ownedFileUrls`), never the original and never a public URL. Read models carry
 * no file id and no URL: clients ask `POST /tenancy/staff/photos/links` with user ids.
 *
 * Leaving: when a person holds no staff role in the academy any more (`iam.grant-changed`), the
 * photo stops being signed at once (`left_at`); a staff role given again within 30 days restores
 * it with no new approval; 30 days later `tenancy-staff-photo-purge` deletes the row and files.
 * Rejected and replaced files are deleted at once. Account erasure deletes the person's photos in
 * every academy; tenant erasure deletes the table (generic) and the schedule row (global).
 *
 * No face detection, recognition or matching of any kind: a photo is only ever shown.
 * The audit records the staff id, status words, booleans and the rejection reason; never a file
 * id or the image. Each write publishes `record-changed` (ids only) so open lists refresh.
 */

export const STAFF_PHOTO_PURPOSE = "staff_official_photo";
/** Links handed out per request (one screen's avatars). */
export const MAX_LINK_USER_IDS = 200;
const SYSTEM = "Staff photos";
const DAY_MS = 86_400_000;

type Size = "256" | "1024";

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

/** Make sure a row exists for the staff record, then lock it. */
async function lockedRow(
  em: EntityManager,
  tenantId: string,
  staffId: string,
  userId: string,
): Promise<PhotoRow> {
  await em.execute(
    `INSERT INTO staff_official_photos (tenant_id, staff_id, user_id)
     VALUES (?::uuid, ?::uuid, ?::uuid) ON CONFLICT (tenant_id, staff_id) DO NOTHING`,
    [
      fromPublicId("tenant", tenantId),
      fromPublicId("staff", staffId),
      fromPublicId("user", userId),
    ],
  );
  return (await rowOf(em, staffId, true))!;
}

/** Keeps the global purge schedule at this tenant's earliest due leaver (or removes it). */
async function reschedule(em: EntityManager, tenantId: string) {
  const uuid = fromPublicId("tenant", tenantId);
  const [r] = await em.execute<{ due: string | null }[]>(
    `SELECT (min(left_at) + make_interval(days => ?))::date::text AS due
       FROM staff_official_photos WHERE left_at IS NOT NULL`,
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

// --- reads from other services ---------------------------------------------------------------------

/** The academy's `staff.officialPhoto.missing` (unknown or unreadable values read as `warn`). */
async function modeOf(tenantId: string): Promise<StaffPhotoMode> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "staff." });
  return staffPhotoMode(entries.find((e) => e.key === "staff.officialPhoto.missing")?.value);
}

/** Signed derived copies for (file, staff record) pairs: file id → link. Never the original. */
async function sign(items: { fileId: string; ownerId: string }[], size: Size, as?: AuthData) {
  if (!items.length) return new Map<string, { url: string; expiresAt: string }>();
  const { urls } = await files.ownedFileUrls(
    { items, purpose: STAFF_PHOTO_PURPOSE, variant: size },
    as ? { authData: as } : undefined,
  );
  return new Map(urls.map((u) => [u.fileId, { url: u.url, expiresAt: u.expiresAt }]));
}

/** Delete files of the staff record (all of this purpose, or `fileIds`); best effort. */
async function removeFiles(staffId: string, fileIds?: (string | null)[], as?: AuthData) {
  const ids = fileIds?.filter((f): f is string => !!f);
  if (ids && ids.length === 0) return;
  try {
    await files.removeOwnedFiles(
      { ownerId: staffId, purpose: STAFF_PHOTO_PURPOSE, ...(ids ? { fileIds: ids } : {}) },
      as ? { authData: as } : undefined,
    );
  } catch (e) {
    // The row no longer points at it, so it is never signed again; the purge / erasure sweeps
    // remove every file of the purpose the staff record still owns.
    warn("staff photo: file removal failed", { staffId, reason: String(e) });
  }
}

/** Whether the caller is the academy's only `staff.photos.review` holder (self-approval rule). */
async function soleReviewer(a: Caller): Promise<boolean> {
  const { holders } = await iam.permissionHolders({ permission: "staff.photos.review" });
  return !holders.some((h) => h.userId !== a.userID);
}

async function rootPath(em: EntityManager) {
  return (await em.findOne(ScopeRow, { parentId: null }))?.path ?? "";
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

// --- views -----------------------------------------------------------------------------------------

async function myView(a: Caller): Promise<MyStaffPhotoWire> {
  const { staffId, row } = await withTenant(await getOrm(), a, async (em) => {
    const staffId = await ownStaffId(em, a);
    return { staffId, row: staffId ? await rowOf(em, staffId) : null };
  });
  const mode = await modeOf(a.tenantID);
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
    eligible: holdsStaffRole(a.grants),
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
  const [big, small] = await Promise.all([sign(pendingItems, "1024"), sign(approvedItems, "256")]);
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

// --- endpoints: the staff member's own photo -------------------------------------------------------

/** `GET /tenancy/staff/me/photo` — the caller's own official photo in this academy. */
export const myStaffPhoto = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/staff/me/photo" },
  async (): Promise<MyStaffPhotoWire> => guard(async () => myView(tenantCaller())),
);

/**
 * `PUT /tenancy/staff/me/photo` — send a photo for approval (`fileId`: an image the caller
 * uploaded with purpose `staff_official_photo`), replacing any photo still waiting; or withdraw
 * the waiting photo (`null`). Needs a staff role here; the staff record is made on the first
 * photo if there is none (a founding owner). The approved photo keeps showing until a new one is
 * approved, and its owner can't remove it (a reviewer can).
 */
export const submitMyStaffPhoto = api(
  { expose: true, auth: true, method: "PUT", path: "/tenancy/staff/me/photo" },
  async (req: Idem & { fileId: string | null }): Promise<MyStaffPhotoWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.fileId !== null) fromPublicId("file", req.fileId);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "submitMyStaffPhoto", key: req.idempotencyKey },
        async () => {
          if (req.fileId === null) return withdraw(a, req.idempotencyKey);
          if (!holdsStaffRole(a.grants))
            throw coded.permissionDenied(
              "tenancy_no_staff_role_in_this_academy",
              "Only staff of this academy add an official photo",
            );
          await checkOwnUpload(a, req.fileId);
          const orm = await getOrm();
          const { staffId } = await withTenant(orm, a, async (em) => {
            const id = await ownStaffId(em, a);
            return id
              ? { staffId: id }
              : ensureOwnStaffRecord(em, a, {
                  name: a.displayName,
                  ...titleFor(a),
                  email: null,
                });
          });
          const current = await withTenant(orm, a, (em) => rowOf(em, staffId));
          const same = (u: string | null) => fileId(u) === req.fileId;
          if (current && (same(current.pending_file_id) || same(current.approved_file_id)))
            return myView(a);
          await files.attachFiles({ fileIds: [req.fileId], ownerId: staffId, readers: [] });
          const out = await withTenant(orm, a, async (em) => {
            const r = await lockedRow(em, a.tenantID, staffId, a.userID);
            await em.execute(
              `UPDATE staff_official_photos
                  SET pending_file_id = ?::uuid, submitted_at = now(), rejected_reason = NULL,
                      rejected_at = NULL, rejected_by = NULL, left_at = NULL,
                      version = version + 1, updated_at = now()
                WHERE staff_id = ?::uuid`,
              [fromPublicId("file", req.fileId!), fromPublicId("staff", staffId)],
            );
            await reschedule(em, a.tenantID);
            return {
              before: statusOf(r).status,
              replaced: fileId(r.pending_file_id),
              path: await rootPath(em),
            };
          });
          await removeFiles(staffId, [out.replaced]);
          await changed(a.tenantID, out.path, staffId);
          await recordAudit(a, a.tenantID, {
            action: "staff_photo.submitted",
            scopePath: out.path,
            target: { type: "staff", id: staffId, label: a.displayName },
            changes: [
              { field: "status", before: out.before, after: "pending", class: "public" },
              { field: "replacedWaiting", after: out.replaced !== null, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return myView(a);
        },
      );
    }),
);

async function withdraw(a: Caller, idempotencyKey: string): Promise<MyStaffPhotoWire> {
  const out = await withTenant(await getOrm(), a, async (em) => {
    const staffId = await ownStaffId(em, a);
    const r = staffId ? await rowOf(em, staffId, true) : null;
    if (!staffId || !r?.pending_file_id) return null;
    await em.execute(
      `UPDATE staff_official_photos
          SET pending_file_id = NULL, submitted_at = NULL, version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      [fromPublicId("staff", staffId)],
    );
    return {
      staffId,
      file: fileId(r.pending_file_id),
      after: statusOf({ ...r, pending_file_id: null }).status,
      path: await rootPath(em),
    };
  });
  if (out) {
    await removeFiles(out.staffId, [out.file]);
    await changed(a.tenantID, out.path, out.staffId);
    await recordAudit(a, a.tenantID, {
      action: "staff_photo.withdrawn",
      scopePath: out.path,
      target: { type: "staff", id: out.staffId, label: a.displayName },
      changes: [{ field: "status", before: "pending", after: out.after, class: "public" }],
      idempotencyKey,
    });
  }
  return myView(a);
}

// --- endpoints: reviewers --------------------------------------------------------------------------

/**
 * `GET /tenancy/staff/photos?status=needed|pending|approved|all` (default `needed`) — the review
 * queue with counts (`staff.photos.review`). Waiting photos first, then by name; active staff
 * records with a login only. Photos are 5-minute links to the derived copies.
 */
export const staffPhotoQueue = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/staff/photos" },
  async (req: { status?: Query<"status"> }): Promise<StaffPhotoQueueWire> =>
    guard(async () => {
      const a = tenantCaller();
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
 */
export const reviewStaffPhoto = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/staff/:staffId/photo/review" },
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
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "reviewStaffPhoto", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { s, path } = await withTenant(orm, a, async (em) => {
            const x = await loadAcademy(em, a.tenantID);
            const s = activeStaff(x, req.staffId);
            // The optimistic check first (re-checked under the row lock below).
            stillWaiting(await rowOf(em, s.staffId), req.pendingFileId);
            return { s, path: x.root.path };
          });
          const own = s.userId === a.userID;
          const selfApproved = req.decision === "approve" && own;
          if (selfApproved && !(await soleReviewer(a)))
            throw coded.permissionDenied(
              "tenancy_staff_photo_not_own_review",
              "Another reviewer needs to approve your own photo",
            );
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
            if (req.decision === "approve")
              await em.execute(
                `UPDATE staff_official_photos
                    SET approved_file_id = pending_file_id, approved_at = now(), approved_by = ?::uuid,
                        pending_file_id = NULL, submitted_at = NULL, rejected_reason = NULL,
                        rejected_at = NULL, rejected_by = NULL, version = version + 1, updated_at = now()
                  WHERE staff_id = ?::uuid`,
                [fromPublicId("user", a.userID), fromPublicId("staff", s.staffId)],
              );
            else
              await em.execute(
                `UPDATE staff_official_photos
                    SET pending_file_id = NULL, submitted_at = NULL, rejected_reason = ?,
                        rejected_at = now(), rejected_by = ?::uuid, version = version + 1, updated_at = now()
                  WHERE staff_id = ?::uuid`,
                [rejectReason, fromPublicId("user", a.userID), fromPublicId("staff", s.staffId)],
              );
            return {
              // Approve: the previous approved file goes. Reject: the waiting one goes.
              remove: req.decision === "approve" ? fileId(r.approved_file_id) : req.pendingFileId,
              hadApproved: !!r.approved_file_id && !r.left_at,
            };
          });
          await removeFiles(s.staffId, [out.remove]);
          await changed(a.tenantID, path, s.staffId);
          await recordAudit(a, a.tenantID, {
            action: req.decision === "approve" ? "staff_photo.approved" : "staff_photo.rejected",
            scopePath: path,
            target: { type: "staff", id: s.staffId, label: s.name },
            changes: [
              {
                field: "status",
                before: "pending",
                after:
                  req.decision === "approve"
                    ? "approved"
                    : out.hadApproved
                      ? "approved"
                      : "rejected",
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
          return oneRow(a, s.staffId);
        },
      );
    }),
);

/**
 * `PUT /tenancy/staff/:staffId/photo` (`staff.photos.review`) — `null` removes the staff member's
 * official photo (approved and waiting files deleted, audited `staff_photo.removed`). A `fileId`
 * (an image the caller uploaded with purpose `staff_official_photo`, scanned and ready) adds a
 * photo on their behalf: it becomes the approved photo at once, replacing any approved or waiting
 * one, audited `staff_photo.approved` with `addedByReviewer`. One's own photo this way follows the
 * self-approval rule. The answer keeps its old shape; `photoFileId` is always null (no file id
 * leaves tenancy). Replaces the retired admin-set `profile_photo` (2026-11-14).
 */
export const setStaffPhoto = api(
  { expose: true, auth: true, method: "PUT", path: "/tenancy/staff/:staffId/photo" },
  async (
    req: Idem & { staffId: string; fileId: string | null },
  ): Promise<{ staffId: string; photoFileId: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      needReviewer(a);
      fromPublicId("staff", req.staffId);
      if (req.fileId !== null) fromPublicId("file", req.fileId);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "setStaffPhoto", key: req.idempotencyKey },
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
    const r = await rowOf(em, staffId, true);
    if (!r || (!r.approved_file_id && !r.pending_file_id)) return null;
    await em.execute(
      `UPDATE staff_official_photos
          SET approved_file_id = NULL, approved_at = NULL, approved_by = NULL,
              pending_file_id = NULL, submitted_at = NULL, version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      [fromPublicId("staff", staffId)],
    );
    return r;
  });
  if (!r) return;
  await removeFiles(staffId);
  await changed(a.tenantID, path, staffId);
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
  const selfApproved = s.userId === a.userID;
  if (selfApproved && !(await soleReviewer(a)))
    throw coded.permissionDenied(
      "tenancy_staff_photo_not_own_review",
      "Another reviewer needs to approve your own photo",
    );
  await checkOwnUpload(a, id);
  const orm = await getOrm();
  const current = await withTenant(orm, a, (em) => rowOf(em, s.staffId));
  if (current && fileId(current.approved_file_id) === id && !current.left_at) return;
  await files.attachFiles({ fileIds: [id], ownerId: s.staffId, readers: [] });
  // Approved at once, so it must be checked and its copies made: never an unready photo.
  if (!(await sign([{ fileId: id, ownerId: s.staffId }], "256")).has(id))
    throw coded.failedPrecondition(
      "tenancy_staff_photo_still_checking",
      "This photo is still being checked; try again in a minute",
    );
  const out = await withTenant(orm, a, async (em) => {
    const r = await lockedRow(em, a.tenantID, s.staffId, s.userId!);
    await em.execute(
      `UPDATE staff_official_photos
          SET approved_file_id = ?::uuid, approved_at = now(), approved_by = ?::uuid,
              pending_file_id = NULL, submitted_at = NULL, rejected_reason = NULL, rejected_at = NULL,
              rejected_by = NULL, left_at = NULL, version = version + 1, updated_at = now()
        WHERE staff_id = ?::uuid`,
      [fromPublicId("file", id), fromPublicId("user", a.userID), fromPublicId("staff", s.staffId)],
    );
    await reschedule(em, a.tenantID);
    return {
      before: statusOf(r).status,
      remove: [fileId(r.approved_file_id), fileId(r.pending_file_id)].filter((f) => f !== id),
      hadApproved: !!r.approved_file_id && !r.left_at,
    };
  });
  await removeFiles(s.staffId, out.remove);
  await changed(a.tenantID, path, s.staffId);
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
}

// --- endpoint: links for avatars -------------------------------------------------------------------

/**
 * `POST /tenancy/staff/photos/links` — 5-minute links to the approved official photos of these
 * users in the caller's academy (any member: staff, guardian, athlete). Only active staff records
 * whose person still holds a staff role here; anyone else is left out (no existence leak). At most
 * 200 ids (more are cut); invalid ids are dropped. `size` "256" (default) or "1024" (heroes).
 */
export const staffPhotoLinks = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/staff/photos/links" },
  async (req: {
    userIds: string[];
    size?: "256" | "1024";
  }): Promise<{ links: StaffPhotoLinkWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const size: Size = req.size === "1024" ? "1024" : "256";
      const uuids = [
        ...new Set(
          (req.userIds ?? [])
            .map((u) => (typeof u === "string" ? tryFromPublicId("user", u) : null))
            .filter((u): u is string => !!u),
        ),
      ].slice(0, MAX_LINK_USER_IDS);
      if (!uuids.length) return { links: [] };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ staff_id: string; user_id: string; approved_file_id: string }[]>(
          `SELECT p.staff_id::text, p.user_id::text, p.approved_file_id::text
             FROM staff_official_photos p
             JOIN structure_staff s ON s.tenant_id = p.tenant_id AND s.staff_id = p.staff_id
            WHERE p.user_id = ANY(?::uuid[]) AND p.approved_file_id IS NOT NULL
              AND p.left_at IS NULL AND s.profile->>'status' = 'active'`,
          [`{${uuids.join(",")}}`],
        ),
      );
      const items = rows.map((r) => ({
        fileId: toPublicId("file", r.approved_file_id),
        ownerId: toPublicId("staff", r.staff_id),
        userId: toPublicId("user", r.user_id),
      }));
      const links = await sign(
        items.map(({ fileId: f, ownerId }) => ({ fileId: f, ownerId })),
        size,
      );
      return {
        links: items.flatMap((i) => {
          const l = links.get(i.fileId);
          return l ? [{ userId: i.userId, staffId: i.ownerId, ...l }] : [];
        }),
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
      const uuids = ids.map((id) => tryFromPublicId("staff", id)).filter((u): u is string => !!u);
      const approved = uuids.length
        ? await withTenant(await getOrm(), a, (em) =>
            em.execute<{ staff_id: string }[]>(
              `SELECT staff_id::text FROM staff_official_photos
                WHERE staff_id = ANY(?::uuid[]) AND approved_file_id IS NOT NULL AND left_at IS NULL`,
              [`{${uuids.join(",")}}`],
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
 * Handler of `tenancy-staff-photo-leavers` (exported for tests: `encore test` doesn't deliver
 * Pub/Sub). A revoked grant that leaves the person with no staff role here stops their photo at
 * once (`left_at`) and plans its deletion; a staff role given again clears `left_at` (no new
 * approval). Only people with a photo row here cost an iam call.
 */
export async function onStaffPhotoGrantChanged(
  msg: GrantChangedV1,
): Promise<{ left: number; back: number }> {
  if (msg.version !== 1) return { left: 0, back: 0 };
  const userUuid = tryFromPublicId("user", msg.userId);
  if (!userUuid) return { left: 0, back: 0 };
  const orm = await getOrm();
  const ctx = { tenantID: msg.tenantId };
  const rows = await withTenant(orm, ctx, (em) =>
    em.execute<PhotoRow[]>(`SELECT ${COLS} FROM staff_official_photos WHERE user_id = ?::uuid`, [
      userUuid,
    ]),
  );
  if (!rows.length) return { left: 0, back: 0 };
  // The person's grants now, from iam (a redelivery or a late message reads the same answer).
  const { grants } = await iam.resolve({ userID: msg.userId, tenantID: msg.tenantId });
  const staff = holdsStaffRole(grants);
  return withTenant(orm, ctx, async (em) => {
    const r = staff
      ? await em.execute<{ staff_id: string }[]>(
          `UPDATE staff_official_photos SET left_at = NULL, version = version + 1, updated_at = now()
            WHERE user_id = ?::uuid AND left_at IS NOT NULL RETURNING staff_id::text`,
          [userUuid],
        )
      : await em.execute<{ staff_id: string }[]>(
          `UPDATE staff_official_photos SET left_at = now(), version = version + 1, updated_at = now()
            WHERE user_id = ?::uuid AND left_at IS NULL RETURNING staff_id::text`,
          [userUuid],
        );
    if (r.length) await reschedule(em, msg.tenantId);
    return staff ? { left: 0, back: r.length } : { left: r.length, back: 0 };
  });
}

export const _staffPhotoLeavers = new Subscription(grantChanged, "tenancy-staff-photo-leavers", {
  handler: async (m) => {
    await onStaffPhotoGrantChanged(m);
  },
});

/** Delete the rows and files of these staff records in one academy (purge, erasure). */
async function purgeRows(tenantId: string, rows: PhotoRow[], reason: string, dedupe: string) {
  const as = authAs({ tenantID: tenantId, name: SYSTEM });
  const orm = await getOrm();
  for (const r of rows) {
    const staffId = toPublicId("staff", r.staff_id);
    await removeFiles(staffId, undefined, as);
    const path = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      await em.execute(`DELETE FROM staff_official_photos WHERE staff_id = ?::uuid`, [r.staff_id]);
      return rootPath(em);
    });
    await recordSystemAudit(tenantId, SYSTEM, {
      action: "staff_photo.removed",
      scopePath: path,
      target: { type: "staff", id: staffId, label: null },
      changes: [{ field: "status", before: statusOf(r).status, after: "missing", class: "public" }],
      reason,
      dedupeKey: `staff_photo.removed:${dedupe}:${staffId}`,
    });
  }
  await withTenant(orm, { tenantID: tenantId }, (em) => reschedule(em, tenantId));
}

/**
 * Handler of `tenancy-staff-photo-account-erased` (exported for tests): the erased person's
 * official photos in every academy — rows and files — are deleted.
 */
export async function onStaffPhotoAccountErased(
  msg: AccountErasedV1,
): Promise<{ removed: number }> {
  if (msg.version !== 1) return { removed: 0 };
  const userUuid = tryFromPublicId("user", msg.userId);
  if (!userUuid) return { removed: 0 };
  const orm = await getOrm();
  const tenants = await withGlobal(orm, (em) =>
    // guard-queries: global the tenant registry (ids only) to visit each academy under its RLS.
    em.execute<{ id: string }[]>(`SELECT id::text FROM tenants`),
  );
  let removed = 0;
  for (const { id } of tenants) {
    const tenantId = toPublicId("tenant", id);
    const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.execute<PhotoRow[]>(`SELECT ${COLS} FROM staff_official_photos WHERE user_id = ?::uuid`, [
        userUuid,
      ]),
    );
    if (!rows.length) continue;
    await purgeRows(tenantId, rows, "The account was erased", `erased:${msg.userId}`);
    removed += rows.length;
  }
  return { removed };
}

export const _staffPhotoAccountErased = new Subscription(
  accountErased,
  "tenancy-staff-photo-account-erased",
  {
    handler: async (m) => {
      await onStaffPhotoAccountErased(m);
    },
  },
);

/**
 * The purge sweep (cron `tenancy-staff-photo-purge`, exported with a clock for tests): academies
 * whose schedule is due; photos of people who left 30 or more days ago are deleted.
 */
export async function sweepStaffPhotoPurge(
  now = new Date(),
): Promise<{ tenants: number; removed: number }> {
  const orm = await getOrm();
  const due = await withGlobal(orm, (em) =>
    // guard-queries: global staff_photo_purge_schedule holds tenant ids + due dates only.
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text FROM staff_photo_purge_schedule WHERE due_on <= ?::date LIMIT 100`,
      [today(now)],
    ),
  );
  const out = { tenants: 0, removed: 0 };
  const cutoff = new Date(now.getTime() - STAFF_PHOTO_PURGE_DAYS * DAY_MS).toISOString();
  for (const { tenant_id } of due) {
    const tenantId = toPublicId("tenant", tenant_id);
    try {
      const rows = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.execute<PhotoRow[]>(
          `SELECT ${COLS} FROM staff_official_photos WHERE left_at IS NOT NULL AND left_at <= ?::timestamptz`,
          [cutoff],
        ),
      );
      await purgeRows(
        tenantId,
        rows,
        `No staff role in the academy for ${STAFF_PHOTO_PURGE_DAYS} days`,
        `left:${today(now)}`,
      );
      out.tenants++;
      out.removed += rows.length;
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
  async (): Promise<{ tenants: number; removed: number }> => guard(() => sweepStaffPhotoPurge()),
);
