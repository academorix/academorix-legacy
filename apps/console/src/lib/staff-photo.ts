import { staffPhotoShownFor, type StaffPhotoStatus } from "@academorix/domain";

// Relative (not `@/`): `scripts/staff-photo.test.mjs` runs this file under plain Node.
import { stableCodeOf } from "../components/platform/errors";
import type { Lifecycle } from "../components/platform/status";

/*
 * Staff official photos in the console (owner decision 2026-11-14; docs/standards/ui.md "Avatars"
 * › "Staff official photos"). Pure rules for `StaffAvatar`, the "Official photo" panel on My
 * profile and the review queue in Users and access › Photos, so `scripts/staff-photo.test.mjs`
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
  return (
    staffPhotoQueried(input.role, input.userId) && !!input.url && input.url !== input.failedUrl
  );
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
    default:
      return "other";
  }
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
export function photoToSend(
  file: UploadedPhoto | null | undefined,
  lastSent: string | null,
  opts: { waitForScan: boolean },
): string | null {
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
