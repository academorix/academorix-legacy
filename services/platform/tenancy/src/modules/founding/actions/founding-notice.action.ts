import {
  foundingOffer,
  isAcademyPlanId,
  offerIsFree,
  offerNoticeDue,
  quotedPeriodMinor,
  type AcademyPlanId,
  type BillingInterval,
} from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { guard } from "#lib/errors";
import { publishAccountNotice } from "../../tenancy/services/account-notices.service";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { TenantPlanRow, TenantRow } from "../../../database/entities/entities";
import { offerNow } from "../services/founding-grants.service";
import { foundingTerms } from "../services/founding-terms.service";
import { getOrm } from "../../../database/orm";
import { livePlanOf, pricingQuoteOf } from "../../tenancy/actions/plans.action";
import { subscriptionRow } from "../../tenancy/functions/subscription-row.function";

/*
 * The founding offer's card request and first-charge notice (ACA-2135). A founding academy has no
 * card at sign-up: its plan record is a trial on the offer's plan running to the end of its free
 * months. Its owners and billing managers hear, at least `foundingOffer.noticeDays` (default 30)
 * before the free months end, that they end, that a card is needed to stay on the plan, when the
 * first charge falls and the list price it will be. Two cases, one notice:
 *
 *   no subscription yet    the end of the free period is the plan record's trial end; the notice
 *                          asks for a card. Without one, the trial rule applies at the end
 *                          (plans.ts `trialSweep`: read-only until a plan is paid), never a charge.
 *   card added (checkout)  Stripe's trial runs to the first charge (billing.ts); the notice names it,
 *                          on whichever plan the academy chose (the offer's plan or another).
 *
 * Sent once per free period (`offer_notice_sent_at`; an operator's extension clears it, ops.ts)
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
 * The notice due for the academy `em` is bound to, or null: a free founding offer whose free period
 * ends within the notice period (plus the margin) and whose notice has not gone out. The end is the
 * plan record's trial end while no subscription runs (no card yet), else the trialing
 * subscription's own trial end (the first charge) at its own plan's price, whatever the plan.
 */
async function dueNotice(em: EntityManager, now: Date): Promise<FoundingNotice | null> {
  const row = await em.findOne(TenantPlanRow, {});
  if (!row?.offer || !row.offerGrantedAt || row.offerNoticeSentAt) return null;
  const o = foundingOffer(row.offer, await foundingTerms());
  if (!o || !offerIsFree(o)) return null;
  const sub = await subscriptionRow(em);
  // No card yet (no subscription running): the free period ends with the plan record's trial.
  if (!livePlanOf(sub)) {
    if (row.status !== "trialing" || !row.trialEndsAt || !isAcademyPlanId(row.plan)) return null;
    const plan = row.plan;
    const endsAt = new Date(row.trialEndsAt);
    if (now.getTime() >= endsAt.getTime()) return null;
    if (!offerNoticeDue(o, endsAt, null, now)) return null;
    const quote = await pricingQuoteOf(em, sub, now);
    // ACA-1543: priced from the billing catalogue the quote came from, never the code's books.
    const cat = await billingCatalogue(now);
    // The plan's monthly list price: what a monthly subscription charges first.
    return {
      firstChargeAt: endsAt,
      plan,
      interval: null,
      amountMinor: quotedPeriodMinor(quote, plan, "month", cat.versions),
      currency: quote.currency,
    };
  }
  // Any trialing subscription of a founding academy, whatever its plan: it carries its own trial
  // end (the first charge) and is priced at its own plan (the pilot agreement promises the notice
  // before the first charge, not only on the offer's plan).
  if (!sub || sub.status !== "trialing" || !sub.trial_end || !isAcademyPlanId(sub.plan))
    return null;
  const plan = sub.plan;
  const firstChargeAt = new Date(sub.trial_end);
  if (now.getTime() >= firstChargeAt.getTime()) return null;
  if (!offerNoticeDue(o, firstChargeAt, null, now)) return null;
  const quote = await pricingQuoteOf(em, sub, now);
  const cat = await billingCatalogue(now);
  const interval = sub.billing_interval ?? null;
  return {
    firstChargeAt,
    plan,
    interval,
    amountMinor: interval ? quotedPeriodMinor(quote, plan, interval, cat.versions) : null,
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
