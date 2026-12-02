import {
  ACADEMY_PLANS,
  isAiCreditPack,
  videoPackGrant,
  isBillingInterval,
  isPlanUpgrade,
  isSelfServePlan,
  parseId,
  planStatusForSubscription,
  quotedPeriodMinor,
  type AcademyPlanId,
  type BillingInterval,
  foundingOffer,
  offeredPeriodMinor,
  offerActive,
  clampStripeTrialEnd,
  offerFirstChargeAt,
  offerIsFree,
  offerNoticeDue,
  type FoundingOffer,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { IncomingMessage } from "node:http";
import { api, type Header } from "encore.dev/api";
import { error, warn } from "encore.dev/log";

import { auditRecorded } from "../../../../../audit/src/infra/topics";
import type { AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { verifyStripeSignature } from "@academorix/backend-kit/stripe-signature";
import { checkEventLivemode, logLivemodeRefusal } from "#lib/stripe-mode";
import { systemAuditMessage } from "#lib/system-audit";
import {
  aiTopUpsView,
  grantTopUp,
  topUpAudit,
  type AiTopUpsWire,
} from "../../tenancy/actions/ai-top-ups.action";
import { packOffer } from "../../tenancy/functions/pack-offer.function";
import {
  grantVideoTopUpFor,
  videoTopUpAudit,
  videoTopUpsView,
  type VideoTopUpsWire,
} from "../../tenancy/actions/video-top-ups.action";
import { recordAudit } from "../../tenancy/functions/audit-publish.function";
import { publishAccountNotice } from "../../tenancy/services/account-notices.service";
import { applyCountryGuard } from "../../tenancy/services/country-guard.service";
import { sendFoundingNotice } from "../../founding/actions/founding-notice.action";
import { foundingTerms } from "../../founding/services/founding-terms.service";
import {
  billingProvider,
  billingWebhookSecret,
  customerIdempotencyKey,
  subscriptionOf,
  type BillingProvider,
  type ProviderSubscription,
} from "../services/billing-provider.service";
import { billingCatalogue } from "../services/billing-catalogue.service";
import { idempotencyStore } from "../../../infra/cache";
import { TenantPlanRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  chargeQuote,
  LIVE_SUBSCRIPTION,
  planView,
  priceNow,
  pricingQuoteOf,
  type AcademyPlanWire,
} from "../../tenancy/actions/plans.action";
import { endAddOnsOffPlan } from "../../add_on/services/add-on-downgrade.service";
import {
  applyAddOnSubscriptionEvent,
  isAddOnBillingObject,
  settleAddOnSubscriptions,
} from "../../tenancy/actions/add-on-purchase";
import { checkUrl } from "../../tenancy/functions/return-url.function";
import {
  subscriptionRow,
  type SubscriptionRow as Row,
} from "../../tenancy/functions/subscription-row.function";

/*
 * Academorix subscription billing (L.39, BL 2.3) — how an academy pays Academorix, on the
 * platform's Stripe account (Stripe Billing). Tenant from AuthData only; `settings.billing.manage`
 * for every change and for invoices.
 *
 *   GET  /tenancy/billing             subscription, invoices, whether billing is configured
 *   POST /tenancy/billing/subscribe   choose / change plan + interval: the first time a hosted
 *                                     Checkout page (the remaining 15-day trial carries over as
 *                                     Stripe's trial); after that the subscription moves to the
 *                                     new price — upgrades invoiced now, downgrades credited
 *   POST /tenancy/billing/portal      Stripe's hosted portal: card update, invoices, cancel
 *   POST /webhooks/stripe/billing     PUBLIC, signature-verified: customer.subscription.*,
 *                                     invoice.paid, invoice.payment_failed
 *
 * Dunning → tenant status (`planStatusForSubscription`): active / trialing → active; past_due
 * stays active while Stripe retries (the console warns, `billingStatus`); unpaid / canceled →
 * read_only until a plan is paid again. Subscribe and portal stay open while read-only: they are
 * the way out. On top of that, the unpaid clock (`unpaid_since`, row 2.71) drives the automatic
 * stages in dunning.ts: read-only for staff after 14 days, suspended after 30.
 */

const LIVE = LIVE_SUBSCRIPTION;
const DAY_MS = 86_400_000;
const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

export interface SubscriptionWire {
  plan: string | null;
  interval: BillingInterval | null;
  /** Stripe's status: trialing | active | past_due | unpaid | canceled | incomplete | … */
  status: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEnd: string | null;
  /** The last renewal failed and Stripe is retrying (cleared once an invoice is paid). */
  paymentFailed: boolean;
}

export interface BillingInvoiceWire {
  id: string;
  number: string | null;
  status: string;
  amountDue: { amountMinor: number; currency: string };
  amountPaid: { amountMinor: number; currency: string };
  createdAt: string;
  /** Stripe-hosted invoice page / PDF (signed by Stripe, no login needed). */
  hostedUrl: string | null;
  pdfUrl: string | null;
}

export interface AcademyBillingWire {
  /** Whether this environment can take subscription payments (false: Stripe isn't configured). */
  configured: boolean;
  canManage: boolean;
  subscription: SubscriptionWire | null;
  /** Newest first; only for `settings.billing.manage`. */
  invoices: BillingInvoiceWire[];
  /** AI top-up packs (row 20.32): purchased credits left and the packs on sale here. */
  aiTopUps: AiTopUpsWire;
  /**
   * Video Analytics packs (owner decision 2026-11-12): purchased videos left and the packs on
   * sale (none with `billing.packs.video` off).
   */
  videoTopUps: VideoTopUpsWire;
}

function subscriptionWire(r: Row | null): SubscriptionWire | null {
  if (!r?.subscription_ref) return null;
  return {
    plan: r.plan,
    interval: r.billing_interval,
    status: r.status,
    currentPeriodEnd: iso(r.current_period_end),
    cancelAtPeriodEnd: r.cancel_at_period_end,
    trialEnd: iso(r.trial_end),
    paymentFailed: !!r.last_payment_failed_at,
  };
}

function provider(): BillingProvider {
  const p = billingProvider();
  if (!p)
    throw coded.failedPrecondition(
      "tenancy_subscription_billing_is_not_configured",
      "Subscription billing is not configured for this environment",
    );
  return p;
}

const rootPath = (paths: readonly string[]) =>
  [...paths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "root";

/** `GET /tenancy/billing` — the academy's Academorix subscription and invoices. */
export const academyBilling = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/billing" },
  async (): Promise<AcademyBillingWire> =>
    guard(async () => {
      const a = tenantCaller();
      const canManage = can(a, "settings.billing.manage", null);
      const p = billingProvider();
      const offer = await packOffer();
      const { row, aiTopUps, videoTopUps } = await withTenant(await getOrm(), a, async (em) => ({
        row: await subscriptionRow(em),
        aiTopUps: await aiTopUpsView(em, offer),
        videoTopUps: await videoTopUpsView(em, offer),
      }));
      let invoices: BillingInvoiceWire[] = [];
      if (canManage && p && row) {
        try {
          invoices = (await p.listInvoices(row.customer_ref, 24)).map((i) => ({
            id: i.id,
            number: i.number,
            status: i.status,
            amountDue: { amountMinor: i.amountDueMinor, currency: i.currency },
            amountPaid: { amountMinor: i.amountPaidMinor, currency: i.currency },
            createdAt: i.createdAt,
            hostedUrl: i.hostedUrl,
            pdfUrl: i.pdfUrl,
          }));
        } catch (e) {
          // Stripe unreachable: the subscription we know still shows.
          warn("billing invoices unavailable", {
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      }
      return {
        configured: !!p,
        canManage,
        subscription: subscriptionWire(row),
        invoices,
        aiTopUps,
        videoTopUps,
      };
    }),
);

/**
 * ACA-2161: the operator's coupon to put on this subscription now, or null. A coupon waits on the
 * billing record while the academy is in a trial (a repeating coupon counts its months from when it
 * is applied, so one applied earlier runs out before the first charge). It is due once the
 * subscription is billing (`active`, or `past_due` after a failed first charge) after a trial.
 */
export function couponDueAtTrialEnd(
  row: { coupon_ref: string | null; coupon_applied_at: Date | string | null } | null,
  sub: { status: string; trialEnd: Date | null },
): string | null {
  if (!row?.coupon_ref || row.coupon_applied_at) return null;
  if (!sub.trialEnd || (sub.status !== "active" && sub.status !== "past_due")) return null;
  return row.coupon_ref;
}

/** Put the coupon that waited out the trial on the subscription, then record that it is on. */
async function applyCouponAtTrialEnd(
  p: BillingProvider,
  tenantId: string,
  subscriptionRef: string,
  couponRef: string,
): Promise<void> {
  await p.applyCoupon({
    subscriptionRef,
    couponRef,
    idempotencyKey: `${tenantId}:coupon-apply:${couponRef}`,
  });
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE tenant_subscriptions SET coupon_applied_at = now(), updated_at = now()
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND coupon_ref = ? AND coupon_applied_at IS NULL`,
      [couponRef],
    ),
  );
}

/**
 * Store a subscription's state and apply it to the academy's plan status. Returns the plan
 * status change (for the audit), or null when nothing changed.
 */
async function applySubscription(
  em: EntityManager,
  sub: ProviderSubscription,
  meta: { plan: AcademyPlanId | null; interval: BillingInterval | null; eventAt: Date | null },
): Promise<{ before: string | null; after: string } | null> {
  await em.execute(
    `UPDATE tenant_subscriptions
        SET subscription_ref = ?, item_ref = COALESCE(?, item_ref), status = ?,
            plan = COALESCE(?, plan), billing_interval = COALESCE(?, billing_interval),
            current_period_end = ?, cancel_at_period_end = ?, trial_end = ?,
            provider_event_at = COALESCE(?, provider_event_at),
            coupon_applied_at = CASE WHEN coupon_ref IS NOT NULL AND coupon_applied_at IS NULL AND ?
                                     THEN now() ELSE coupon_applied_at END,
            updated_at = now()
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [
      sub.id,
      sub.itemId,
      sub.status,
      meta.plan,
      meta.interval,
      iso(sub.currentPeriodEnd),
      sub.cancelAtPeriodEnd,
      iso(sub.trialEnd),
      iso(meta.eventAt),
      // ACA-2135: an operator's coupon waiting for the first checkout reached the subscription.
      // ACA-2161: only a checkout without a trial carries it (the coupon would run out inside a
      // trial); one that had a trial gets it at the trial's end (`couponDueAtTrialEnd`).
      LIVE.has(sub.status) && sub.status !== "trialing" && !sub.trialEnd,
    ],
  );
  const next = planStatusForSubscription(sub.status);
  const row = await em.findOne(TenantPlanRow, {});
  if (!row) return null;
  const before = { plan: row.plan, status: row.status };
  if (meta.plan && next === "active") row.plan = meta.plan;
  if (next) row.status = next;
  if (before.plan === row.plan && before.status === row.status) return null;
  row.updatedAt = new Date();
  await em.flush();
  return { before: `${before.plan}/${before.status}`, after: `${row.plan}/${row.status}` };
}

interface SubscribeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  plan: string;
  interval: string;
  /** Where Checkout returns after payment, and after the payer backs out (our console). */
  successUrl: string;
  cancelUrl: string;
}

export interface SubscribeResponse {
  /** Open this (Stripe Checkout) to finish; null when the plan changed in place. */
  checkoutUrl: string | null;
  billing: AcademyBillingWire;
  plan: AcademyPlanWire;
}

/** `POST /tenancy/billing/subscribe` — start the subscription, or move it to another plan. */
export const subscribeAcademyPlan = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/billing/subscribe",
    // READ_ONLY_EXEMPT (platform/service-kit/read-only.ts) — paying is the way out of read-only.
    tags: ["read-only-exempt"],
    sensitive: true,
  },
  async (req: SubscribeRequest): Promise<SubscribeResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      if (!isSelfServePlan(req.plan))
        throw coded.invalidArgument(
          "tenancy_choose_starter_pro_or_business_enterprise",
          "Choose Starter, Pro or Business (Enterprise is arranged with sales)",
        );
      if (!isBillingInterval(req.interval))
        throw coded.invalidArgument(
          "tenancy_interval_is_month_or_year",
          "interval is month or year",
        );
      const plan = req.plan;
      const interval = req.interval;
      const successUrl = checkUrl(req.successUrl, "successUrl");
      const cancelUrl = checkUrl(req.cancelUrl, "cancelUrl");
      const p = provider();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "subscribeAcademyPlan",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // One catalogue for this whole checkout: the quote and the amount come from it; the founding
          // offer's terms are Ops-global settings (ACA-2135), read once per request.
          const cat = await billingCatalogue(priceNow());
          const terms = await foundingTerms();
          const {
            row,
            trialEnd: standardTrialEnd,
            academyName,
            quote: pinnedQuote,
            offer,
            heldOffer,
            offerGrantedAt,
            offerNoticeSentAt,
          } = await withTenant(orm, a, async (em) => {
            const r = await subscriptionRow(em);
            const planRow = await em.findOne(TenantPlanRow, {});
            const names = await em.execute<{ name: string }[]>(
              `SELECT name FROM tenants WHERE id = ?`,
              [fromPublicId("tenant", a.tenantID)],
            );
            // Stripe Checkout needs a trial end at least 48 hours out; a shorter rest is dropped.
            const end = planRow?.status === "trialing" ? (planRow.trialEndsAt ?? null) : null;
            return {
              row: r,
              trialEnd: end && end.getTime() - Date.now() > 2 * DAY_MS ? end : null,
              academyName: names[0]?.name ?? "Academy",
              // Row 20.17: the academy's billing-country price book (pinned once subscribed).
              quote: await pricingQuoteOf(em, r),
              // L13: the founding offer the academy holds, only while inside its lock (review
              // finding 1). After the lock a new checkout, re-subscribe or plan switch is list
              // price; a subscription started inside the lock keeps its Stripe price.
              offer: ((): { key: string; offer: FoundingOffer } | null => {
                const o = foundingOffer(planRow?.offer, terms);
                return o && offerActive(o, planRow?.offerGrantedAt ?? null, new Date())
                  ? { key: planRow!.offer!, offer: o }
                  : null;
              })(),
              // The key the academy holds, active or not (for the audit when it falls to list).
              heldOffer: planRow?.offer ?? null,
              offerGrantedAt: planRow?.offerGrantedAt ?? null,
              offerNoticeSentAt: planRow?.offerNoticeSentAt ?? null,
            };
          });
          // D1 / M6 (2026-11-15): a live subscription keeps its pinned price for the plan it is on;
          // another plan, or a new subscription, is priced on the version in force now. The plan
          // view prices every plan with the same `chargeQuote` (H1), so the console shows this.
          const quote = chargeQuote(pinnedQuote, row, plan, priceNow(), cat);
          // Re-pin once the change is made (a failed switch keeps the old pin and price). A row
          // with a subscription but no pin (from before price books) gets its book and currency
          // too (M7). On the Checkout path this runs when the session is opened, not paid: there
          // is no live subscription then, and without one neither the plan view nor allowances
          // read the pin (both use the version in force), so a session left unpaid changes nothing.
          const repin = async () => {
            if (quote.version === pinnedQuote.version || !row) return;
            await withTenant(orm, a, (em) =>
              em.execute(
                `UPDATE tenant_subscriptions
                    SET price_book_version = ?,
                        price_book = COALESCE(price_book, ?),
                        currency = COALESCE(currency, ?),
                        billing_country = COALESCE(billing_country, ?)
                  WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
                [quote.version, quote.book, quote.currency, quote.billingCountry],
              ),
            );
          };
          // A paid offer's price for its plan; else the price book. The amount is part of the Stripe
          // price's lookup key, so it gets its own price. A FREE offer (the default, ACA-2135) sets
          // no price: the period is the plan's list price and Stripe's trial runs to the first
          // charge date, so no invoice is paid inside the free months.
          const offered = offer ? offeredPeriodMinor(offer.offer, plan, interval, quote) : null;
          const freeOffer =
            offer && offerIsFree(offer.offer) && offer.offer.plan === plan && offerGrantedAt
              ? { key: offer.key, offer: offer.offer, grantedAt: offerGrantedAt }
              : null;
          const checkedAt = new Date();
          // The first charge after the free months: never sooner than the notice period after the
          // notice (sent now, below, when it is already due and has not gone out).
          // ACA-2161: held inside Stripe's trial limits (48 hours to 730 days from now).
          const firstChargeAt = freeOffer
            ? clampStripeTrialEnd(
                offerFirstChargeAt(freeOffer.offer, freeOffer.grantedAt, {
                  noticeSentAt: offerNoticeSentAt,
                  now: checkedAt,
                }),
                checkedAt,
              )
            : null;
          const trialEnd = (() => {
            const end =
              firstChargeAt &&
              (!standardTrialEnd || firstChargeAt.getTime() > standardTrialEnd.getTime())
                ? firstChargeAt
                : standardTrialEnd;
            return end ? clampStripeTrialEnd(end, checkedAt) : null;
          })();
          const amountMinor = offered ?? quotedPeriodMinor(quote, plan, interval, cat.versions);
          if (amountMinor === null)
            throw coded.failedPrecondition(
              "tenancy_this_plan_has_no_price",
              "This plan has no price in your market yet",
            );
          const priceRef = await p.price({
            plan,
            planName: ACADEMY_PLANS[plan].name,
            interval,
            book: quote.book,
            version: quote.version,
            amountMinor,
            currency: quote.currency,
          });

          // The offer that priced this period, or why an offer the academy holds did not (a key no
          // longer in the catalogue, the lock ended, another plan, or no founding price for its
          // market), so a fall to list price is never silent. Shared by every audit below.
          const offerChanges = [
            ...((offered !== null || freeOffer) && offer
              ? [{ field: "offer", after: offer.key, class: "public" as const }]
              : []),
            ...(freeOffer && firstChargeAt
              ? [
                  {
                    field: "offerFirstChargeAt",
                    after: firstChargeAt.toISOString(),
                    class: "public" as const,
                  },
                ]
              : []),
            ...(heldOffer && offered === null && !freeOffer
              ? [
                  {
                    field: "offerNotApplied",
                    after: `${heldOffer}: ${
                      !foundingOffer(heldOffer, terms)
                        ? "not_in_catalogue"
                        : !offer
                          ? "lock_ended"
                          : offer.offer.plan !== plan
                            ? "other_plan"
                            : "no_grant_time"
                    }`,
                    class: "public" as const,
                  },
                ]
              : []),
          ];
          let checkoutUrl: string | null = null;
          let change: { before: string | null; after: string } | null = null;
          // L13 confirming read: a plan or interval switch on a live subscription is always audited
          // with what it charges, even when the plan name itself does not change (month ↔ year).
          let switched = false;
          if (row?.subscription_ref && row.item_ref && row.status && LIVE.has(row.status)) {
            switched = true;
            if (row.plan === plan && row.billing_interval === interval)
              throw coded.failedPrecondition(
                "tenancy_academy_is_already_on_this_plan",
                "The academy is already on this plan",
              );
            const sub = await p.changePrice({
              subscriptionRef: row.subscription_ref,
              itemRef: row.item_ref,
              priceRef,
              plan,
              interval,
              upgrade:
                !row.plan || !row.billing_interval
                  ? true
                  : isPlanUpgrade(
                      { plan: row.plan, interval: row.billing_interval },
                      { plan, interval },
                    ),
              idempotencyKey: `${a.tenantID}:change:${req.idempotencyKey}`,
            });
            change = await withTenant(orm, a, (em) =>
              applySubscription(em, sub, { plan, interval, eventAt: null }),
            );
            await repin();
            // P21: held add-ons the new plan does not sell end with the paid period (or their year).
            await endAddOnsOffPlan(a.tenantID, plan, sub.currentPeriodEnd);
            // ACA-750: bought add-ons the new plan includes or no longer sells stop being charged.
            await settleAddOnSubscriptions(a.tenantID);
          } else {
            const customerRef =
              row?.customer_ref ??
              (await p.createCustomer({
                tenantId: a.tenantID,
                name: academyName,
                priceBook: quote.book,
                billingCountry: quote.billingCountry,
                idempotencyKey: customerIdempotencyKey(a.tenantID),
              }));
            if (!row)
              await withTenant(orm, a, (em) =>
                em.execute(
                  `INSERT INTO tenant_subscriptions (tenant_id, customer_ref)
                   VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?)
                   ON CONFLICT (tenant_id) DO NOTHING`,
                  [customerRef],
                ),
              );
            // Pin the quote (grandfathering): later price-book versions never reprice this academy.
            await withTenant(orm, a, (em) =>
              em.execute(
                `UPDATE tenant_subscriptions
                    SET billing_country = ?, price_book = ?, price_book_version = ?, currency = ?
                  WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                    AND price_book IS NULL`,
                [quote.billingCountry, quote.book, quote.version, quote.currency],
              ),
            );
            await repin();
            // L13 re-review: an operator may clear (or set) the offer between the read above and
            // this point. Re-read it under a share lock now that the customer and price book are
            // pinned: operator set / clear takes the plan row FOR UPDATE before checking for a
            // pinned checkout, so either it sees the pin and refuses, or we see its change here
            // and stop before Stripe is asked for a session at the old price.
            const now = await withTenant(orm, a, async (em) => {
              const rows = await em.execute<
                { offer: string | null; granted: Date | string | null }[]
              >(`SELECT offer, offer_granted_at AS granted FROM tenant_plans FOR SHARE`);
              const o = foundingOffer(rows[0]?.offer ?? null, terms);
              // Raw SQL hands timestamptz back as text: make it a Date before the lock rule reads it.
              const granted = rows[0]?.granted ? new Date(rows[0].granted) : null;
              return o && offerActive(o, granted, new Date()) ? rows[0]!.offer : null;
            });
            if ((now ?? null) !== (offer?.key ?? null))
              throw coded.aborted(
                "tenancy_academy_founding_offer_changed_while_this_checkout",
                "The academy's founding offer changed while this checkout was being prepared. Reload and try again.",
              );
            // L13 confirming read: stamp when this checkout opens, only once the re-check above has
            // passed (an aborted checkout opens no Stripe session and must not block the operator).
            // An operator may change the offer again only 24 hours later (a Stripe Checkout
            // session's life) or never once subscribed.
            await withTenant(orm, a, (em) =>
              em.execute(
                `UPDATE tenant_subscriptions SET checkout_opened_at = now()
                  WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
              ),
            );
            // ACA-2135: the first-charge notice is already due (the academy subscribes inside the
            // notice period) and has not gone out: send it now, so the trial end above is at least
            // `noticeDays` after it.
            if (
              freeOffer &&
              firstChargeAt &&
              offerNoticeDue(freeOffer.offer, firstChargeAt, offerNoticeSentAt, checkedAt)
            )
              await sendFoundingNotice(a.tenantID, {
                firstChargeAt,
                plan,
                interval,
                amountMinor,
                currency: quote.currency,
              });
            const out = await p.checkout({
              customerRef,
              priceRef,
              tenantId: a.tenantID,
              plan,
              interval,
              priceBook: quote.book,
              billingCountry: quote.billingCountry,
              trialEnd,
              // ACA-2135: an operator's coupon that has not reached a subscription yet. ACA-2161: not
              // on a checkout with a trial: Stripe counts a repeating coupon's months from when it
              // is applied, so it would run out inside the trial. It waits for the trial's end.
              couponRef:
                row?.coupon_ref && !row.coupon_applied_at && !trialEnd ? row.coupon_ref : null,
              // D19: a monthly plan without a trial renews on the 1st (UTC), first period
              // prorated; yearly plans start today (the form decides from interval and trial).
              anchorOnFirst: true,
              successUrl,
              cancelUrl,
              idempotencyKey: `${a.tenantID}:checkout:${req.idempotencyKey}`,
            });
            checkoutUrl = out.url;
            // L13 review (must-fix): with real Stripe the first subscription is a hosted Checkout and
            // no subscription exists yet, so `change` stays null below. Record what this checkout
            // will charge now: plan, interval, amount, currency, book, and the offer that priced it.
            await recordAudit(a, a.tenantID, {
              action: "plan.checkout_started",
              scopePath: rootPath(a.grantedPaths),
              target: { type: "settings", id: `${a.tenantID}:plan`, label: "Plan" },
              changes: [
                { field: "plan", after: plan, class: "public" },
                { field: "interval", after: interval, class: "public" },
                { field: "amountMinor", after: amountMinor, class: "internal" },
                { field: "currency", after: quote.currency, class: "public" },
                { field: "priceBook", after: quote.book, class: "public" },
                ...offerChanges,
              ],
              reason: `Checkout · ${plan} / ${interval}`,
              idempotencyKey: `${req.idempotencyKey}.checkout`,
            });
            // The fake provider (local / test) finishes checkout at once; Stripe reports it by webhook.
            if (out.subscription)
              change = await withTenant(orm, a, (em) =>
                applySubscription(em, out.subscription!, { plan, interval, eventAt: null }),
              );
          }
          if (change || switched)
            await recordAudit(a, a.tenantID, {
              action: "plan.changed",
              scopePath: rootPath(a.grantedPaths),
              target: { type: "settings", id: `${a.tenantID}:plan`, label: "Plan" },
              changes: [
                change
                  ? { field: "plan", before: change.before, after: change.after, class: "public" }
                  : { field: "plan", after: plan, class: "public" },
                {
                  field: "interval",
                  before: row?.billing_interval ?? null,
                  after: interval,
                  class: "public",
                },
                // L13 review (finding 3) and confirming read: what this period charges, list or
                // offer, and the offer that priced it or why one held did not.
                { field: "amountMinor", after: amountMinor, class: "internal" },
                { field: "currency", after: quote.currency, class: "public" },
                ...offerChanges,
              ],
              reason: `Subscription · ${plan} / ${interval}`,
              idempotencyKey: req.idempotencyKey,
            });
          return billingAndPlan(a, checkoutUrl);
        },
      );
    }),
);

async function billingAndPlan(a: AuthData, checkoutUrl: string | null): Promise<SubscribeResponse> {
  const orm = await getOrm();
  const offer = await packOffer();
  const { row, plan, aiTopUps, videoTopUps } = await withTenant(orm, a, async (em) => ({
    row: await subscriptionRow(em),
    plan: await planView(em),
    aiTopUps: await aiTopUpsView(em, offer),
    videoTopUps: await videoTopUpsView(em, offer),
  }));
  return {
    checkoutUrl,
    billing: {
      configured: true,
      canManage: true,
      subscription: subscriptionWire(row),
      invoices: [],
      aiTopUps,
      videoTopUps,
    },
    plan,
  };
}

/** `POST /tenancy/billing/portal` — a one-time link to Stripe's hosted billing portal. */
export const billingPortal = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/tenancy/billing/portal",
    // READ_ONLY_EXEMPT (platform/service-kit/read-only.ts) — updating the card is how a lapsed academy pays.
    tags: ["read-only-exempt"],
    sensitive: true,
  },
  async (req: { returnUrl: string }): Promise<{ url: string }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      const returnUrl = checkUrl(req.returnUrl, "returnUrl");
      const p = provider();
      const row = await withTenant(await getOrm(), a, subscriptionRow);
      if (!row) throw coded.failedPrecondition("tenancy_choose_plan_first", "Choose a plan first");
      return { url: await p.portal({ customerRef: row.customer_ref, returnUrl }) };
    }),
);

// --- webhook ------------------------------------------------------------------------------------

interface BillingObject {
  id: string;
  object?: string;
  customer?: string | null;
  status?: string;
  metadata?: Record<string, string>;
  subscription?: string | null;
  subscription_details?: { metadata?: Record<string, string> | null } | null;
  parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null;
  cancel_at_period_end?: boolean;
  current_period_end?: number | null;
  trial_end?: number | null;
  /** On a checkout.session: whether it was paid, and the total charged (minor units). */
  payment_status?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  /** On a payment_method event: the attached card. */
  card?: { country?: string | null } | null;
  items?: { data?: { id: string; current_period_end?: number | null }[] };
}

export type BillingWebhookOutcome =
  | { status: 400 | 503; error: string }
  | { status: 200; outcome: "applied" | "ignored" | "stale" | "unknown_tenant" };

const COUNTRY_GUARD_EVENTS = new Set([
  "checkout.session.completed",
  "payment_method.attached",
  "customer.updated",
]);

/** Our tenant id from the verified object's own metadata (set by us at checkout). */
function tenantOf(o: BillingObject): string | null {
  const t =
    o.metadata?.tenant_id ??
    o.subscription_details?.metadata?.tenant_id ??
    o.parent?.subscription_details?.metadata?.tenant_id;
  if (!t) return null;
  try {
    parseId("tenant", t);
    return t;
  } catch {
    return null;
  }
}

/** Verify and apply one billing webhook delivery. Exported for tests (fake signer). */
export async function handleBillingWebhook(
  rawBody: string,
  signature: string | null | undefined,
  secretValue: string | undefined,
  now: Date = new Date(),
): Promise<BillingWebhookOutcome> {
  if (!secretValue) return { status: 503, error: "webhook not configured" };
  const bad = verifyStripeSignature(rawBody, signature, secretValue, now);
  if (bad) return { status: 400, error: bad };
  let event: {
    id?: string;
    type?: string;
    created?: number;
    livemode?: boolean;
    data?: { object?: BillingObject };
  };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { status: 400, error: "invalid json" };
  }
  const obj = event.data?.object;
  if (!event.id || !event.type || !obj?.id) return { status: 400, error: "not an event" };
  const mode = checkEventLivemode(event.livemode);
  if (!mode.ok) {
    logLivemodeRefusal(
      "billing webhook event",
      { eventId: event.id, type: event.type },
      mode.reason,
    );
    // Valid signature, wrong mode (a live Connect endpoint also receives test-mode events): answer
    // 200 so Stripe does not retry or disable the endpoint; nothing is recorded or applied.
    return { status: 200, outcome: "ignored" };
  }
  if (
    (event.type === "checkout.session.completed" ||
      event.type === "checkout.session.async_payment_succeeded") &&
    obj.object === "checkout.session" &&
    (obj.metadata?.kind === "ai_top_up" || obj.metadata?.kind === "video_top_up")
  )
    // A one-off payment: no subscription to re-check (the guard runs on the subscription's events).
    // A paid session is granted whatever the pack flags say now: the academy paid for it.
    return {
      status: 200,
      outcome:
        obj.metadata?.kind === "video_top_up"
          ? await applyVideoTopUpSession(obj)
          : await applyTopUpSession(obj),
    };
  const guardOnly = COUNTRY_GUARD_EVENTS.has(event.type);
  if (guardOnly) {
    // checkout.session.completed / payment_method.attached / customer.updated (default card):
    // re-read where the payer is (row 20.17). A payment method carries no tenant metadata, so
    // its tenant comes from the Customer's.
    const p = billingProvider();
    const customerRef = obj.object === "customer" ? obj.id : obj.customer;
    if (!p || !customerRef) return { status: 200, outcome: "ignored" };
    const tenantId = tenantOf(obj) ?? (await p.chargeEvidence({ customerRef })).tenantId;
    if (!tenantId) return { status: 200, outcome: "unknown_tenant" };
    const out = await applyCountryGuard(p, {
      tenantId,
      customerRef,
      subscriptionRef: obj.object === "checkout.session" ? obj.subscription : null,
      extraCountries: [obj.card?.country],
      eventId: event.id,
    });
    return { status: 200, outcome: out === "none" ? "ignored" : "applied" };
  }
  const tenantId = tenantOf(obj);
  if (!tenantId) return { status: 200, outcome: "unknown_tenant" };

  const isSub = event.type.startsWith("customer.subscription.");
  const isInvoice = event.type === "invoice.paid" || event.type === "invoice.payment_failed";
  if (!isSub && !isInvoice) return { status: 200, outcome: "ignored" };
  // ACA-750: a bought add-on's own subscription (and its invoices) never moves the plan's state or
  // its unpaid clock; Stripe ending it ends the add-on.
  if (isAddOnBillingObject(obj))
    return {
      status: 200,
      outcome: await applyAddOnSubscriptionEvent(tenantId, {
        subscription: isSub && obj.object === "subscription",
        customer: obj.customer ?? null,
        status: obj.status ?? null,
        addOn: obj.metadata?.add_on ?? null,
      }),
    };
  const eventAt = event.created ? new Date(event.created * 1000) : now;

  const res = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await subscriptionRow(em);
    // The customer must be this academy's own (metadata alone never moves another academy).
    if (!row || !obj.customer || row.customer_ref !== obj.customer) return "ignored" as const;
    if (isInvoice) {
      // Row 2.71: a failure starts the unpaid clock once (retries keep it); a paid invoice stops
      // it and lifts any automatic stage at once — planState reads the cleared stage next call.
      await em.execute(
        event.type === "invoice.payment_failed"
          ? `UPDATE tenant_subscriptions
                SET last_payment_failed_at = ?, unpaid_since = COALESCE(unpaid_since, ?),
                    updated_at = now()
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`
          : `UPDATE tenant_subscriptions
                SET last_payment_failed_at = NULL, unpaid_since = NULL, dunning_stage = NULL,
                    dunning_hold_until = NULL, updated_at = now()
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
        event.type === "invoice.payment_failed" ? [now.toISOString(), now.toISOString()] : [],
      );
      // Only the first failure of an unpaid spell tells anyone (retries keep the same clock).
      const firstFailureAt =
        event.type === "invoice.payment_failed" && !row.unpaid_since ? now.toISOString() : null;
      return { outcome: "applied" as const, change: null, firstFailureAt };
    }
    if (obj.object !== "subscription" || !obj.id.startsWith("sub_")) return "ignored" as const;
    if (
      row.subscription_ref &&
      row.subscription_ref !== obj.id &&
      row.status &&
      LIVE.has(row.status)
    )
      return "ignored" as const; // an old subscription's event while a newer one is live
    if (row.provider_event_at && eventAt < new Date(row.provider_event_at)) return "stale" as const;
    const sub = subscriptionOf({ ...obj, status: obj.status ?? "incomplete" });
    const plan = obj.metadata?.plan;
    const interval = obj.metadata?.interval;
    const change = await applySubscription(em, sub, {
      plan: isSelfServePlan(plan) ? plan : null,
      interval: isBillingInterval(interval) ? interval : null,
      eventAt,
    });
    const couponDue = couponDueAtTrialEnd(row, sub);
    const root = await em.execute<{ path: string }[]>(
      `SELECT path::text AS path FROM scopes WHERE tenant_id = ?::uuid AND nlevel(path) = 1 LIMIT 1`,
      [fromPublicId("tenant", tenantId)],
    );
    return {
      outcome: "applied" as const,
      change,
      root: root[0]?.path ?? "root",
      status: sub.status,
      plan: isSelfServePlan(plan) ? plan : null,
      periodEnd: sub.currentPeriodEnd,
      couponDue,
      subscriptionRef: sub.id,
    };
  });
  if (typeof res === "string") return { status: 200, outcome: res };
  if ("firstFailureAt" in res && res.firstFailureAt)
    await publishAccountNotice(tenantId, {
      dedupeKey: `payment-failed:${res.firstFailureAt}`,
      audience: "billing",
      kind: "payment_failed",
    });
  // ACA-2161: the trial is over and the operator's coupon waited for it: put it on now. A failure
  // answers the webhook with an error, so Stripe delivers the event again.
  if ("couponDue" in res && res.couponDue) {
    const billing = billingProvider();
    if (billing) await applyCouponAtTrialEnd(billing, tenantId, res.subscriptionRef, res.couponDue);
  }
  const guardProvider = event.type === "customer.subscription.created" ? billingProvider() : null;
  if (guardProvider && obj.customer)
    await applyCountryGuard(guardProvider, {
      tenantId,
      customerRef: obj.customer,
      subscriptionRef: obj.id,
      eventId: event.id,
    });
  // P21: a plan changed in Stripe's portal ends the held add-ons it does not sell (idempotent).
  if ("plan" in res && res.plan && res.status && LIVE.has(res.status))
    await endAddOnsOffPlan(tenantId, res.plan, res.periodEnd);
  // ACA-750: the plan moved or its subscription ended: settle the bought add-ons' subscriptions.
  if ("status" in res && res.status) await settleAddOnSubscriptions(tenantId);
  if (res.change && "root" in res) {
    const input: AuditInput = {
      action: "plan.changed",
      scopePath: res.root!,
      target: { type: "settings", id: `${tenantId}:plan`, label: "Plan" },
      changes: [
        { field: "plan", before: res.change.before, after: res.change.after, class: "public" },
      ],
      reason: `Subscription ${res.status}`,
      dedupeKey: `plan.changed:${event.id}`,
    };
    await auditRecorded.publish(systemAuditMessage(tenantId, "Stripe billing", input));
  }
  return { status: 200, outcome: res.outcome };
}

/**
 * Grant the AI top-up pack a paid Checkout Session bought (row 20.32). The tenant comes from our
 * metadata and must own the session's customer; the credits come from the catalogue, never from
 * the event. Granting twice is a no-op (`source_ref` unique).
 */
async function applyTopUpSession(
  obj: BillingObject,
): Promise<"applied" | "ignored" | "unknown_tenant"> {
  const tenantId = tenantOf(obj);
  if (!tenantId) return "unknown_tenant";
  const pack = obj.metadata?.pack;
  if (obj.payment_status !== "paid" || !isAiCreditPack(pack) || !obj.currency) return "ignored";
  const purchasedBy = obj.metadata?.purchased_by ?? null;
  const g = { pack, sourceRef: obj.id, amountMinor: obj.amount_total ?? 0, currency: obj.currency };
  const root = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await subscriptionRow(em);
    if (!row || !obj.customer || row.customer_ref !== obj.customer) return null;
    if (!(await grantTopUp(em, { ...g, purchasedBy }))) return null;
    const r = await em.execute<{ path: string }[]>(
      `SELECT path::text AS path FROM scopes WHERE tenant_id = ?::uuid AND nlevel(path) = 1 LIMIT 1`,
      [fromPublicId("tenant", tenantId)],
    );
    return r[0]?.path ?? "root";
  });
  if (root === null) return "ignored";
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Stripe billing", topUpAudit(tenantId, root, g)),
  );
  return "applied";
}

/**
 * Grant the Video Analytics pack a paid Checkout Session bought (owner decision 2026-11-12). Same
 * rules as the AI packs: the tenant from our metadata must own the session's customer, the videos
 * come from the catalogue, granting twice is a no-op.
 */
async function applyVideoTopUpSession(
  obj: BillingObject,
): Promise<"applied" | "ignored" | "unknown_tenant"> {
  const tenantId = tenantOf(obj);
  if (!tenantId) return "unknown_tenant";
  const pack = obj.metadata?.pack;
  // A retired pack id (video_1 / _5 / _20, never on sale) is still granted its footage (L3).
  if (obj.payment_status !== "paid" || !pack || videoPackGrant(pack) === null || !obj.currency)
    return "ignored";
  const purchasedBy = obj.metadata?.purchased_by ?? null;
  const g = { pack, sourceRef: obj.id, amountMinor: obj.amount_total ?? 0, currency: obj.currency };
  const root = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await subscriptionRow(em);
    if (!row || !obj.customer || row.customer_ref !== obj.customer) return null;
    // In video-allowance with `carve.video_allowance.enabled` on (ACA-2796), here otherwise.
    if (!(await grantVideoTopUpFor(em, tenantId, { ...g, purchasedBy }))) return null;
    const r = await em.execute<{ path: string }[]>(
      `SELECT path::text AS path FROM scopes WHERE tenant_id = ?::uuid AND nlevel(path) = 1 LIMIT 1`,
      [fromPublicId("tenant", tenantId)],
    );
    return r[0]?.path ?? "root";
  });
  if (root === null) return "ignored";
  await auditRecorded.publish(
    systemAuditMessage(tenantId, "Stripe billing", videoTopUpAudit(tenantId, root, g)),
  );
  return "applied";
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 1_000_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * `POST /webhooks/stripe/billing` — PUBLIC by necessity (Stripe calls it, no session); the body
 * is untrusted until its Stripe-Signature verifies against `StripeBillingWebhookSecret`.
 * Applying an event twice stores the same state, and an older event never overwrites a newer one.
 */
export const stripeBillingWebhook = api.raw(
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/webhooks/stripe/billing" },
  async (req, resp) => {
    let result: BillingWebhookOutcome;
    try {
      const sig = req.headers["stripe-signature"];
      result = await handleBillingWebhook(
        await readBody(req),
        Array.isArray(sig) ? sig[0] : sig,
        billingWebhookSecret(),
      );
    } catch (e) {
      error("stripe billing webhook failed", {
        error: e instanceof Error ? e.message : "unknown",
      });
      resp.statusCode = 500;
      resp.setHeader("content-type", "application/json");
      resp.end(JSON.stringify({ error: "temporarily unavailable" }));
      return;
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", "application/json");
    resp.end(JSON.stringify(result));
  },
);
