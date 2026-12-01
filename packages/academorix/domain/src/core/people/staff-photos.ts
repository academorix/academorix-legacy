/*
 * Staff official photos (owner decision 2026-11-14; apps/academorix/docs/src/internal/standards/ui.md "Avatars" › "Staff
 * official photos"). Every staff member of an academy has one official photo there: they add it
 * themselves (or a holder of `staff.photos.review` adds it for them), a reviewer approves or
 * rejects it, and only the approved one is ever shown. Families and athletes never get a photo
 * slot: their avatar stays the drawn character. No face detection, recognition or matching of any
 * kind: a photo is only ever shown, never compared with anything.
 *
 * Pure rules shared by tenancy (the owner), safety (the vetting gate) and the apps.
 */

// The unions are spelled out (not `(typeof …)[number]`): Encore's parser reads them in wire types.

/** What the academy does about staff without an approved photo (`staff.officialPhoto.missing`). */
export type StaffPhotoMode = "warn" | "block";
export const STAFF_PHOTO_MODES: readonly StaffPhotoMode[] = ["warn", "block"];

/** The stored setting read leniently: anything unknown is `warn` (never blocks by accident). */
export function staffPhotoMode(v: unknown): StaffPhotoMode {
  return v === "block" ? "block" : "warn";
}

/** Roles that are a family, not staff (the same set as services/platform/service-kit/staff-role.ts). */
const FAMILY_ROLES: ReadonlySet<string> = new Set(["guardian", "parent_guardian", "athlete"]);

/** Whether a role key is a staff role (any role but guardian, parent_guardian or athlete). */
export function isStaffRole(role: string | null | undefined): boolean {
  return !!role && !FAMILY_ROLES.has(role);
}

export type StaffPhotoStatus = "missing" | "pending" | "approved" | "rejected";
export const STAFF_PHOTO_STATUSES: readonly StaffPhotoStatus[] = [
  "missing",
  "pending",
  "approved",
  "rejected",
];

/** The stored facts a status is derived from (ids only matter by presence). */
export interface StaffPhotoFacts {
  approvedFileId: string | null;
  pendingFileId: string | null;
  rejectedAt: string | Date | null;
}

/**
 * The status of one staff member's official photo: a waiting photo wins (`pending`), then an
 * approved one, then the last rejection, else `missing`. `hasApproved` is what everyone else sees:
 * "photo needed" means `!hasApproved` (missing, rejected, or waiting with nothing approved yet).
 */
export function staffPhotoStatus(row: StaffPhotoFacts | null | undefined): {
  status: StaffPhotoStatus;
  hasApproved: boolean;
} {
  const hasApproved = !!row?.approvedFileId;
  if (row?.pendingFileId) return { status: "pending", hasApproved };
  if (hasApproved) return { status: "approved", hasApproved };
  if (row?.rejectedAt) return { status: "rejected", hasApproved };
  return { status: "missing", hasApproved };
}

/**
 * Whether a person drawn with this avatar role may show a staff official photo. Guardians and
 * athletes never do: in family views a guardian who is also staff keeps their character.
 */
export function staffPhotoShownFor(avatarRole: string | null | undefined): boolean {
  return avatarRole !== "guardian" && avatarRole !== "athlete";
}

export const STAFF_PHOTO_REASON_MIN = 3;
export const STAFF_PHOTO_REASON_MAX = 200;

/**
 * A reviewer's reason for rejecting a photo: one line, 3 to 200 characters once trimmed. Returns
 * the trimmed reason, or an error a reviewer can act on.
 */
export function checkRejectReason(
  s: string | null | undefined,
): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = (s ?? "").trim();
  if (/[\r\n]/.test(reason)) return { ok: false, error: "Keep the reason to one line" };
  if (reason.length < STAFF_PHOTO_REASON_MIN)
    return { ok: false, error: "Say why the photo is rejected (at least 3 characters)" };
  if (reason.length > STAFF_PHOTO_REASON_MAX)
    return { ok: false, error: "Keep the reason under 200 characters" };
  return { ok: true, reason };
}

/** Days an official photo is kept after its person holds no staff role in the academy. */
export const STAFF_PHOTO_PURGE_DAYS = 30;

/** The vetting gate's reason when `block` mode refuses a staff member without an approved photo. */
export function photoBlockedMessage(name: string): string {
  return `${name} can't be assigned: official photo not approved`;
}

/*
 * The staff notice line (ACA-683, SP-4; CTO decision 2026-11-26). Before a staff member's
 * official photo is shown to anyone else, they acknowledge one line: their photo is shown to
 * families and children of the academy. The academy setting `staff.photo.requireAcknowledgement`
 * (on by default) asks for it; the member's own per-academy setting `staff.photo.noticeAcknowledged`
 * holds the notice version they acknowledged (its settings history is the record: who + when).
 * Until then their initials / character stand in for the photo.
 */

/** The notice wording's version. A new wording gets a new version and asks everyone again. */
export const STAFF_PHOTO_NOTICE_VERSION = "2026-11-26";

/** Message key of the notice line (en / ar / ru). */
export const STAFF_PHOTO_NOTICE_KEY = "console.staffPhoto.notice.line";

/** `staff.photo.requireAcknowledgement` read leniently: only an explicit `false` turns it off. */
export function staffPhotoRequiresAcknowledgement(v: unknown): boolean {
  return v !== false;
}

/** Whether `staff.photo.noticeAcknowledged` holds the current notice version. */
export function staffPhotoNoticeAcknowledged(v: unknown): boolean {
  return v === STAFF_PHOTO_NOTICE_VERSION;
}

/** The validator of `staff.photo.noticeAcknowledged`: empty (not yet) or the current version. */
export function staffPhotoNoticeValueError(v: unknown): string | null {
  return v === "" || v === STAFF_PHOTO_NOTICE_VERSION
    ? null
    : "Acknowledge the current staff photo notice";
}

/**
 * Whether an official photo may be shown to someone other than its person: it is approved and,
 * while the academy asks for it, its person acknowledged the notice line. Their own photo is
 * always shown to themselves (`self`), so they can see what is waiting on their acknowledgement.
 */
export function staffPhotoVisible(p: {
  hasApproved: boolean;
  requireAcknowledgement: boolean;
  acknowledged: boolean;
  self?: boolean;
}): boolean {
  if (!p.hasApproved) return false;
  if (p.self) return true;
  return !p.requireAcknowledgement || p.acknowledged;
}

/**
 * The version of the wording a staff member agrees to when they reuse their own approved photo
 * from another academy (ACA-1473): the server sentence (tenancy `reuseConsentText`) and the
 * console's `console.staffPhoto.reuse.consentBody`. A change to either wording bumps it; the server
 * then refuses a yes given to the older wording (CTO ruling 28 Nov).
 */
export const STAFF_PHOTO_REUSE_CONSENT_VERSION = "2026-11-27.v1";
