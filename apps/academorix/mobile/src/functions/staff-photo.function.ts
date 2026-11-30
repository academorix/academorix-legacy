import {
  isApiError,
  stableErrorCode,
  type MyStaffPhoto,
  type StaffPhotoLink,
} from "@academorix/api";
import { staffPhotoShownFor, type Persona } from "@academorix/domain";

import type { Tone } from "@/src/components/ui/pill";

import type { AcademorixMessageKey } from "../types/message.type";

/*
 * Staff official photos on the phone (owner decision 2026-11-14; apps/academorix/docs/src/internal/standards/ui.md "Avatars" ›
 * "Staff official photos"). Pure rules for `StaffAvatar` and the "Official photo" sheet, so the
 * states are unit-tested without a device. The server decides who is staff (`eligible`) and which
 * photo anyone may see (the links answer); nothing here grants or recomputes access.
 */

/** Personas that are a staff role: only these show the member's own official photo. */
export function isStaffPersona(persona: Persona | null | undefined): boolean {
  return persona === "coach" || persona === "staff";
}

/**
 * Whether an avatar asks for an official photo at all: only for a person drawn in a staff role,
 * with a login. Guardians and athletes never do (their avatar stays the character), so no request
 * is made for them.
 */
export function staffPhotoWanted(
  role: string | null | undefined,
  userId: string | null | undefined,
): boolean {
  return !!userId && staffPhotoShownFor(role);
}

/**
 * What a staff avatar draws: the approved photo (with the verified mark) when the links answer
 * has one for this person, else the character (`photoUrl: null`). The image component still
 * falls back to the character, without the mark, when the photo fails to load.
 */
export function staffAvatarSource(input: {
  role: string | null | undefined;
  userId: string | null | undefined;
  link: StaffPhotoLink | null | undefined;
}): { photoUrl: string | null; verified: boolean } {
  if (!staffPhotoWanted(input.role, input.userId) || !input.link?.url)
    return { photoUrl: null, verified: false };
  if (input.link.userId !== input.userId) return { photoUrl: null, verified: false };
  return { photoUrl: input.link.url, verified: true };
}

/** The status chip on Me and on the sheet: an icon and a word, never colour alone. */
export function staffPhotoPill(data: Pick<MyStaffPhoto, "status" | "approved">): {
  tone: Tone;
  labelKey: AcademorixMessageKey;
} {
  switch (data.status) {
    case "approved":
      return { tone: "success", labelKey: "staffPhoto.status.approved" };
    case "pending":
      // A new photo waits while an approved one keeps showing: still "waiting", not "needed".
      return { tone: data.approved ? "neutral" : "warning", labelKey: "staffPhoto.status.pending" };
    case "rejected":
      return { tone: "danger", labelKey: "staffPhoto.status.rejected" };
    default:
      return { tone: "warning", labelKey: "staffPhoto.needed" };
  }
}

/** The waiting photo's line: being checked, waiting for approval, or failed the check. */
export type WaitingState = "checking" | "waiting" | "failed";

/** Everything the "Official photo" sheet shows, derived from `GET /tenancy/staff/me/photo`. */
export interface MyStaffPhotoView {
  /** False: the member holds no staff role here (the sheet shows "not found", no controls). */
  eligible: boolean;
  pill: { tone: Tone; labelKey: AcademorixMessageKey };
  /** The approved photo (1024 px link), shown with the verified mark. */
  approvedUrl: string | null;
  /** The waiting photo: its state, and its link once checked. Shown only to its owner. */
  waiting: { state: WaitingState; url: string | null } | null;
  /** The reviewer's reason for the last rejection (cleared by the next photo). */
  rejectedReason: string | null;
  /** Block mode and no approved photo: no new team or session until one is approved. */
  blockNotice: boolean;
  /** A waiting photo can be withdrawn by its owner; an approved one cannot. */
  canWithdraw: boolean;
  /** Re-read soon: the waiting photo is still being checked (scan + copy). */
  pollWhileChecking: boolean;
}

export function myStaffPhotoView(d: MyStaffPhoto): MyStaffPhotoView {
  const waiting = d.pending
    ? {
        state: (d.pending.state === "ready"
          ? "waiting"
          : d.pending.state === "failed"
            ? "failed"
            : "checking") as WaitingState,
        url: d.pending.state === "ready" ? d.pending.url : null,
      }
    : null;
  return {
    eligible: d.eligible,
    pill: staffPhotoPill(d),
    approvedUrl: d.approved?.url ?? null,
    waiting,
    rejectedReason: d.rejection?.reason ?? null,
    blockNotice: d.mode === "block" && !d.approved,
    canWithdraw: d.eligible && !!d.pending,
    pollWhileChecking: waiting?.state === "checking",
  };
}

/**
 * A failed send or withdraw: `aborted` (something changed meanwhile) and
 * `tenancy_staff_photo_changed` mean the sheet re-reads the photo before anything else.
 */
export function staffPhotoFailure(e: unknown): { reload: boolean } {
  return {
    reload: isApiError(e, "aborted") || stableErrorCode(e) === "tenancy_staff_photo_changed",
  };
}
