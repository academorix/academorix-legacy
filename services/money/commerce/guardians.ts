import { warn } from "encore.dev/log";
import { people } from "~encore/clients";

/*
 * Billing day 1 (review H1 / M1 / L4, re-review M): who may pay for a child's booking. People
 * decides; an unreadable answer is "no" (a payer is never guessed).
 */

async function payerFacts(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<{ guardian: boolean; self: boolean }> {
  try {
    return await people.payerAllowed({ tenantId, userId, athleteId });
  } catch (e) {
    warn("payer check unreadable; payer refused", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return { guardian: false, self: false };
  }
}

/**
 * May `userId` be NAMED the payer for `athleteId` (a desk booking, a trial)? Only a guardian of the
 * child whose link is active or still pending — never a suspended link, never anyone else.
 */
export async function isPayingGuardian(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<boolean> {
  return (await payerFacts(tenantId, userId, athleteId)).guardian;
}

/**
 * May the caller pay for this child's booking themself? A paying guardian (as above) or the
 * athlete's own login. A staff member booking as themself (a waitlist offer they joined for a
 * child) is neither: they book without a payer and the family pays on acceptance.
 */
export async function mayPayFor(
  tenantId: string,
  userId: string,
  athleteId: string,
): Promise<boolean> {
  const f = await payerFacts(tenantId, userId, athleteId);
  return f.guardian || f.self;
}
