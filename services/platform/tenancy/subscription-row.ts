import type { AcademyPlanId, BillingInterval } from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

/** The academy's Stripe Billing record (`tenant_subscriptions`, RLS) — read by billing and plans. */
export type SubscriptionRow = {
  customer_ref: string;
  subscription_ref: string | null;
  item_ref: string | null;
  plan: AcademyPlanId | null;
  billing_interval: BillingInterval | null;
  status: string | null;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  trial_end: Date | null;
  last_payment_failed_at: Date | null;
  provider_event_at: Date | null;
};

export async function subscriptionRow(em: EntityManager): Promise<SubscriptionRow | null> {
  const rows = await em.execute<SubscriptionRow[]>(
    `SELECT customer_ref, subscription_ref, item_ref, plan, billing_interval, status,
            current_period_end, cancel_at_period_end, trial_end, last_payment_failed_at,
            provider_event_at
       FROM tenant_subscriptions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return rows[0] ?? null;
}
