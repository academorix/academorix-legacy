import { toPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { emailVerified } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * Safety net for the verify hook (membership-store.ts), which only logs a failed publish: any
 * `pending` membership whose user has since verified gets `identity.email-verified` again.
 * People's handler is idempotent, so a repeat is harmless.
 */
export async function reconcilePendingMemberships(): Promise<{ republished: number }> {
  const orm = await getOrm();
  // guard-queries: global the reconcile sweep spans academies under the app.reconcile policy flag set in this transaction.
  const rows = await orm.em.fork({ clear: true }).transactional(async (em) => {
    await em.execute("select set_config('app.reconcile', 'on', true)");
    return em.execute<{ user_id: string; tenant_id: string }[]>(
      `SELECT m.user_id, m.tenant_id FROM memberships m JOIN "user" u ON u.id = m.user_id::text
        WHERE m.status = 'pending' AND u."emailVerified" ORDER BY m.created_at, m.id LIMIT 200`,
    );
  });
  let republished = 0;
  for (const r of rows) {
    const userId = toPublicId("user", r.user_id);
    const tenantId = toPublicId("tenant", r.tenant_id);
    try {
      await emailVerified.publish({
        version: 1,
        dedupeKey: `email.verified:${userId}:${tenantId}`,
        userId,
        tenantId,
        occurredAt: new Date().toISOString(),
      });
      republished++;
    } catch (err) {
      error("email-verified reconcile publish failed", { tenantId, err: String(err) });
    }
  }
  return { republished };
}

export const pendingReconcile = api(
  { expose: false, method: "POST", path: "/internal/identity/pending-reconcile" },
  async (): Promise<{ republished: number }> => reconcilePendingMemberships(),
);
