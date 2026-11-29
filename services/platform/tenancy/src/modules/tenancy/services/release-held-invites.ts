import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

/*
 * V6: Mark live (the owner's Go live in readiness.ts, an operator's Mark live in ops.ts) sends
 * every family invite held while the academy was in setup mode. People does the work; a failure
 * here is logged and never fails Mark live: what stays held is counted on the go-live page and
 * sent with "Send invites now" (`POST /people/invites/send-held`).
 */
export async function releaseHeldInvitesOnLive(
  tenantId: string,
): Promise<{ sent: number; remaining: number } | null> {
  try {
    return await people.releaseHeldInvites({ tenantId });
  } catch (e) {
    warn("held family invites not released at go-live", {
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}
