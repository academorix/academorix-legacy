/*
 * Family invites, staff side (spec 052, TASKLIST 4.6): the "Families to chase" list and the
 * resend / revoke / paper-form actions, over people's `invites.ts`. The invitee side (preview,
 * accept, decline) belongs to the join flow, not this interface.
 */

import type { Idempotent } from "../idempotency";

/** `held`: created by an import that held the emails; sent later (`sendHeldFamilyInvites`). */
export type FamilyInviteStatus = "held" | "sent" | "accepted" | "revoked" | "expired";

export interface FamilyInviteView {
  id: string;
  kind: "guardian" | "athlete_self";
  status: FamilyInviteStatus;
  channel: "email" | "paper";
  guardianUserId: string;
  guardianName: string;
  guardianEmail: string;
  athleteIds: readonly string[];
  athleteNames: readonly string[];
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  resendCount: number;
  paperReason: string | null;
}

/**
 * What the console says up front when staff open a guardian's return (people
 * `GET /people/invites/:id/readmission`, `confirmTier`; ACA-2769 k2 ADDITIONS (1)): the normal
 * confirm permission is enough, the return needs the academy's safeguarding lead, or the academy
 * has no safeguarding lead yet. The server's answer; a screen never works it out.
 */
export type GuardianReturnConfirmTier = "standard" | "safeguarding_lead" | "no_safeguarding_lead";

export interface FamilyInvitesApi {
  /** `GET /people/invites/to-chase` — open after two days or expired, oldest first. */
  familiesToChase(): Promise<{ invites: readonly FamilyInviteView[] }>;
  /** New token, new 7 days (max 5 a day per invite). */
  resendFamilyInvite(input: Idempotent & { id: string }): Promise<FamilyInviteView>;
  revokeFamilyInvite(input: Idempotent & { id: string }): Promise<FamilyInviteView>;
  /** Paper-form mode: the guardian signed at the desk; the reason is required and audited. */
  confirmFamilyInviteOnPaper(
    input: Idempotent & { id: string; reason: string },
  ): Promise<FamilyInviteView>;
}
