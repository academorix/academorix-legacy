import { newPublicId, withTenant } from "@academorix/db";

import { GuardianLinkRow } from "../../academy/people/entities";
import { getOrm as peopleOrm } from "../../academy/people/orm";

/*
 * Test-only (never called by service code): guardian links in people for commerce's synthetic
 * athletes. A family pays for a booking only as a guardian of the child or as the athlete
 * (re-review M), so suites that book as `world.family` link their athletes first.
 */

/** Link `userId` as a guardian of each athlete (skips links that exist). */
export async function linkFamily(
  tenantId: string,
  userId: string,
  athleteIds: readonly string[],
  status: "active" | "pending_claim" | "suspended" = "active",
): Promise<void> {
  if (!athleteIds.length) return;
  await withTenant(await peopleOrm(), { tenantID: tenantId }, async (em) => {
    const have = new Set(
      (
        await em.find(GuardianLinkRow, {
          userId: userId as never,
          athleteId: { $in: [...athleteIds] as never[] },
        })
      ).map((r) => r.athleteId as string),
    );
    const now = new Date();
    for (const athleteId of new Set(athleteIds))
      if (!have.has(athleteId))
        em.create(GuardianLinkRow, {
          tenantId: tenantId as never,
          athleteId: athleteId as never,
          userId: userId as never,
          relationship: "guardian",
          isPrimary: false,
          order: 0,
          consents: {} as never,
          consentLog: [] as never,
          custodyNote: null,
          canPickUp: true,
          communication: {} as never,
          status,
          createdAt: now,
          updatedAt: now,
        });
    await em.flush();
  });
}

/**
 * `n` fresh athletes already linked to `userId`, handed out one by one (`next()`); a fresh unlinked
 * id once the pool runs out.
 */
export async function linkedAthletes(
  tenantId: string,
  userId: string,
  n = 16,
): Promise<{ next: () => string }> {
  const pool = Array.from({ length: n }, () => newPublicId("athlete"));
  await linkFamily(tenantId, userId, pool);
  return { next: () => pool.shift() ?? newPublicId("athlete") };
}
