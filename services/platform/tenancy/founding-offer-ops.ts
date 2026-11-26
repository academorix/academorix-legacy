import { confinedRole, tryFromPublicId, withTenant } from "@academorix/db";
import {
  TRIAL_DAYS,
  foundingOffer,
  isFoundingOfferKey,
  offerLockedUntil,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { coded, guard } from "../../lib/errors";
import {
  assertGrantable,
  clearTenantGrant,
  recordGrant,
  withOfferLock,
  type GrantTx,
} from "./founding-grants";
import { foundingTerms } from "./founding-terms";
import { getOrm } from "./orm";
import { offerWire, planOf, pricingQuoteOf } from "./plans";
import { subscriptionRow } from "./subscription-row";

/*
 * The founding offer from the operator's side (L13 review, finding 5 and item 7). Internal: the
 * Support Service checks the Operator Flag, the second factor and the roster's `support`
 * capability, validates the academy id against the directory, requires the reason and records the
 * audit before calling. Neither endpoint is exposed.
 *
 *   POST /internal/ops/tenancy/:id/offer-status    the offer the academy holds, as the operator
 *                                                  sees it (null without one)
 *   PUT  /internal/ops/tenancy/:id/founding-offer  set or clear the offer on an academy that has
 *                                                  not yet paid through checkout
 *
 * Setting checks the key and the places (`foundingOffer.places`, ACA-2135) under the offer's lock
 * (`withOfferLock`, the same lock invites and redemptions take), then writes the plan record and a
 * grant row in that one transaction. A trialing (or lapsed, read-only) academy becomes a founding
 * academy as sign-up makes one: the offer's plan, a trial to the end of its free months (never
 * shortened), no card asked for. Clearing removes both; a trial then ends at most the standard
 * trial length from now. Setting the key the
 * academy already holds changes nothing: the grant time, and so the 12-month lock, never restarts.
 * Amounts are integer minor units for the academy's own market; nothing here takes a price.
 */

/** The operator's view of an academy's founding offer. */
export interface OpsFoundingOfferStatus {
  key: string;
  /** True only while the offer applies to a checkout now (inside its free months). */
  applies: boolean;
  /**
   * Why it does not apply: `no_price_for_market` (no founding price set for this currency yet;
   * the academy is charged list price) or `lock_ended`; null when it applies.
   */
  notApplicable: "no_price_for_market" | "lock_ended" | null;
  /** ISO time the free months end (grant + `foundingOffer.freeMonths`); null without a grant time. */
  lockedUntil: string | null;
  /** The monthly price during the offer (minor units; 0 while free), or null without one. */
  monthly: { amountMinor: number; currency: string } | null;
  /** ACA-2135: when the first charge at list price falls (ISO), or null without a start date. */
  firstChargeAt: string | null;
  /** A subscription, or a checkout opened in the last 24 hours: the offer can't change now. */
  firstCheckoutDone: boolean;
}

/** The offer status of the tenant `em` is bound to; null without an offer (or a retired key). */
export async function offerStatusOf(
  em: EntityManager,
  now = new Date(),
): Promise<OpsFoundingOfferStatus | null> {
  const s = await planOf(em, now);
  if (!s?.offer) return null;
  const sub = await subscriptionRow(em);
  const quote = await pricingQuoteOf(em, sub, now);
  const w = offerWire(s.offer, quote, s.offerGrantedAt ?? null, now, await foundingTerms(), {
    noticeSentAt: s.offerNoticeSentAt ?? null,
    trialEnd: sub?.status === "trialing" ? (sub.trial_end ?? null) : null,
  });
  if (!w) return null;
  return {
    key: w.key,
    applies: w.applies,
    notApplicable: w.notApplicable,
    lockedUntil: w.lockedUntil,
    monthly: w.monthly,
    firstChargeAt: w.firstChargeAt,
    // L13 confirming read: a subscription, or a checkout opened in the last 24 hours (an open
    // Stripe Checkout session keeps its price that long). An abandoned checkout no longer blocks.
    firstCheckoutDone: checkoutHoldsPrice(sub, now),
  };
}

/** The academy's uuid, or not_found (also for a malformed id). */
function tenantUuid(id: string): string {
  const uuid = tryFromPublicId("tenant", id);
  if (!uuid) throw coded.notFound("tenancy_academy_not_found", "academy not found");
  return uuid;
}

export const opsFoundingOfferStatus = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/offer-status" },
  async (req: { id: string }): Promise<{ offer: OpsFoundingOfferStatus | null }> =>
    guard(async () => {
      tenantUuid(req.id);
      return {
        offer: await withTenant(await getOrm(), { tenantID: req.id }, (em) => offerStatusOf(em)),
      };
    }),
);

export const OFFER_LOCKED_BY_CHECKOUT_MESSAGE =
  "This academy has a subscription, or opened a subscription checkout in the last 24 hours, so its founding offer can't be set or cleared now. A checkout or subscription keeps the price it was started on; an unfinished checkout stops blocking 24 hours after it was opened.";

/** How long a Stripe Checkout session lives, and so keeps the price it was created with. */
export const CHECKOUT_HOLD_MS = 24 * 60 * 60 * 1000;

/**
 * L13 confirming read: the offer is fixed once the academy subscribes, or while a checkout opened
 * in the last 24 hours may still complete at its price. A customer or a pinned price book alone (an
 * abandoned checkout) does not block.
 */
export function checkoutHoldsPrice(
  sub: { subscription_ref?: string | null; checkout_opened_at?: Date | string | null } | null,
  now: Date,
): boolean {
  if (!sub) return false;
  if (sub.subscription_ref) return true;
  if (!sub.checkout_opened_at) return false;
  return now.getTime() - new Date(sub.checkout_opened_at).getTime() < CHECKOUT_HOLD_MS;
}

export const COUPON_DURING_TRIAL_MESSAGE =
  "A coupon can't be applied during a free trial: it would run out before the first charge. Apply it after the trial ends.";
export const COUPON_CHECKOUT_OPEN_MESSAGE =
  "This academy opened a subscription checkout in the last 24 hours that has not finished, and that checkout would not carry the coupon. Apply the coupon once the checkout has finished, or 24 hours after it was opened.";

/** A plan record in a free trial now: `trialing`, with a trial end still in the future. */
export function planInFreeTrial(
  plan: { status: string; trialEndsAt: Date | null } | null,
  now: Date,
): boolean {
  return (
    plan?.status === "trialing" && !!plan.trialEndsAt && plan.trialEndsAt.getTime() > now.getTime()
  );
}

/**
 * ACA-2135: why an operator's coupon can't be applied now, or null. A Stripe `repeating` coupon
 * counts its months from when it is applied, so one applied during a free trial (a trialing
 * subscription, the founding free months, or a standard no-card trial: a plan record that is
 * `trialing` with a trial end still in the future and no subscription) runs out before the first
 * charge. A checkout session
 * that is already open was created without the coupon, yet the subscription it makes would mark the
 * coupon as applied. (Deferring a coupon to the trial's end is ACA-2161.)
 */
export function couponRefusal(
  sub: {
    subscription_ref?: string | null;
    status?: string | null;
    checkout_opened_at?: Date | string | null;
  } | null,
  foundingWindowOpen: boolean,
  now: Date,
  planTrialing = false,
): {
  code: "tenancy_coupon_during_free_trial" | "tenancy_coupon_checkout_open";
  message: string;
} | null {
  if (foundingWindowOpen || planTrialing || sub?.status === "trialing")
    return { code: "tenancy_coupon_during_free_trial", message: COUPON_DURING_TRIAL_MESSAGE };
  if (sub && !sub.subscription_ref && checkoutHoldsPrice(sub, now))
    return { code: "tenancy_coupon_checkout_open", message: COUPON_CHECKOUT_OPEN_MESSAGE };
  return null;
}

/**
 * Enter the academy on a raw tenancy transaction (tenant_plans and tenant_subscriptions are RLS
 * ENABLE + FORCE). Encore's own pool is not confined by `@academorix/db`, so where the platform
 * role bypasses RLS this sets the confined role too (as settings/chain.ts does); every statement
 * below also names the academy explicitly.
 */
async function enterTenant(tx: GrantTx, uuid: string): Promise<void> {
  const role = confinedRole(await getOrm());
  if (role) await tx.exec`SELECT set_config('role', ${role}, true)`;
  await tx.exec`SELECT set_config('app.tenant_id', ${uuid}, true)`;
}

export interface SetFoundingOfferRequest {
  id: string;
  /** The founding offer key (`@academorix/domain` FOUNDING_OFFER_KEY) to set, or null to clear. */
  offer: string | null;
  /** The operator (`usr_…`), set by the Support Service from its own session. */
  operatorId: string;
}

export interface SetFoundingOfferResponse {
  /** The key held before (null for none). */
  before: string | null;
  /** The key held now (null for none). */
  after: string | null;
  /** False when nothing changed (the same key again, or clearing an academy without one). */
  changed: boolean;
  offer: OpsFoundingOfferStatus | null;
}

export const opsSetFoundingOffer = api(
  { expose: false, method: "PUT", path: "/internal/ops/tenancy/:id/founding-offer" },
  async (req: SetFoundingOfferRequest): Promise<SetFoundingOfferResponse> =>
    guard(async () => {
      const uuid = tenantUuid(req.id);
      const key = req.offer ?? null;
      if (key !== null && !isFoundingOfferKey(key))
        throw coded.invalidArgument("tenancy_unknown_founding_offer", "unknown founding offer");
      if (!req.operatorId)
        throw coded.invalidArgument("tenancy_operator_is_required", "the operator is required");
      const orm = await getOrm();
      // Clearing takes the lock of the offer the academy holds now; setting, the offer being set.
      const held = await withTenant(orm, { tenantID: req.id }, (em) => planOf(em));
      if (!held)
        throw coded.failedPrecondition(
          "tenancy_this_academy_has_no_plan_record",
          "This academy has no plan record",
        );
      const lockKey = key ?? held.offer ?? null;
      const change = lockKey
        ? await withOfferLock(lockKey, (tx) => setInLock(tx, uuid, req.id, key, req.operatorId))
        : { before: null, after: null, changed: false };
      const offer = await withTenant(orm, { tenantID: req.id }, (em) => offerStatusOf(em));
      return { ...change, offer };
    }),
);

async function setInLock(
  tx: GrantTx,
  uuid: string,
  tenantId: string,
  key: string | null,
  operatorId: string,
): Promise<{ before: string | null; after: string | null; changed: boolean }> {
  await enterTenant(tx, uuid);
  // L13 re-review: the plan row is locked FIRST, then the checkout is checked. subscribeAcademyPlan
  // re-reads the offer FOR SHARE after pinning its checkout, so the two can never both proceed.
  const row = await tx.queryRow<{ offer: string | null }>`
    SELECT offer FROM tenant_plans WHERE tenant_id = ${uuid}::uuid FOR UPDATE`;
  if (!row)
    throw coded.failedPrecondition(
      "tenancy_this_academy_has_no_plan_record",
      "This academy has no plan record",
    );
  // L13 confirming read: refused once subscribed, or while a checkout opened in the last 24 hours
  // may still complete at its price (a Stripe Checkout session's life).
  const sub = await tx.queryRow<{
    subscription_ref: string | null;
    checkout_opened_at: Date | null;
  }>`
    SELECT subscription_ref, checkout_opened_at FROM tenant_subscriptions
     WHERE tenant_id = ${uuid}::uuid`;
  // The real time, not the offer clock (a test seam for the offer's months only).
  if (checkoutHoldsPrice(sub, new Date()))
    throw coded.failedPrecondition(
      "tenancy_founding_offer_ops_failed_precondition",
      OFFER_LOCKED_BY_CHECKOUT_MESSAGE,
    );
  const before = row.offer ?? null;
  // The same key again: nothing changes, and the grant time (the lock's start) is kept.
  if (before === key) return { before, after: key, changed: false };
  if (key === null) {
    // ACA-2135: the free period goes with the offer; a trial ends at most the standard trial
    // length from now, and a later grant sends its notice again.
    await tx.exec`
      UPDATE tenant_plans
         SET offer = NULL, offer_granted_at = NULL, offer_notice_sent_at = NULL,
             trial_ends_at = CASE WHEN status = 'trialing'
                                  THEN LEAST(trial_ends_at, now() + make_interval(days => ${TRIAL_DAYS}))
                                  ELSE trial_ends_at END,
             updated_at = now()
       WHERE tenant_id = ${uuid}::uuid`;
    await clearTenantGrant(tx, tenantId);
    return { before, after: null, changed: true };
  }
  if (!isFoundingOfferKey(key))
    throw coded.invalidArgument("tenancy_unknown_founding_offer", "unknown founding offer");
  // The places count every other holder and open offer invite; this academy's own grant is left out.
  await assertGrantable(tx, key, await foundingTerms(), { tenantId });
  // Moving from another offer: its place is freed first (one live grant per academy).
  if (before !== null) await clearTenantGrant(tx, tenantId);
  // L13 review: clearing and setting the same offer again never restarts the 12-month lock; the
  // first time this academy was granted this offer stays its start.
  const first = await tx.queryRow<{ at: Date | null }>`
    SELECT min(granted_at) AS at FROM founding_offer_grants
     WHERE tenant_id = ${tenantId} AND offer = ${key}`;
  // Raw SQL hands timestamptz back as text: a Date, and the same instant on both rows.
  const grantedAt = first?.at ? new Date(first.at) : new Date();
  const terms = await foundingTerms();
  // ACA-2135: a trialing or lapsed academy (no subscription: refused above otherwise) gets the free
  // period on the offer's plan, as at sign-up; an academy an operator put on an active plan keeps it.
  const freeUntil = offerLockedUntil(terms, grantedAt);
  await tx.exec`
    UPDATE tenant_plans
       SET offer = ${key}, offer_granted_at = ${grantedAt},
           plan = CASE WHEN status IN ('trialing', 'read_only') THEN ${terms.plan} ELSE plan END,
           trial_ends_at = CASE WHEN status IN ('trialing', 'read_only')
                                THEN GREATEST(COALESCE(trial_ends_at, ${freeUntil}::timestamptz), ${freeUntil}::timestamptz)
                                ELSE trial_ends_at END,
           trial_reminder_day = CASE WHEN status IN ('trialing', 'read_only') THEN NULL
                                     ELSE trial_reminder_day END,
           status = CASE WHEN status IN ('trialing', 'read_only') THEN 'trialing' ELSE status END,
           updated_at = now()
     WHERE tenant_id = ${uuid}::uuid`;
  try {
    await recordGrant(tx, { key, by: operatorId, tenantId, at: grantedAt });
  } catch (e) {
    // A live grant row already names this academy (plan row and grants out of step): say so.
    if ((e as { code?: string })?.code === "23505" || /duplicate key/i.test(String(e)))
      throw coded.failedPrecondition(
        "tenancy_this_academy_already_holds_founding_offer_place",
        "This academy already holds a founding offer place. Clear its offer first, then set it again.",
      );
    throw e;
  }
  return { before, after: key, changed: true };
}
