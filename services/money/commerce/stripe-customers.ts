import { fromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

/*
 * Payers' Stripe Customers (`stripe_customers`, RLS on the tenant): one per payer × Stripe account
 * (direct charges: a Customer and its saved cards live on the academy's connected account; ''
 * is the platform account). A SetupIntent saves a card to it and off-session PaymentIntents
 * charge it. Ids only.
 */

/** The payer's Stripe Customer ref on `accountRef` (null: platform), if one was created (inside withTenant). */
export async function customerRefOf(
  em: EntityManager,
  userId: string,
  accountRef: string | null,
): Promise<string | null> {
  const rows = await em.execute<{ customer_ref: string }[]>(
    `SELECT customer_ref FROM stripe_customers
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND user_id = ? AND account_ref = ?`,
    [fromPublicId("user", userId), accountRef ?? ""],
  );
  return rows[0]?.customer_ref ?? null;
}
