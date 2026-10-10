import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import { MembershipRow, type Membership } from "./entities";
import { emailVerified } from "./events";
import { getOrm } from "./orm";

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

/** Email verified: activate the user's `pending` memberships and tell each academy (people). */
export async function activatePendingMemberships(userID: string): Promise<void> {
  const tenants = await withUser(userID, async (em) => {
    const rows = await em.find(MembershipRow, { userId: userID as never, status: "pending" });
    for (const r of rows) r.status = "active";
    await em.flush();
    return rows.map((r) => r.tenantId as string);
  });
  for (const tenantId of tenants)
    await emailVerified.publish({ version: 1, userId: userID, tenantId });
}
