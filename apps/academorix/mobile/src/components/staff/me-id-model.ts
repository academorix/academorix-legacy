/*
 * Staff ID model (C-wallet-tickets): plain functions, no React, so a node test can read them.
 *
 * GATED. The server has no staff ID pass kind (`WalletPassKind` is membership only), no gate
 * credential and no role or valid-until read for it (see the report). Nothing here reads the
 * server; the pieces take these facts as props and wait for data.
 *
 * What a staff ID carries: the member's name, their role in this academy, the academy, the status,
 * and the approved official photo with the verified mark (a signed link the screen holds in memory,
 * never stored, never a fact below). NEVER a date of birth, an address, a phone number or medical
 * data. A member with no approved photo shows their drawn character and says so: the ID never
 * borrows another picture (a social sign-in image is not an official photo).
 */
import type { AvatarRole } from "@academorix/domain";

import type { AcademorixMessageKey } from "@/src/types/message.type";

/** Where the ID stands: working, paused by the academy, or ended. */
export type StaffIdStatus = "active" | "suspended" | "ended";

/** The member's official photo: approved (shown with the mark), waiting for approval, or none. */
export type StaffIdPhoto = "approved" | "waiting" | "none";

/** The facts a staff ID shows. Nothing else is ever drawn on it. */
export interface StaffIdFacts {
  firstName: string;
  lastName: string;
  /** The member's login id, only to pick the character's tint (never drawn as text). */
  seed: string;
  /** The character the member built; absent = the role's default character. */
  avatar?: unknown;
  /** The member's staff role, for the character shown without a photo. */
  role: AvatarRole;
  /** The role as the academy names it ("Head coach"); the caller translates or takes it from the server. */
  roleLabel: string;
  academyName: string;
  /** The last day the ID is valid (ISO date), or null when the server does not say. */
  validUntil: string | null;
  status: StaffIdStatus;
}

/** Choose the facts from whatever the caller has; the output has only these keys. */
export function staffIdFacts(input: {
  firstName: string;
  lastName: string;
  userId: string;
  avatar?: unknown;
  role: AvatarRole;
  roleLabel: string;
  academyName: string;
  validUntil?: string | null;
  status?: StaffIdStatus;
}): StaffIdFacts {
  return {
    firstName: input.firstName,
    lastName: input.lastName,
    seed: input.userId,
    avatar: input.avatar,
    role: input.role,
    roleLabel: input.roleLabel,
    academyName: input.academyName,
    validUntil: input.validUntil ?? null,
    status: input.status ?? "active",
  };
}

/**
 * The gate display (a bright panel with the code the reader scans) is offered only for a working
 * ID that has a code from the server. Whether the member may enter is the reader's and the
 * server's call, never this screen's.
 */
export function gateOffered(status: StaffIdStatus, code: string | null | undefined): boolean {
  return status === "active" && !!code;
}

export const STAFF_ID_STATUS_KEY: Record<StaffIdStatus, AcademorixMessageKey> = {
  active: "mobile.staffId.status.active",
  suspended: "mobile.staffId.status.suspended",
  ended: "mobile.staffId.status.ended",
};

/** The sentence under an ID that does not work, per status. */
export const STAFF_ID_STOPPED_KEY: Record<
  Exclude<StaffIdStatus, "active">,
  AcademorixMessageKey
> = {
  suspended: "mobile.staffId.stopped.suspended",
  ended: "mobile.staffId.stopped.ended",
};
