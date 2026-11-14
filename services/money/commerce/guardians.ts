import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

/**
 * Billing day 1 (review H1 / M1 / L4): may `userId` be named the payer for `athleteId`? Only a
 * guardian of the child whose link is active or still pending (added by the desk, invite not yet
 * claimed) — never a suspended link, never anyone else. People decides; an unreadable answer is
 * "no" (a payer is never guessed).
 */
export async function isPayingGuardian(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<boolean> {
  try {
    const { links } = await people.guardianChildrenInternal({
      tenantId,
      userId,
      includePending: true,
    });
    return links.some((l) => l.athleteId === athleteId);
  } catch (e) {
    warn("guardian links unreadable; payer refused", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return false;
  }
}
