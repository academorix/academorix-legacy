import {
  avatarRoleFor,
  staffPhotoNoticeAcknowledged,
  staffPhotoRequiresAcknowledgement,
  staffPhotoShownFor,
  type AvatarRole,
  type StaffPhotoStatus,
} from "@academorix/domain";

// Relative (not `@/`): `scripts/__tests__/staff-photo.test.mjs` runs this file under plain Node.
import { stableCodeOf } from "../components/platform/errors";
import type { Lifecycle } from "../components/platform/status";

/*
 * Staff official photos in the console (owner decision 2026-11-14; apps/academorix/docs/src/internal/standards/ui.md "Avatars"
 * › "Staff official photos"). Pure rules for `StaffAvatar`, the "Official photo" panel on My
 * profile and the review queue in Users and access › Photos, so `scripts/__tests__/staff-photo.test.mjs`
 * can pin them. Nothing here decides who may do what: the server answers that (`useCan` only
 * hides UI, and every write is re-checked).
 */

/**
 * Whether an avatar should ask for an official photo at all: only a person shown in a staff role
 * with a login. A guardian or an athlete never does, so a family view keeps the character and
 * sends no request.
 */
export function staffPhotoQueried(role: string | null | undefined, userId: unknown): boolean {
  return typeof userId === "string" && userId.length > 0 && staffPhotoShownFor(role);
}

/**
 * Whether the avatar draws the photo: asked for, a link came back, and that link has not failed
 * to load (a failed image falls back to the character until the next link).
 */
export function staffAvatarShowsPhoto(input: {
  role: string | null | undefined;
  userId: unknown;
  url: string | null | undefined;
  failedUrl: string | null;
}): boolean {
  return staffPhotoQueried(input.role, input.userId) && photoUsable(input.url, input.failedUrl);
}

/**
 * Whether a photo link can be drawn: there is one, and it is not the link that last failed to
 * load (a failed image shows the character until a fresh link comes).
 */
export function photoUsable(
  url: string | null | undefined,
  failedUrl: string | null,
): url is string {
  return !!url && url !== failedUrl;
}

/**
 * The verified mark's size for an avatar of this class list: 12 px under 40 px, 16 px from 40 px
 * (ui.md). Reads the unprefixed `size-N` (Tailwind: N × 4 px); none means the default `size-8`.
 */
export function verifiedMarkSize(className: string | null | undefined): "sm" | "lg" {
  let n = 8;
  for (const token of (className ?? "").split(/\s+/)) {
    const m = /^size-(\d+(?:\.\d+)?)$/.exec(token);
    if (m) n = Number(m[1]);
  }
  return n >= 10 ? "lg" : "sm";
}

/** "Photo needed" (a chip beside the avatar in staff lists): known, and nothing approved. */
export function photoNeeded(official: { hasApproved: boolean } | null | undefined): boolean {
  return !!official && !official.hasApproved;
}

/** The status chip for a photo status: an icon and a word, never colour alone. */
export const PHOTO_STATUS_LIFECYCLE: Readonly<Record<StaffPhotoStatus, Lifecycle>> = {
  missing: "inactive",
  pending: "pending",
  approved: "active",
  rejected: "failed",
};

/** The review queue's filters (Users and access › Photos), in order. */
export const QUEUE_FILTERS = ["needed", "pending", "approved"] as const;
export type QueueFilter = (typeof QUEUE_FILTERS)[number];

/** What an empty queue says, per filter. */
export const QUEUE_EMPTY_KEY = {
  needed: "console.staffPhoto.queue.emptyNeeded",
  pending: "console.staffPhoto.queue.empty",
  approved: "console.staffPhoto.queue.emptyApproved",
} as const satisfies Record<QueueFilter, string>;

/**
 * While a photo is being checked the screen re-reads, at most this many times per send (the
 * phone's cap, `CHECK_POLL_MAX` in apps/academorix/mobile/src/app/official-photo.tsx): a scan that takes longer
 * shows the latest answer on the next visit or reload.
 */
export const CHECKING_POLL_MAX = 30;

/** Whether to re-read again after `done` re-reads for the current send. */
export function pollAgain(done: number, max: number = CHECKING_POLL_MAX): boolean {
  return done < max;
}

/**
 * The dropzone hands a file over twice while it is scanned: when the upload ends, then when its
 * own polling ends. Still unchecked the second time (same file) means the scan outlasted the
 * polling, so the screen asks the reviewer to try again in a moment.
 */
export function scanOutlastedPolling(
  file: UploadedPhoto | null | undefined,
  lastUnchecked: string | null,
): boolean {
  return (
    !!file && (file.status === "scanning" || file.status === "pending") && file.id === lastUnchecked
  );
}

/** How many staff members a filter shows, from the queue's counts. */
export function queueCount(
  counts: { needed: number; pending: number; approved: number } | null | undefined,
  filter: QueueFilter,
): number | null {
  return counts ? counts[filter] : null;
}

/** A queue row's waiting photo can be approved once it has been checked (its copy exists). */
export function canApprove(row: { pendingFileId: string | null; pendingUrl: string | null }) {
  return !!row.pendingFileId && !!row.pendingUrl;
}

/** A waiting photo still being checked (a file is waiting, its copy is not made yet). */
export function stillChecking(row: { pendingFileId: string | null; pendingUrl: string | null }) {
  return !!row.pendingFileId && !row.pendingUrl;
}

/** Remove applies to anyone with an approved or a waiting photo. */
export function canRemove(row: { hasApproved: boolean; pendingFileId: string | null }) {
  return row.hasApproved || !!row.pendingFileId;
}

/** What a failed staff photo write means for the screen. */
export type StaffPhotoFailure =
  /** Someone sent a newer photo since the reviewer looked: reload the queue. */
  | "changed"
  /** The photo is still being checked: try again in a moment. */
  | "stillChecking"
  /** The rejection reason did not pass the server's rule. */
  | "reasonNeeded"
  /** The person holds no staff role here (a leaver, a guardian-only login): no photo for them. */
  | "notStaff"
  /** The upload is already another staff member's official photo: upload it again. */
  | "usedElsewhere"
  /** Back after 30 days: the previous photo is still being deleted (hours, not a moment). */
  | "clearing"
  /** Anything else: the toast says what the server said. */
  | "other";

export function staffPhotoFailure(e: unknown): StaffPhotoFailure {
  switch (stableCodeOf(e)) {
    case "tenancy_staff_photo_changed":
      return "changed";
    case "tenancy_staff_photo_still_checking":
      return "stillChecking";
    case "tenancy_staff_photo_reason_needed":
      return "reasonNeeded";
    case "tenancy_staff_photo_not_staff":
      return "notStaff";
    case "tenancy_staff_photo_used_elsewhere":
      return "usedElsewhere";
    case "tenancy_staff_photo_clearing":
      return "clearing";
    default:
      return "other";
  }
}

/**
 * What the queue does with a refused write, besides toasting its message: a newer photo reloads
 * the queue; "still checking" offers a retry when the action can be repeated; a photo already
 * another staff member's clears the upload so the reviewer picks a new one.
 */
export function staffPhotoFailureAction(
  e: unknown,
  canRetry: boolean,
): { reload: boolean; offerRetry: boolean; newUpload: boolean } {
  const kind = staffPhotoFailure(e);
  return {
    reload: kind === "changed",
    offerRetry: kind === "stillChecking" && canRetry,
    newUpload: kind === "usedElsewhere",
  };
}

/** The character a queue row falls back to: from the person's title (admin, front desk, coach). */
export function queueAvatarRole(title: string): AvatarRole {
  return avatarRoleFor(title);
}

/** A file the dropzone handed over (the subset of `FileRef` this needs). */
export interface UploadedPhoto {
  id: string;
  status: "pending" | "scanning" | "clean" | "infected" | "unscannable";
}

/**
 * The file to send for an upload, or null when there is nothing (new) to send. One's own photo
 * is sent as soon as it is uploaded (the server shows it as "being checked"); a reviewer adding a
 * photo for someone waits until the scan says clean, because that photo is approved at once
 * (`tenancy_staff_photo_still_checking` otherwise). A quarantined file is never sent, and the same
 * file is never sent twice.
 */
export function photoToSend<F extends UploadedPhoto>(
  file: F | null | undefined,
  lastSent: string | null,
  opts: { waitForScan: boolean },
): F["id"] | null {
  if (!file || file.id === lastSent) return null;
  if (file.status === "infected" || file.status === "unscannable") return null;
  if (opts.waitForScan && file.status !== "clean") return null;
  return file.id;
}

/** The parts of "My photo" to show, from the server's answer. */
export function ownPhotoView(m: {
  status: StaffPhotoStatus;
  approved: { url: string } | null;
  pending: { url: string | null; state: "checking" | "ready" | "failed" } | null;
  rejection: { reason: string } | null;
  mode: "warn" | "block";
}) {
  return {
    approvedUrl: m.approved?.url ?? null,
    pending: m.pending,
    /** The last rejection, while no newer photo waits. */
    rejection: m.pending ? null : (m.rejection?.reason ?? null),
    /** Block mode and nothing approved: say what it stops. */
    blockNotice: m.mode === "block" && !m.approved,
    /** Poll while the waiting photo is being checked. */
    checking: m.pending?.state === "checking",
  };
}

/**
 * The staff notice line on "My photo" (ACA-683, SP-4): whether the academy asks for it
 * (`staff.photo.requireAcknowledgement`, on unless set off), whether this member acknowledged the
 * current wording (`staff.photo.noticeAcknowledged`), and so whether others see their photo yet.
 * The line itself is always shown; the button only once the member's settings have loaded.
 */
export function photoNoticeView(input: {
  requireValue: unknown;
  acknowledgedValue: unknown;
  loaded: boolean;
}) {
  const asked = staffPhotoRequiresAcknowledgement(input.requireValue);
  const acknowledged = staffPhotoNoticeAcknowledged(input.acknowledgedValue);
  return {
    asked,
    acknowledged,
    /** Offer "I understand": loaded, and the current wording not yet acknowledged. */
    offerAcknowledge: input.loaded && !acknowledged,
    /** Others see the initials / character instead of the photo until acknowledged. */
    photoHeld: asked && !acknowledged,
  };
}

/*
 * The staff photo screens' words (ACA-1168, boards `StaffPhotoMine` and `StaffPhotoEverywhere`), as
 * pure rules so `scripts/staff-photo.test.mjs` pins what each state says.
 */

/** Staff 360 › Official photo: what other people see now, from the server's status words only. */
export function staffPhotoSeenKey(official: { status: StaffPhotoStatus; hasApproved: boolean }) {
  if (!official.hasApproved) return "console.staffPhoto.staff.character";
  return official.status === "pending"
    ? "console.staffPhoto.staff.pendingOverApproved"
    : "console.staffPhoto.staff.approved";
}

/** My profile › Official photo: the waiting photo's status line. */
export function waitingPhotoLineKey(state: "checking" | "ready" | "failed") {
  if (state === "checking") return "console.staffPhoto.checking";
  if (state === "failed") return "console.staffPhoto.notChecked";
  return "console.staffPhoto.waiting";
}

/**
 * "Your approved photo keeps showing" under a waiting photo: only over an approved one, and not
 * once the waiting photo could not be checked (it will never replace the approved one).
 */
export function approvedKeepsShowing(
  hasApproved: boolean,
  state: "checking" | "ready" | "failed",
): boolean {
  return hasApproved && state !== "failed";
}

/** The drop zone's label: "Upload a new photo" once one is approved. */
export function uploadLabelKey(hasApproved: boolean) {
  return hasApproved ? "console.staffPhoto.uploadNew" : "console.staffPhoto.upload";
}
