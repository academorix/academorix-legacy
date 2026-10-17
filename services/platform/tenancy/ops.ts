import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";
import { planOf } from "./plans";
import { subscriptionRow } from "./subscription-row";

/*
 * Internal, for the ops console (ADR-0015, Subscriptions module): every academy's plan state and
 * its Stripe Billing record — no person, no Stripe customer / subscription id. The registry is
 * global; each academy's plan and subscription are read inside that academy's own tenant context
 * (RLS), one at a time. The Support Service checks the Operator Flag + second factor before
 * calling; this endpoint is not exposed.
 */

export interface OpsSubscriptionEntry {
  tenantId: string;
  name: string;
  slug: string;
  /** The App Store review academy (`tenants.is_demo`): not a customer. */
  isDemo: boolean;
  plan: string | null;
  /** trialing · active · read_only (the clock wins over a stored trial). */
  planStatus: string | null;
  trialEndsAt: string | null;
  /** Stripe Billing: interval and subscription status; null before checkout. */
  interval: string | null;
  billingStatus: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  lastPaymentFailedAt: string | null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export const opsSubscriptions = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/subscriptions" },
  async (req: { limit?: number }): Promise<{ subscriptions: OpsSubscriptionEntry[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const limit = Math.min(Math.max(req.limit ?? 500, 1), 500);
      // shortcut: one tenant context per academy (as operator-directory); a read model once >500 academies.
      const rows = await withGlobal(orm, (em) =>
        em.find(TenantRow, {}, { orderBy: { name: "asc" }, limit }),
      );
      const subscriptions: OpsSubscriptionEntry[] = [];
      for (const t of rows) {
        const id = t.id as string;
        const extra = await withTenant(orm, { tenantID: id }, async (em) => ({
          plan: await planOf(em),
          sub: await subscriptionRow(em),
        })).catch(() => ({ plan: null, sub: null }));
        subscriptions.push({
          tenantId: id,
          name: t.name,
          slug: t.slug,
          isDemo: t.isDemo,
          plan: extra.sub?.plan ?? extra.plan?.plan ?? null,
          planStatus: extra.plan?.status ?? null,
          trialEndsAt: iso(extra.plan?.trialEndsAt),
          interval: extra.sub?.billing_interval ?? null,
          billingStatus: extra.sub?.status ?? null,
          currentPeriodEnd: iso(extra.sub?.current_period_end),
          cancelAtPeriodEnd: extra.sub?.cancel_at_period_end ?? false,
          lastPaymentFailedAt: iso(extra.sub?.last_payment_failed_at),
        });
      }
      return { subscriptions };
    }),
);
