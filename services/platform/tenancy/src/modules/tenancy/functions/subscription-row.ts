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
  /** The pinned price-book quote (row 20.17); null until first quoted. */
  billing_country: string | null;
  price_book: string | null;
  price_book_version: number | null;
  currency: string | null;
  /** Row 2.71: the first failed renewal still unpaid, the stage the sweep applied, an operator hold. */
  unpaid_since: Date | null;
  dunning_stage: "read_only" | "suspended" | null;
  dunning_hold_until: Date | null;
  /** Ops review (row 20.17): `country_mismatch` until an operator resolves it. */
  review_flag: "country_mismatch" | null;
  review_note: string | null;
  /** When the billing record was opened (checkout started); not a payment date. */
  created_at: Date;
  /** L13: when the last subscription checkout was opened (a session lives 24 hours). */
  checkout_opened_at: Date | null;
  /**
   * ACA-2135: an operator's coupon (Stripe coupon id), its terms, and when it reached a running
   * subscription (null = waiting for the first checkout, which applies it).
   */
  coupon_ref: string | null;
  coupon_percent_off: number | null;
  coupon_months: number | null;
  coupon_applied_at: Date | null;
};

export async function subscriptionRow(em: EntityManager): Promise<SubscriptionRow | null> {
  const rows = await em.execute<SubscriptionRow[]>(
    `SELECT customer_ref, subscription_ref, item_ref, plan, billing_interval, status,
            current_period_end, cancel_at_period_end, trial_end, last_payment_failed_at,
            provider_event_at, billing_country, price_book, price_book_version, currency,
            unpaid_since, dunning_stage, dunning_hold_until,
            review_flag, review_note, created_at, checkout_opened_at,
            coupon_ref, coupon_percent_off, coupon_months, coupon_applied_at
       FROM tenant_subscriptions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return rows[0] ?? null;
}
