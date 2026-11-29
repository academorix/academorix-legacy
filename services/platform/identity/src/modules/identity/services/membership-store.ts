import { fromPublicId } from "@academorix/db";
import { error } from "encore.dev/log";
import type { EntityManager } from "@mikro-orm/postgresql";

import { MembershipRow, type Membership } from "../../../database/entities/entities";
import { emailVerified } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Memberships are read before a tenant is active (switcher, switch-tenant check), so their
 * RLS policy admits two keys: the active tenant, or the row's own user. `withUser` sets the
 * second one — from AuthData.userID, never from input.
 */
export async function withUser<T>(
  userID: string,
  fn: (em: EntityManager) => Promise<T>,
): Promise<T> {
  const orm = await getOrm();
  return orm.em.fork({ clear: true }).transactional(async (em) => {
    await em.execute("select set_config('app.user_id', ?, true)", [fromPublicId("user", userID)]);
    return fn(em);
  });
}

export function activeMembershipsOf(userID: string): Promise<Membership[]> {
  return withUser(userID, (em) =>
    em.find(
      MembershipRow,
      { userId: userID as never, status: "active" },
      { orderBy: { createdAt: "asc" } },
    ),
  );
}

export function membershipOf(userID: string, tenantID: string): Promise<Membership | null> {
  return withUser(userID, (em) =>
    em.findOne(MembershipRow, {
      userId: userID as never,
      tenantId: tenantID as never,
      status: "active",
    }),
  );
}

/**
 * Email verified: tell each academy holding a `pending` membership (people). The membership is
 * NOT activated here: people's handler re-runs afterGuardianLinked, whose addMembership activates
 * it only if the person still has a child there. Nothing is lost on a failed publish (the row
 * stays pending, inert; at-least-once delivery retries the handler); a failure is logged and
 * never fails the verify request.
 */
export async function activatePendingMemberships(userID: string): Promise<void> {
  try {
    const tenants = await withUser(userID, async (em) =>
      (await em.find(MembershipRow, { userId: userID as never, status: "pending" })).map(
        (r) => r.tenantId as string,
      ),
    );
    for (const tenantId of tenants)
      await emailVerified
        .publish({
          version: 1,
          dedupeKey: `email.verified:${userID}:${tenantId}`,
          userId: userID,
          tenantId,
          occurredAt: new Date().toISOString(),
        })
        .catch((err) => error("email-verified publish failed", { tenantId, err: String(err) }));
  } catch (err) {
    error("activating pending memberships failed", { err: String(err) });
  }
}
