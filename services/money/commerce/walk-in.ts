import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { getOrm } from "./orm";

/*
 * The synthetic walk-in payer (front-desk day passes, one per academy). It is a `usr_…` id that
 * is NOT an identity user: orders / invoices accept it without a lookup (commerce never looks
 * a payer up), there is no family account, dunning skips it, and it is labelled
 * "Walk-in customer". Front-desk asks for it here instead of inventing its own.
 */

export const WALK_IN_LABEL = "Walk-in customer";

/** The academy's walk-in payer id, or null when none was created (inside withTenant). */
export async function walkInPayerOf(em: EntityManager): Promise<string | null> {
  const rows = await em.execute<{ user_id: string }[]>(
    `SELECT user_id::text AS user_id FROM walk_in_payers
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return rows[0] ? toPublicId("user", rows[0].user_id) : null;
}

/** The academy's walk-in payer, created on first use (inside a write's transaction). */
export async function ensureWalkInPayer(em: EntityManager): Promise<string> {
  await em.execute(
    `INSERT INTO walk_in_payers (tenant_id, user_id, label, created_at)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, now())
     ON CONFLICT (tenant_id) DO NOTHING`,
    [fromPublicId("user", newPublicId("user")), WALK_IN_LABEL],
  );
  return (await walkInPayerOf(em))!;
}

/** Whether a payer is the academy's walk-in payer (inside withTenant). */
export async function isWalkInPayer(em: EntityManager, payerUserId: string): Promise<boolean> {
  return (await walkInPayerOf(em)) === payerUserId;
}

/**
 * Internal: the academy's walk-in payer, created on first use. `proposedUserId` adopts the id a
 * caller already stored (front-desk's existing `walk_in_payer_user_id`) so history keeps one
 * payer; it is ignored once the academy has one.
 */
export const walkInPayer = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/commerce/walk-in-payer",
    tags: ["writes-as-caller"],
  },
  async (req: { proposedUserId?: string | null }): Promise<{ userId: string; label: string }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.proposedUserId) fromPublicId("user", req.proposedUserId);
      return withTenant(await getOrm(), a, async (em) => {
        const proposed = req.proposedUserId ?? newPublicId("user");
        await em.execute(
          `INSERT INTO walk_in_payers (tenant_id, user_id, label, created_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, now())
           ON CONFLICT (tenant_id) DO NOTHING`,
          [fromPublicId("user", proposed), WALK_IN_LABEL],
        );
        return { userId: (await walkInPayerOf(em))!, label: WALK_IN_LABEL };
      });
    }),
);

/**
 * Internal: display labels commerce itself knows for payers — today only the walk-in payer
 * ("Walk-in customer"). Real payers are named by identity; callers merge the two.
 */
export const payerLabels = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/payer-labels" },
  async (req: { userIds: string[] }): Promise<{ labels: { userId: string; label: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const walkIn = await withTenant(await getOrm(), a, (em) => walkInPayerOf(em));
      return {
        labels:
          walkIn && req.userIds.includes(walkIn) ? [{ userId: walkIn, label: WALK_IN_LABEL }] : [],
      };
    }),
);
