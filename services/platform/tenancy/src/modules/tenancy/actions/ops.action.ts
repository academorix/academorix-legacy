import {
  ACADEMY_PLANS,
  isAcademyPlanId,
  parseId,
  priceBookForCountry,
  quoteOnBook,
  quotedPeriodMinor,
  offeredPeriodMinor,
  opsCouponProblem,
} from "@academorix/domain";
import { withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { publishAccountNotice } from "../services/account-notices.service";
import {
  billingProvider,
  customerIdempotencyKey,
} from "../../billing/services/billing-provider.service";
import { TenantPlanRow, TenantRow } from "../../../database/entities/entities";
import { couponRefusal } from "../../founding/actions/founding-offer-ops.action";
import { getOrm } from "../../../database/orm";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { activeOfferOf, livePlanOf, planOf, pricingQuoteOf } from "./plans.action";
import { releaseHeldInvitesOnLive } from "../services/release-held-invites.service";
import { subscriptionRow } from "../functions/subscription-row.function";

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
  /** `country_mismatch` until an operator resolves it (row 20.17). */
  reviewFlag: string | null;
  reviewNote: string | null;
  /** The billing currency once quoted (an operator credit is in it); null before. */
  currency: string | null;
  /** When the billing record was opened (checkout started); null before checkout. */
  billingStartedAt: string | null;
}

// Raw rows (subscriptionRow) can carry a timestamptz as a string; ORM rows carry a Date.
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const DAY_MS = 86_400_000;

export const opsSubscriptions = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/subscriptions" },
  async (req: {
    limit?: number;
    ids?: string[];
  }): Promise<{ subscriptions: OpsSubscriptionEntry[] }> =>
    guard(async () => {
      const orm = await getOrm();
      const limit = Math.min(Math.max(req.limit ?? 500, 1), 500);
      const where = req.ids ? { id: { $in: req.ids.slice(0, 100) as never[] } } : {};
      // shortcut: one tenant context per academy (as operator-directory); a read model once >500 academies.
      const rows = await withGlobal(orm, (em) =>
        em.find(TenantRow, where, { orderBy: { name: "asc" }, limit }),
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
          reviewFlag: extra.sub?.review_flag ?? null,
          reviewNote: extra.sub?.review_note ?? null,
          currency: extra.sub?.currency ?? null,
          billingStartedAt: iso(extra.sub?.created_at),
        });
      }
      return { subscriptions };
    }),
);

/*
 * Suspension (row 2.41, gap audit G.4): a platform operator's decision, made in the ops console
 * through the Support Service — it checks the Operator Flag, records the reason in the academy's
 * audit log and is the only caller. While `status = suspended` the authHandler reads it through
 * `planState` and platform/service-kit/read-only.ts refuses every call into the academy; nothing is deleted, and
 * reinstating restores `active`. Only an active academy can be suspended: a closing / erasing
 * one is already on its way out, and `setup` is not yet a customer.
 */

export interface TenantStatusChange {
  status: string;
  /** false when the academy was already in the requested state (a repeat is a no-op). */
  changed: boolean;
}

async function setSuspended(
  id: string,
  suspend: boolean,
  reason: string,
): Promise<TenantStatusChange> {
  if (!reason.trim())
    throw coded.invalidArgument("tenancy_reason_is_required", "a reason is required");
  const [from, to] = suspend
    ? (["active", "suspended"] as const)
    : (["suspended", "active"] as const);
  return withGlobal(await getOrm(), async (em) => {
    const t = await em.findOne(TenantRow, { id: id as never });
    if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
    if (t.status === to) return { status: t.status, changed: false };
    if (t.status !== from)
      throw coded.failedPrecondition(
        "tenancy_failed_precondition",
        suspend
          ? "Only an active academy can be suspended"
          : "Only a suspended academy can be reinstated",
      );
    t.status = to;
    await em.flush();
    return { status: to, changed: true };
  });
}

export const opsSuspendTenant = api(
  { expose: false, method: "PUT", path: "/internal/ops/tenancy/:id/suspend" },
  async (req: { id: string; reason: string }): Promise<TenantStatusChange> =>
    guard(() => setSuspended(req.id, true, req.reason ?? "")),
);

export const opsReinstateTenant = api(
  { expose: false, method: "PUT", path: "/internal/ops/tenancy/:id/reinstate" },
  async (req: { id: string; reason: string }): Promise<TenantStatusChange> =>
    guard(() => setSuspended(req.id, false, req.reason ?? "")),
);

/*
 * Billing-country review (row 20.17, owner decision 2026-10-18). The Support Service gates the
 * operator and records the audit with the reason; this does the work. The billing country is
 * pinned at the first quote and changes only here, never from the academy.
 *   clear        drop the flag; the charge stays where it is
 *   requote      move the subscription back to the billing country's own book (prorated), drop the flag
 *   set_country  correct the pinned billing country (the book is not re-quoted; use requote after)
 */
export interface BillingReviewRequest {
  id: string;
  action: "clear" | "requote" | "set_country";
  /** set_country: the ISO 3166-1 alpha-2 code. */
  country?: string;
  reason: string;
  /** The operator's Idempotency-Key; keys the Stripe update so a later cycle is a new one. */
  key: string;
}

export const opsResolveCountryReview = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/billing-review" },
  async (req: BillingReviewRequest): Promise<{ priceBook: string | null; reviewFlag: null }> =>
    guard(async () => {
      if (!req.reason?.trim())
        throw coded.invalidArgument("tenancy_reason_is_required", "a reason is required");
      const orm = await getOrm();
      const { row, quote, offer } = await withTenant(orm, { tenantID: req.id }, async (em) => {
        const r = await subscriptionRow(em);
        return {
          row: r,
          quote: r ? await pricingQuoteOf(em, r) : null,
          // L13 review: a founding academy inside its lock is re-quoted at the target book's
          // founding price, never at list.
          offer: await activeOfferOf(em),
        };
      });
      if (!row || !quote)
        throw coded.notFound("tenancy_academy_has_no_subscription", "academy has no subscription");
      const set = (sql: string, args: unknown[]) =>
        withTenant(orm, { tenantID: req.id }, (em) =>
          em.execute(
            `UPDATE tenant_subscriptions SET ${sql}, updated_at = now()
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
            args,
          ),
        );
      if (req.action === "set_country") {
        if (!/^[A-Za-z]{2}$/.test(req.country ?? ""))
          throw coded.invalidArgument(
            "tenancy_country_must_be_two_letter_iso",
            "country must be a two-letter ISO code",
          );
        await set("billing_country = ?", [req.country!.toUpperCase()]);
        return { priceBook: row.price_book, reviewFlag: null };
      }
      if (req.action === "clear") {
        await set("review_flag = NULL, review_note = NULL, review_flagged_at = NULL", []);
        return { priceBook: row.price_book, reviewFlag: null };
      }
      if (req.action !== "requote")
        throw coded.invalidArgument("tenancy_unknown_action", "unknown action");
      const cat = await billingCatalogue();
      const to = quoteOnBook(priceBookForCountry(row.billing_country), quote, cat.versions);
      const p = billingProvider();
      if (!p || !row.subscription_ref || !row.item_ref || !row.plan || !row.billing_interval)
        throw coded.failedPrecondition(
          "tenancy_academy_has_no_live_subscription",
          "The academy has no live subscription to re-quote",
        );
      const amountMinor = to
        ? ((offer ? offeredPeriodMinor(offer, row.plan, row.billing_interval, to) : null) ??
          quotedPeriodMinor(to, row.plan, row.billing_interval, cat.versions))
        : null;
      if (!to || amountMinor === null)
        throw coded.failedPrecondition(
          "tenancy_billing_country_price_book",
          "The billing country's price book has no price for this plan",
        );
      if (to.book !== quote.book) {
        const priceRef = await p.price({
          plan: row.plan,
          planName: ACADEMY_PLANS[row.plan].name,
          interval: row.billing_interval,
          book: to.book,
          version: to.version,
          amountMinor,
          currency: to.currency,
        });
        await p.changePrice({
          subscriptionRef: row.subscription_ref,
          itemRef: row.item_ref,
          priceRef,
          plan: row.plan,
          interval: row.billing_interval,
          upgrade: false,
          proration: "create_prorations",
          priceBook: to.book,
          idempotencyKey: `${req.id}:requote:${req.key}`,
        });
      }
      await set(
        `price_book = ?, price_book_version = ?, currency = ?,
         review_flag = NULL, review_note = NULL, review_flagged_at = NULL`,
        [to.book, to.version, to.currency],
      );
      return { priceBook: to.book, reviewFlag: null };
    }),
);

/*
 * Account actions from the ops console (feedback #62). The Support Service gates the operator,
 * needs a reason and records the audit; these do the work in the academy's own tenant context.
 *   trial   extend (or restart) the trial by `days` from the later of now and the current end;
 *           refused once the academy pays (a live Stripe subscription owns its dates). For a
 *           founding academy without a card this extends its free period (ACA-2135)
 *   coupon  a percentage off the academy's subscription for some months (a Stripe coupon), on
 *           the subscription now, or on its first checkout when it has none yet (ACA-2135)
 *   plan    set the plan of an academy that has no live subscription (trial / provisioned);
 *           a paying academy changes plan through its own billing page (Stripe prorates)
 *   credit  a customer-balance credit on the platform Stripe account, in the academy's currency
 */

/** Subscription statuses where Stripe, not tenancy, owns the plan and its dates. */
const LIVE_BILLING = new Set(["active", "trialing", "past_due", "unpaid", "incomplete"]);
export const MAX_TRIAL_EXTENSION_DAYS = 90;

export const opsExtendTrial = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/trial" },
  async (req: {
    id: string;
    days: number;
  }): Promise<{ trialEndsAt: string; before: string | null }> =>
    guard(async () => {
      if (!Number.isInteger(req.days) || req.days < 1 || req.days > MAX_TRIAL_EXTENSION_DAYS)
        throw coded.invalidArgument(
          "tenancy_days_must_be_1",
          `days must be 1–${MAX_TRIAL_EXTENSION_DAYS}`,
        );
      const out = await withTenant(await getOrm(), { tenantID: req.id }, async (em) => {
        const sub = await subscriptionRow(em);
        if (sub?.subscription_ref && LIVE_BILLING.has(sub.status ?? ""))
          throw coded.failedPrecondition(
            "tenancy_this_academy_pays_by_subscription",
            "This academy pays by subscription; its trial is over",
          );
        const row = await em.findOne(TenantPlanRow, {});
        if (!row)
          throw coded.failedPrecondition(
            "tenancy_this_academy_has_no_plan_record",
            "This academy has no plan record",
          );
        const now = new Date();
        const before = row.trialEndsAt ?? null;
        const from = Math.max(now.getTime(), before?.getTime() ?? 0);
        row.trialEndsAt = new Date(from + req.days * DAY_MS);
        row.status = "trialing";
        row.trialNoticeOffset = null;
        // ACA-2135: a founding academy's free period is this trial; extending it moves the card
        // request too, so the notice goes out again before the new end (founding-notice.ts).
        if (row.offer) row.offerNoticeSentAt = null;
        row.updatedAt = now;
        await em.flush();
        return { trialEndsAt: row.trialEndsAt.toISOString(), before: iso(before) };
      });
      await publishAccountNotice(req.id, {
        dedupeKey: `operator:trial_extended:${out.trialEndsAt}`,
        audience: "owners",
        kind: "trial_extended",
        trialEndsAt: out.trialEndsAt,
      });
      return out;
    }),
);

export const opsChangePlan = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/plan" },
  async (req: { id: string; plan: string }): Promise<{ plan: string; before: string | null }> =>
    guard(async () => {
      if (!isAcademyPlanId(req.plan))
        throw coded.invalidArgument("tenancy_unknown_plan", "unknown plan");
      const out = await withTenant(await getOrm(), { tenantID: req.id }, async (em) => {
        const sub = await subscriptionRow(em);
        if (sub?.subscription_ref && LIVE_BILLING.has(sub.status ?? ""))
          throw coded.failedPrecondition(
            "tenancy_this_academy_pays_by_subscription_change",
            "This academy pays by subscription; change the plan from its billing page",
          );
        const now = new Date();
        const row = await em.findOne(TenantPlanRow, {});
        const before = row?.plan ?? null;
        if (row) {
          row.plan = req.plan;
          // A provisioned or read-only academy becomes active on the chosen plan; a trial stays a trial.
          if (row.status !== "trialing") row.status = "active";
          row.updatedAt = now;
        } else
          em.create(TenantPlanRow, {
            tenantId: parseId("tenant", req.id),
            plan: req.plan,
            source: "operator",
            status: "active",
            trialEndsAt: null,
            trialNoticeOffset: null,
            startedAt: now,
            updatedAt: now,
          });
        await em.flush();
        return { plan: req.plan, before };
      });
      if (out.before !== out.plan)
        await publishAccountNotice(req.id, {
          dedupeKey: `operator:plan_changed:${out.before ?? "none"}:${out.plan}:${Date.now()}`,
          audience: "owners",
          kind: "plan_changed",
          plan: out.plan,
        });
      return out;
    }),
);

/**
 * Mark an academy live (leave setup mode) without the readiness steps: the pilot, where the plan
 * step (still on the trial) can't be met. The Support Service gates the operator, requires the
 * reason and audits. Idempotent: an academy that is already live (or a sandbox) is unchanged.
 */
export const opsMarkLive = api(
  { expose: false, method: "PUT", path: "/internal/ops/tenancy/:id/live" },
  async (req: { id: string }): Promise<{ liveAt: string; changed: boolean }> =>
    guard(async () => {
      const out = await withGlobal(await getOrm(), async (em) => {
        const t = await em.findOne(TenantRow, { id: req.id as never });
        if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
        if (t.sandboxOf != null)
          throw coded.failedPrecondition(
            "tenancy_sandbox_is_always_live_there",
            "A sandbox is always live; there is nothing to do",
          );
        if (t.liveAt) return { liveAt: t.liveAt.toISOString(), changed: false };
        t.liveAt = new Date();
        await em.flush();
        return { liveAt: t.liveAt.toISOString(), changed: true };
      });
      if (out.changed) {
        await publishAccountNotice(req.id, {
          dedupeKey: `operator:went_live:${out.liveAt}`,
          audience: "owners",
          kind: "went_live",
        });
        // V6: family invites held while in setup mode go out now (a failure never fails Mark live).
        await releaseHeldInvitesOnLive(req.id);
      }
      return out;
    }),
);

export const MAX_CREDIT_MINOR = 10_000_000;

export const opsApplyCredit = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/credit" },
  async (req: {
    id: string;
    amountMinor: number;
    description: string;
    key: string;
  }): Promise<{ amountMinor: number; currency: string; ref: string }> =>
    guard(async () => {
      if (
        !Number.isInteger(req.amountMinor) ||
        req.amountMinor < 1 ||
        req.amountMinor > MAX_CREDIT_MINOR
      )
        throw coded.invalidArgument(
          "tenancy_amountminor_must_be_positive_whole_number",
          "amountMinor must be a positive whole number of minor units",
        );
      const row = await withTenant(await getOrm(), { tenantID: req.id }, (em) =>
        subscriptionRow(em),
      );
      if (!row?.customer_ref || !row.currency)
        throw coded.failedPrecondition(
          "tenancy_this_academy_has_no_billing_customer",
          "This academy has no billing customer yet",
        );
      const p = billingProvider();
      if (!p)
        throw coded.failedPrecondition(
          "tenancy_billing_is_not_configured",
          "Billing is not configured in this environment",
        );
      const ref = await p.credit({
        customerRef: row.customer_ref,
        amountMinor: req.amountMinor,
        currency: row.currency,
        description: `Academorix credit: ${req.description}`,
        idempotencyKey: `${req.id}:credit:${req.key}`,
      });
      await publishAccountNotice(req.id, {
        dedupeKey: `operator:credit_applied:${req.key}`,
        audience: "owners",
        kind: "credit_applied",
        amountMinor: req.amountMinor,
        currency: row.currency,
      });
      return { amountMinor: req.amountMinor, currency: row.currency, ref };
    }),
);

export interface OpsCouponResponse {
  couponRef: string;
  percentOff: number;
  months: number;
  /**
   * `subscription`: on the running subscription now; `checkout`: on the academy's first checkout;
   * `trial_end` (ACA-2161): waiting for the trial to end, then put on the subscription.
   */
  appliesTo: "subscription" | "checkout" | "trial_end";
}

/**
 * ACA-2135: an operator's coupon for one academy (the Support Service gates the operator, needs a
 * reason and records the audit). A Stripe coupon on the billing provider (the same adapter and test
 * double as every other billing call): `percentOff` off for `months` months. With a billing
 * subscription it is applied now; without one (a founding academy that has not added a card) it
 * waits on the billing record and the first checkout applies it. During a trial it waits too and
 * is put on the subscription when the trial ends (ACA-2161: a repeating coupon counts its months
 * from when it is applied, so one applied earlier would run out before the first charge). Never
 * charges anything itself. The Stripe Customer it may open uses the academy's one customer key.
 */
export const opsApplyCoupon = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/coupon" },
  async (req: {
    id: string;
    percentOff: number;
    months: number;
    /** The operator's idempotency key (the same key makes the same coupon). */
    key: string;
  }): Promise<OpsCouponResponse> =>
    guard(async () => {
      const problem = opsCouponProblem(req.percentOff, req.months);
      if (problem) throw coded.invalidArgument("tenancy_coupon_out_of_bounds", problem);
      const p = billingProvider();
      if (!p)
        throw coded.failedPrecondition(
          "tenancy_billing_is_not_configured",
          "Billing is not configured in this environment",
        );
      const orm = await getOrm();
      const { row, name, quote } = await withTenant(orm, { tenantID: req.id }, async (em) => {
        const r = await subscriptionRow(em);
        const t = await em.findOne(TenantRow, { id: req.id as never }, { fields: ["name"] });
        return {
          row: r,
          name: t?.name ?? "Academy",
          quote: await pricingQuoteOf(em, r),
        };
      });
      const refusal = couponRefusal(row, new Date());
      if (refusal) throw coded.failedPrecondition(refusal.code, refusal.message);
      const couponRef = await p.coupon({
        percentOff: req.percentOff,
        months: req.months,
        name: `Academorix ${req.percentOff}% off, ${req.months} mo`,
        tenantId: req.id,
        idempotencyKey: `${req.id}:coupon:${req.key}`,
      });
      // A trialing subscription (or the founding / standard trial before any subscription) keeps the
      // coupon waiting: applied now it would run out before the first charge (ACA-2161).
      const running =
        livePlanOf(row) && row?.subscription_ref && row.status !== "trialing"
          ? row.subscription_ref
          : null;
      const inTrial = row?.status === "trialing";
      if (running)
        await p.applyCoupon({
          subscriptionRef: running,
          couponRef,
          idempotencyKey: `${req.id}:coupon-apply:${req.key}`,
        });
      // No billing record yet (no card was ever asked for): open one, as a first checkout does.
      const customerRef =
        row?.customer_ref ??
        (await p.createCustomer({
          tenantId: req.id,
          name,
          priceBook: quote.book,
          billingCountry: quote.billingCountry,
          idempotencyKey: customerIdempotencyKey(req.id),
        }));
      await withTenant(orm, { tenantID: req.id }, async (em) => {
        await em.execute(
          `INSERT INTO tenant_subscriptions (tenant_id, customer_ref)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?)
           ON CONFLICT (tenant_id) DO NOTHING`,
          [customerRef],
        );
        await em.execute(
          `UPDATE tenant_subscriptions
              SET coupon_ref = ?, coupon_percent_off = ?, coupon_months = ?,
                  coupon_applied_at = ${running ? "now()" : "NULL"}, updated_at = now()
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
          [couponRef, req.percentOff, req.months],
        );
      });
      return {
        couponRef,
        percentOff: req.percentOff,
        months: req.months,
        appliesTo: running ? "subscription" : inTrial ? "trial_end" : "checkout",
      };
    }),
);
