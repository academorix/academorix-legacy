import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * Payers' Stripe Customers (`stripe_customers`, RLS on the tenant): a SetupIntent saves a card
 * to the Customer and off-session PaymentIntents charge it. Ids only.
 */

/** The payer's Stripe Customer ref, if one was created (inside withTenant). */
export async function customerRefOf(em: EntityManager, userId: string): Promise<string | null> {
  const rows = await em.execute<{ customer_ref: string }[]>(
    `SELECT customer_ref FROM stripe_customers
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND user_id = ?`,
    [fromPublicId("user", userId)],
  );
  return rows[0]?.customer_ref ?? null;
}
