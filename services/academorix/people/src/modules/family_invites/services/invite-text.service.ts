import { warn } from "encore.dev/log";
import { notifications } from "~encore/clients";

import { authAs } from "#lib/synthetic-auth";
import type { FamilyInviteEntity } from "../../../database/entities/entities";

/*
 * NS11: the invite's SMS / WhatsApp text, next to its email. Notifications decides everything
 * (the academy's switches, whether the channel is set up, quiet hours, STOP, quota, the hold for
 * an academy that isn't live) and reads the guardian's number itself at send time: the number the
 * academy entered for this guardian, or the one they verified. Called only where the email goes
 * (`deliver`), so a held invite sends no text either. Best effort: a failure never undoes the
 * invite. Kept out of `invites.ts` so that file changes by one line.
 */
export async function sendInviteText(
  tenantId: string,
  invite: Pick<FamilyInviteEntity, "id" | "guardianUserId" | "expiresAt">,
  joinUrl: string,
): Promise<string | null> {
  try {
    const r = await notifications.familyInviteText(
      {
        inviteId: invite.id,
        guardianUserId: invite.guardianUserId as string,
        joinUrl,
        expiresAt: invite.expiresAt.toISOString(),
      },
      { authData: authAs({ tenantID: tenantId, name: "Family invites" }) },
    );
    return r.channel;
  } catch (e) {
    warn("family invite text not queued", {
      invite: invite.id,
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}
