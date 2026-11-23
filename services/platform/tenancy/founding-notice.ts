import {
  foundingOffer,
  offerIsFree,
  offerNoticeDue,
  quotedPeriodMinor,
  type AcademyPlanId,
  type BillingInterval,
} from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { guard } from "../../lib/errors";
import { publishAccountNotice } from "./account-notices";
import { TenantPlanRow, TenantRow } from "./entities";
import { offerNow } from "./founding-grants";
import { foundingTerms } from "./founding-terms";
import { getOrm } from "./orm";
import { pricingQuoteOf } from "./plans";
import { subscriptionRow } from "./subscription-row";

/*
 * The founding offer's first-charge notice (ACA-2135). A Founding Academy's subscription runs on
 * Stripe's trial to the first charge after its free months (billing.ts); its owners and billing
 * managers hear, at least `foundingOffer.noticeDays` (default 30) before that charge, when it falls,
 * on which plan, and the list price it will be. Sent once per academy (`offer_notice_sent_at`)
 * through the account-notice topic: in-app plus the `event-notice` email.
 *
 *   POST /internal/tenancy/founding-notice-sweep   the hourly cron body (jobs.ts)
 *
 * The sweep sends the notice a day before the notice period opens (`OFFER_NOTICE_MARGIN_DAYS`), so
 * a missed run never shortens it; an academy that subscribes inside the period gets the notice at
 * checkout, and its trial runs a full notice period past it.
 */

export interface FoundingNotice {
  firstChargeAt: Date;
  plan: AcademyPlanId;
  interval: BillingInterval | null;
  /** The first charge (list price for the period), integer minor units; null when unknown. */
  amountMinor: number | null;
  currency: string | null;
}

/**
 * Stamp the notice and tell the academy, once: only the call that stamps it publishes (two
 * concurrent senders cannot both tell). Answers whether this call sent it.
 */
export async function sendFoundingNotice(tenantId: string, n: FoundingNotice): Promise<boolean> {
  const stamped = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ n: number }[]>(
      `UPDATE tenant_plans SET offer_notice_sent_at = now(), updated_at = now()
        WHERE offer_notice_sent_at IS NULL
      RETURNING 1 AS n`,
    ),
  );
  if (stamped.length === 0) return false;
  const chargeAt = n.firstChargeAt.toISOString();
  await publishAccountNotice(tenantId, {
    dedupeKey: `founding-first-charge:${tenantId}:${chargeAt}`,
    audience: "billing",
    kind: "founding_first_charge",
    plan: n.plan,
    trialEndsAt: chargeAt,
    ...(n.amountMinor !== null && n.currency
      ? { amountMinor: n.amountMinor, currency: n.currency }
      : {}),
  });
  return true;
}

/**
 * The notice due for the academy `em` is bound to, or null: a free founding offer on a subscription
 * still in its trial on the offer's plan, whose trial end (the first charge) is within the notice
 * period and whose notice has not gone out.
 */
async function dueNotice(em: EntityManager, now: Date): Promise<FoundingNotice | null> {
  const row = await em.findOne(TenantPlanRow, {});
  if (!row?.offer || !row.offerGrantedAt || row.offerNoticeSentAt) return null;
  const o = foundingOffer(row.offer, await foundingTerms());
  if (!o || !offerIsFree(o)) return null;
  const sub = await subscriptionRow(em);
  if (!sub || sub.status !== "trialing" || !sub.trial_end || sub.plan !== o.plan) return null;
  const firstChargeAt = new Date(sub.trial_end);
  if (now.getTime() >= firstChargeAt.getTime()) return null;
  if (!offerNoticeDue(o, firstChargeAt, null, now)) return null;
  const quote = await pricingQuoteOf(em, sub, now);
  const interval = sub.billing_interval ?? null;
  return {
    firstChargeAt,
    plan: o.plan,
    interval,
    amountMinor: interval ? quotedPeriodMinor(quote, o.plan, interval) : null,
    currency: quote.currency,
  };
}

/** The hourly sweep: every founding academy whose notice is due hears once. Demo academies are left out. */
export const foundingNoticeSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/founding-notice-sweep" },
  async (): Promise<{ sent: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const now = offerNow();
      const tenantIds = await withGlobal(orm, async (em) =>
        (await em.find(TenantRow, { isDemo: false }, { fields: ["id"] })).map(
          (t) => t.id as string,
        ),
      );
      let sent = 0;
      for (const tenantId of tenantIds) {
        const due = await withTenant(orm, { tenantID: tenantId }, (em) => dueNotice(em, now));
        if (due && (await sendFoundingNotice(tenantId, due))) sent += 1;
      }
      return { sent };
    }),
);
