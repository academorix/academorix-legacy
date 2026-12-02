import {
  staffPhotoNoticeAcknowledged,
  staffPhotoRequiresAcknowledgement,
  staffPhotoVisible,
} from "@academorix/domain";

import { holdsStaffRole } from "../../../../../service-kit/staff-role";

/*
 * The server gate of the staff photo notice line (ACA-683, freeze promotion #8; rules in
 * `@academorix/domain` staff-photos.ts). While the academy asks for it
 * (`staff.photo.requireAcknowledgement`, on by default), a staff member's approved official photo
 * reaches families, athletes and the public website only once they acknowledged the current notice
 * line (`staff.photo.noticeAcknowledged` holds `STAFF_PHOTO_NOTICE_VERSION`). Until then the read
 * leaves the photo out and every client draws the person's initials / character, exactly as for a
 * staff member with no photo.
 *
 * Staff and console views follow the existing rules: a viewer who holds a staff role here sees an
 * approved photo as before. A person always sees their own photo. Behind the platform flag
 * `staffPhoto.viewerStaffByGrantDates` (ACA-2956, off everywhere), "holds a staff role" is iam's
 * answer only (grant start and end dates applied), not the session's built-in role.
 *
 * Fail safe: an academy setting that can't be read counts as "asked for", an acknowledgement that
 * can't be read counts as "not acknowledged", and a viewer whose staff role can't be confirmed
 * counts as a family. So an unknown state is always initials, never the photo.
 *
 * Pure (no Encore import): the callers pass the readers, so the rule is tested without a runtime.
 */

/** The academy setting that asks for the acknowledgement (tenant scope, default on). */
export const REQUIRE_ACK_KEY = "staff.photo.requireAcknowledgement";

/** The member's own per-academy setting holding the notice version they acknowledged. */
export const NOTICE_ACK_KEY = "staff.photo.noticeAcknowledged";

/** Members per acknowledgement read (settings' `memberAnswers` limit). */
export const ACK_READ_BATCH = 50;

/** How the gate reads the facts it needs; each may fail (the gate then fails safe). */
export interface StaffPhotoNoticeReaders {
  /** The academy's `staff.photo.requireAcknowledgement` value (stored, or its default). */
  requireAcknowledgement(): Promise<unknown>;
  /** These members' own stored `staff.photo.noticeAcknowledged` values (at most 50 per call). */
  acknowledgements(userIds: string[]): Promise<readonly { userId: string; value: unknown }[]>;
  /**
   * Whether the viewer holds a staff role here now (iam's answer). Absent for a viewer who is
   * never staff (the public website).
   */
  viewerIsStaff?: () => Promise<boolean>;
  /**
   * The platform flag `staffPhoto.viewerStaffByGrantDates` (ACA-2956): on, the session's built-in
   * staff role no longer counts by itself and only `viewerIsStaff` (iam, grant dates applied)
   * decides. Absent, or throwing, counts as off (the earlier rule).
   */
  viewerStaffByGrantDates?: () => Promise<boolean>;
}

/** The viewer of a read: their user id (null for the public website) and their session grants. */
export interface StaffPhotoNoticeViewer {
  userId: string | null;
  grants?: readonly { role?: string | null }[];
}

/**
 * The photo owners (user ids) among `ownerUserIds` whose approved photo this viewer must get as
 * initials, because the notice line is asked for and they have not acknowledged it. Empty when the
 * academy turned the notice off, when everyone acknowledged, or when the viewer is staff. The
 * viewer's own photo is never in it.
 */
export async function initialsOnlyOwners(
  ownerUserIds: readonly string[],
  viewer: StaffPhotoNoticeViewer,
  readers: StaffPhotoNoticeReaders,
): Promise<Set<string>> {
  const others = [...new Set(ownerUserIds)].filter((u) => !!u && u !== viewer.userId);
  if (others.length === 0) return new Set();

  let requireAcknowledgement = true;
  try {
    requireAcknowledgement = staffPhotoRequiresAcknowledgement(
      await readers.requireAcknowledgement(),
    );
  } catch {
    requireAcknowledgement = true;
  }
  if (!requireAcknowledgement) return new Set();

  const acknowledged = await acknowledgedOwners(others, readers);
  const waiting = others.filter(
    (u) =>
      !staffPhotoVisible({
        hasApproved: true,
        requireAcknowledgement,
        acknowledged: acknowledged.has(u),
      }),
  );
  if (waiting.length === 0) return new Set();

  if (await viewerIsStaff(viewer, readers)) return new Set();
  return new Set(waiting);
}

/** The owners whose stored answer is the current notice version; a failed batch counts as none. */
async function acknowledgedOwners(
  owners: readonly string[],
  readers: StaffPhotoNoticeReaders,
): Promise<Set<string>> {
  const asked = new Set(owners);
  const batches: string[][] = [];
  for (let i = 0; i < owners.length; i += ACK_READ_BATCH)
    batches.push(owners.slice(i, i + ACK_READ_BATCH));
  const out = new Set<string>();
  const answers = await Promise.all(
    batches.map(async (batch) => {
      try {
        return await readers.acknowledgements(batch);
      } catch {
        return [];
      }
    }),
  );
  for (const list of answers)
    for (const a of list)
      if (asked.has(a.userId) && staffPhotoNoticeAcknowledged(a.value)) out.add(a.userId);
  return out;
}

/**
 * Whether the viewer is staff here. Flag off: a built-in staff role in the session, else iam's
 * answer (a custom staff role reaches the session as plain permissions). Flag
 * `staffPhoto.viewerStaffByGrantDates` on (ACA-2956): iam's answer only, because the session's role
 * ignores a grant's start and end dates. Unknown counts as not staff.
 */
async function viewerIsStaff(
  viewer: StaffPhotoNoticeViewer,
  readers: StaffPhotoNoticeReaders,
): Promise<boolean> {
  if (!viewer.userId) return false;
  if (holdsStaffRole(viewer.grants ?? []) && !(await grantDatesOn(readers))) return true;
  if (!readers.viewerIsStaff) return false;
  try {
    return (await readers.viewerIsStaff()) === true;
  } catch {
    return false;
  }
}

/** Whether iam alone decides who is staff (the flag); an unreadable flag is off. */
async function grantDatesOn(readers: StaffPhotoNoticeReaders): Promise<boolean> {
  if (!readers.viewerStaffByGrantDates) return false;
  try {
    return (await readers.viewerStaffByGrantDates()) === true;
  } catch {
    return false;
  }
}

/** One approved staff photo a family-facing use asks about: its file and its staff member. */
export interface NoticePhoto {
  fileId: string;
  userId: string;
}

/**
 * The photos among `photos` that a use reaching families with no viewer of its own must not take
 * (Showcase's library picker, renders and posts, ACA-683 promotion #8b): their staff member has not
 * acknowledged the current notice line while the academy asks for it. A render ends up in front of
 * families, so nobody counts as "self" or as staff here: the maker's own photo waits too. Fail safe
 * as `initialsOnlyOwners`: an unknown setting, acknowledgement or owner means waiting.
 */
export async function familyNoticePending(
  photos: readonly NoticePhoto[],
  readers: StaffPhotoNoticeReaders,
): Promise<string[]> {
  if (photos.length === 0) return [];
  let waiting: Set<string>;
  try {
    waiting = await initialsOnlyOwners(
      photos.map((p) => p.userId),
      { userId: null },
      readers,
    );
  } catch {
    return photos.map((p) => p.fileId);
  }
  return photos.filter((p) => !p.userId || waiting.has(p.userId)).map((p) => p.fileId);
}
