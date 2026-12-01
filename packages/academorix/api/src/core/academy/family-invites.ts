/**
 * Family invites, the invitee's side (`services/academorix/academy/people/src/modules/family_invites/actions/invites.action.ts`). A guardian or an adult
 * athlete opens `/join/<token>`; the public preview names the academy and the masked address, then
 * the signed-in account accepts, or declines with "This isn't me". Wire shapes mirror the backend.
 */

import type { Idempotent } from "../idempotency";

export interface InvitePreview {
  inviteId: string;
  academyName: string;
  academyLogoUrl: string | null;
  /** The invited address, masked (`m•••@example.com`). */
  maskedEmail: string;
  /** guardian | athlete_self */
  kind: string;
  expiresAt: string;
}

export interface MyInvite extends InvitePreview {
  tenantId: string;
  childCount: number;
}

export interface InviteAccepted {
  inviteId: string;
  tenantId: string;
  athleteIds: string[];
  /** active | pending_confirmation (the account's address isn't verified yet). */
  status: string;
}

export interface FamilyInviteeApi {
  /** Public (no session). An unknown, expired, revoked or used token rejects with `not_found`. */
  previewFamilyInvite(token: string): Promise<InvitePreview>;
  myFamilyInvites(): Promise<{ invites: MyInvite[] }>;
  acceptFamilyInvite(
    input: Idempotent & { id: string; dateOfBirth?: string },
  ): Promise<InviteAccepted>;
  /** "This isn't me": revokes the invite and removes the pending links made for the address. */
  declineFamilyInvite(input: Idempotent & { id: string }): Promise<{ declined: boolean }>;
}
