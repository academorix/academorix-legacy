import {
  ACADEMY_PLANS,
  CATALOGUE_PRICE_BOOK_BASE,
  CODE_BILLING_CATALOGUE,
  TRIAL_DAYS,
  TRIAL_PLAN,
  effectivePlanStatus,
  isAcademyPlanId,
  isAcademyPlanStatus,
  isPriceBookId,
  isSelfServePlan,
  parseId,
  priceQuote,
  quoteForPlanChange,
  quotedPeriodMinor,
  SELF_SERVE_PLANS,
  BILLING_INTERVALS,
  type BillingInterval,
  trialDaysLeft,
  trialDay,
  trialEndsAt,
  trialSweepStep,
  trialNoticeFacts,
  endOfServiceBase,
  END_OF_SERVICE_FROM_KEY,
  endOfServiceFromValue,
  type AcademyPlanId,
  type AcademyPlanStatus,
  type PriceBookId,
  type PriceQuote,
  foundingOffer,
  isFoundingOfferKey,
  offerActive,
  offerFirstChargeAt,
  offerIsFree,
  offeredPeriodMinor,
  offerLockedUntil,
  offerPriceFor,
  type OfferMarket,
  type FoundingOffer,
  type BillingCatalogue,
} from "@academorix/domain";
import { TENANT_FILTER, withGlobal, withTenant, type TenantFilterArgs } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import { iam, people, settings } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "#lib/authz";
import { localDevOnly } from "@academorix/backend-kit/dev-only";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { UNKNOWN_PLAN_STATUS } from "#lib/app-gate";
import { assertPlanRoom } from "#lib/plan-limits";
import { authAs } from "#lib/synthetic-auth";
import { recordAudit } from "../functions/audit-publish.function";
import {
  suspensionFacts,
  type AcademySuspensionFacts,
} from "../functions/suspension-facts.function";
import { idempotencyStore } from "../../../infra/cache";
import { ScopeRow, TenantPlanRow, TenantRow } from "../../../database/entities/entities";
import { beginTrialArchive, restoreTrialArchive } from "../../erasure/actions/erasure.action";
import { trialReminder } from "../../../infra/topics";
import { foundingTerms } from "../../founding/services/founding-terms.service";
import { subscriptionRow, type SubscriptionRow } from "../functions/subscription-row.function";
import { billingProvider } from "../../billing/services/billing-provider.service";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { planOverage, type PlanOverageWire } from "./plan-overage";
import { getOrm } from "../../../database/orm";

/*
 * The academy's Academorix plan (`tenant_plans`, RLS ENABLE + FORCE). Tenant from AuthData only.
 *
 * Owner decision 2026-10-03: sign-up starts a 15-day trial on Pro (`status = trialing`); the
 * trial's limits are Pro's. When the trial ends without a chosen plan the academy is
 * `read_only`: every read works, every write is refused centrally (platform/service-kit/read-only.ts, fed by
 * `planState` through the authHandler) until `POST /tenancy/plan/choose` makes it `active`.
 * Nothing is deleted. The hourly `tenancy-trial-sweep` writes `read_only` back and emits the
 * day-10 / day-14 reminders (`tenancy.trial-reminder` → notifications, email + in-app).
 *
 *   GET  /tenancy/plan                    the plan, status, trial end, days left, limits, usage,
 *                                         entitlements (features, storage, managed messages)
 *   POST /tenancy/plan/choose             choose Starter / Pro / Business (settings.billing.manage);
 *                                         works while read-only — it is the way out
 *   POST /internal/tenancy/plan-limits    the caller's plan + status (people / iam limits)
 *   POST /internal/tenancy/plan-state     whether a tenant is read-only (the authHandler)
 *   POST /internal/tenancy/plan           set a plan (sales; tests)
 *   POST /internal/tenancy/trial-sweep    the cron body
 */

export interface PlanState {
  plan: AcademyPlanId;
  /** The status that applies now (a passed trial is read_only even before the sweep). */
  status: AcademyPlanStatus;
  trialEndsAt: Date | null;
  /** L13: the founding offer key from the invite, or null. */
  offer?: string | null;
  /** When the offer was granted (the free months run from here); null without one. */
  offerGrantedAt?: Date | null;
  /** ACA-2135: when the first-charge notice went out; null until it has. */
  offerNoticeSentAt?: Date | null;
}

/**
 * The plan record of the tenant `em` is bound to: `state` null with `unknownPlan` false = no plan
 * record (sales-provisioned: no limits); `state` null with `unknownPlan` true = a record whose plan
 * id this build does not know (lead row PL-5a: the app gate refuses it, plan limits do not).
 */
export async function planRecordOf(
  em: EntityManager,
  now = new Date(),
): Promise<{ state: PlanState | null; unknownPlan: boolean }> {
  const row = await em.findOne(TenantPlanRow, {});
  if (!row) return { state: null, unknownPlan: false };
  if (!isAcademyPlanId(row.plan)) return { state: null, unknownPlan: true };
  const stored = isAcademyPlanStatus(row.status) ? row.status : "active";
  return {
    state: {
      plan: row.plan,
      status: effectivePlanStatus(stored, row.trialEndsAt ?? null, now),
      trialEndsAt: row.trialEndsAt ?? null,
      offer: row.offer ?? null,
      offerGrantedAt: row.offerGrantedAt ?? null,
      offerNoticeSentAt: row.offerNoticeSentAt ?? null,
    },
    unknownPlan: false,
  };
}

/**
 * The plan of the tenant `em` is bound to; null = no plan record (sales-provisioned: no limits),
 * and also a record with a plan id this build does not know (every limit treats both alike; only
 * the plan view tells them apart, `planRecordOf`).
 */
export async function planOf(em: EntityManager, now = new Date()): Promise<PlanState | null> {
  return (await planRecordOf(em, now)).state;
}

export async function liveBranchCount(em: EntityManager): Promise<number> {
  return em.count(ScopeRow, { type: "branch", status: { $ne: "archived" } });
}

/**
 * Athletes (people) and staff logins (iam) counted against the plan, for the tenant `em` is bound
 * to — asked as that tenant (server-built AuthData). A count whose owner is down is null.
 */
export async function planUsageCounts(
  em: EntityManager,
): Promise<{ athletes: number | null; staffLogins: number | null }> {
  const p = em.getFilterParams<TenantFilterArgs>(TENANT_FILTER) as TenantFilterArgs | undefined;
  if (!p?.tenantId) return { athletes: null, staffLogins: null };
  const authData = authAs({ tenantID: p.tenantId, name: "Plan usage" });
  const [athletes, logins] = await Promise.allSettled([
    people.athleteUsage({ authData }),
    iam.staffLoginUsage({ authData }),
  ]);
  return {
    athletes: athletes.status === "fulfilled" ? athletes.value.athletes : null,
    staffLogins: logins.status === "fulfilled" ? logins.value.staffLogins : null,
  };
}

/** Refuse (upgrade prompt) when `adding` more branches would pass the plan. */
export async function assertBranchRoom(em: EntityManager, adding = 1): Promise<void> {
  const s = await planOf(em);
  assertPlanRoom(s?.plan ?? null, "branches", await liveBranchCount(em), adding, s?.status);
}

/**
 * The trial record a new academy starts with. Its length is the catalogue's (the stored version in
 * force when it starts); the end is then stored, so a later edit never moves a running trial.
 */
export function newTrial(now: Date, cat: BillingCatalogue = CODE_BILLING_CATALOGUE) {
  return {
    plan: TRIAL_PLAN,
    status: "trialing" as const,
    trialEndsAt: trialEndsAt(now, cat.trial.days),
    /** Stored with the trial: its start and its reminder days are worked out from it, never from today's catalogue. */
    trialDays: cat.trial.days,
    trialNoticeOffset: null,
  };
}

/** The quote an academy is priced on, and the billing country it is bound to. */
export type PricingQuote = PriceQuote & { billingCountry: string | null };

let priceClock: () => Date = () => new Date();

/** The time prices are quoted at (tests move it across a price-book version's start). */
export const priceNow = (): Date => priceClock();

/** Tests only: quote prices as of `now` (null restores the real clock). */
export function overridePriceClock(now: (() => Date) | null): void {
  priceClock = now ?? (() => new Date());
}

/** Stripe statuses of a subscription that is still running (billing.ts uses the same set). */
export const LIVE_SUBSCRIPTION = new Set(["active", "trialing", "past_due"]);

/** The plan of the academy's running subscription, or null when none runs. */
export function livePlanOf(row: SubscriptionRow | null | undefined): AcademyPlanId | null {
  return row?.subscription_ref &&
    row.status &&
    LIVE_SUBSCRIPTION.has(row.status) &&
    isAcademyPlanId(row.plan)
    ? row.plan
    : null;
}

/**
 * The quote a checkout or plan change for `plan` is charged on (D1, M6): a running subscription
 * keeps its pinned price for the plan it is on; any other plan, or a new subscription, is the
 * version in force. The plan view prices every plan with this too, so the console shows exactly
 * what `subscribeAcademyPlan` charges (H1).
 */
export function chargeQuote(
  pinned: PricingQuote,
  row: SubscriptionRow | null | undefined,
  plan: AcademyPlanId,
  now: Date,
  cat: BillingCatalogue = CODE_BILLING_CATALOGUE,
): PricingQuote {
  return { ...pinned, ...quoteForPlanChange(pinned, livePlanOf(row), plan, now, cat.versions) };
}

/**
 * The price-book version whose allowances apply (M5): the pin of a running subscription; null
 * (the current figures) without one.
 */
export function allowanceVersionOf(row: SubscriptionRow | null | undefined): number | null {
  if (!livePlanOf(row)) return null;
  return row!.price_book_version ?? (row!.price_book ? null : 1);
}

/**
 * The price-book quote of the tenant `em` is bound to (row 20.17): the one pinned on its
 * subscription (grandfathered), else the quote for its billing country — the country it signed
 * up in, never anything the client sends — at `now`.
 */
export async function pricingQuoteOf(
  em: EntityManager,
  row?: SubscriptionRow | null,
  now = priceNow(),
): Promise<PricingQuote> {
  const r = row === undefined ? await subscriptionRow(em) : row;
  const cat = await billingCatalogue(now);
  const billingCountry =
    r?.billing_country ??
    (
      await em.execute<{ country: string | null }[]>(
        `SELECT country FROM tenants WHERE id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
      )
    )[0]?.country ??
    null;
  // A subscription from before price books was priced on the AED list: version 1 of `high`.
  const pinned =
    !r?.price_book && r?.subscription_ref
      ? { book: "high" as const, version: 1, currency: "AED" }
      : r && isPriceBookId(r.price_book)
        ? {
            book: r.price_book,
            version: r.price_book_version ?? undefined,
            currency: r.currency ?? undefined,
          }
        : null;
  // A version made from the stored catalogue that is no longer served (the flag was switched off
  // after an academy was pinned to it) must stop the charge, never re-quote it on another price.
  if (pinned?.version && pinned.version >= CATALOGUE_PRICE_BOOK_BASE) {
    if (!cat.versions.some((v) => v.version === pinned.version))
      throw coded.failedPrecondition(
        "tenancy_price_book_version_unavailable",
        "The price list this academy is on cannot be read right now. Try again shortly.",
      );
  }
  return { ...priceQuote(billingCountry, now, pinned, cat.versions), billingCountry };
}

export interface AcademyPlanWire {
  plan: string | null;
  name: string;
  /**
   * trialing | active | read_only; null with no plan record (sales-provisioned); `unknown_plan`
   * (with `plan` null) when the record names a plan id this build does not know (PL-5a).
   */
  status: string | null;
  /** ISO time the trial ends (also kept after it ended); null when there was no trial. */
  trialEndsAt: string | null;
  /** Whole days left in a running trial; null when not trialing. */
  daysLeft: number | null;
  /**
   * ACA-2135: which kind of trial is running, so no screen mixes the two: `founding` while a
   * founding academy's free months run (the trial is those months; `trialEndsAt` is their end),
   * `trial` for the standard 15-day trial, null when not trialing. Sent to every member (it says
   * nothing about what the academy pays; that stays in `offer`, for billing managers).
   */
  trialKind: "trial" | "founding" | null;
  limits: {
    athletes: number | null;
    athletesHardCap: boolean;
    branches: number | null;
    staffLogins: number | null;
  } | null;
  usage: { branches: number; athletes: number | null; staffLogins: number | null };
  /**
   * What the plan includes (row 20.40): feature keys (`PlanFeatureKey`), file storage in bytes and
   * managed-sender messages per month per channel (`null` = unlimited). Null with no plan record
   * (sales-provisioned): everything included.
   */
  entitlements: {
    features: string[];
    storageBytes: number | null;
    managedMessagesPerMonth: number | null;
  } | null;
  /**
   * The Academorix subscription's Stripe status (`past_due` while a renewal is being retried,
   * the console warns); null before the academy subscribed.
   */
  billingStatus: string | null;
  /**
   * L13: the founding offer the academy holds, or null. Amounts are integer minor units for the
   * academy's own market (book and currency): `monthly`, and `yearly` (12 × monthly, the server's
   * figure; screens never compute it). `applies` is true only while the offer prices a checkout now;
   * otherwise `notApplicable` says why: `no_price_for_market` (no founding price set for this
   * currency yet, amounts null) or `lock_ended`. `lockedUntil` is when the promised price ends.
   */
  offer: {
    key: string;
    plan: string;
    monthly: { amountMinor: number; currency: string } | null;
    yearly: { amountMinor: number; currency: string } | null;
    /** Months free (or at the offer price) from the start date (`foundingOffer.freeMonths`). */
    lockMonths: number;
    lockedUntil: string | null;
    /** ACA-2135: true when the offer charges nothing during its months (the default). */
    free: boolean;
    /** When the first charge at list price falls (ISO), or null without a start date. */
    firstChargeAt: string | null;
    /** Days of notice before that charge (`foundingOffer.noticeDays`). */
    noticeDays: number;
    applies: boolean;
    notApplicable: "no_price_for_market" | "lock_ended" | null;
  } | null;
  /**
   * The regional price book the academy is priced on (row 20.17): book, version and currency
   * (pinned once subscribed), and the billing country it follows. Prices per plan come from
   * `quotedPeriodMinor` in @academorix/domain.
   */
  pricing: {
    billingCountry: string | null;
    priceBook: PriceBookId;
    version: number;
    currency: string;
  };
  /**
   * H1: what choosing each self-serve plan charges now, per interval, in integer minor units —
   * the same quote `subscribeAcademyPlan` uses (`chargeQuote`). `held` is true on the plan a
   * running subscription is on when its pinned price is below today's list (a grandfathered
   * price kept while the academy stays on that plan). A founding offer, when it applies, is in
   * `offer` and wins over these figures.
   */
  prices: {
    plan: string;
    interval: BillingInterval;
    amountMinor: number | null;
    currency: string;
    held: boolean;
  }[];
  /**
   * R1-73 (ACA-840): what the plan bills above its allowance this month from today's counts, in
   * the academy's currency (`planOverage`): athletes past the tolerance, extra branches / staff
   * logins, the best-price adjustment. Null outside an active self-serve plan, and for members
   * without `settings.billing.manage` (it says what the academy pays).
   */
  overage: PlanOverageWire | null;
}

/** H1: the charge for every self-serve plan and interval (see `AcademyPlanWire.prices`). */
export function planPrices(
  quote: PricingQuote,
  row: SubscriptionRow | null | undefined,
  now: Date,
  cat: BillingCatalogue = CODE_BILLING_CATALOGUE,
): AcademyPlanWire["prices"] {
  return SELF_SERVE_PLANS.flatMap((plan) =>
    BILLING_INTERVALS.map((interval) => {
      const q = chargeQuote(quote, row, plan, now, cat);
      const amountMinor = quotedPeriodMinor(q, plan, interval, cat.versions);
      const today = quotedPeriodMinor(
        chargeQuote(quote, null, plan, now, cat),
        plan,
        interval,
        cat.versions,
      );
      const held =
        livePlanOf(row) === plan && amountMinor !== null && today !== null && amountMinor < today;
      return { plan, interval, amountMinor, currency: q.currency, held };
    }),
  );
}

/** The plan view's `status`: the plan's, else `unknown_plan` for an unrecognised plan id (PL-5a), else null. */
export const planStatusWire = (s: PlanState | null, unknownPlan: boolean): string | null =>
  s?.status ?? (unknownPlan ? UNKNOWN_PLAN_STATUS : null);

export async function planView(em: EntityManager, now = new Date()): Promise<AcademyPlanWire> {
  const { state: s, unknownPlan } = await planRecordOf(em, now);
  const def = s ? ACADEMY_PLANS[s.plan] : null;
  const trialing = s?.status === "trialing";
  const sub = await subscriptionRow(em);
  const priceAt = priceNow();
  const cat = await billingCatalogue(priceAt);
  const quote = await pricingQuoteOf(em, sub, priceAt);
  const usage = { branches: await liveBranchCount(em), ...(await planUsageCounts(em)) };
  return {
    plan: s?.plan ?? null,
    name: def?.name ?? "Custom",
    status: planStatusWire(s, unknownPlan),
    trialEndsAt: s?.trialEndsAt?.toISOString() ?? null,
    daysLeft: trialing && s.trialEndsAt ? trialDaysLeft(s.trialEndsAt, now) : null,
    trialKind: trialKindOf(s),
    limits: def ? { ...def.limits, athletesHardCap: trialing || def.limits.athletesHardCap } : null,
    usage,
    entitlements: def
      ? {
          features: [...def.features],
          storageBytes: def.storageBytes,
          managedMessagesPerMonth: def.managedMessagesPerMonth,
        }
      : null,
    billingStatus: sub?.status ?? null,
    offer: offerWire(
      s?.offer ?? null,
      quote,
      s?.offerGrantedAt ?? null,
      now,
      await foundingTerms(),
      {
        noticeSentAt: s?.offerNoticeSentAt ?? null,
        trialEnd: sub?.status === "trialing" ? (sub.trial_end ?? null) : null,
      },
    ),
    pricing: {
      billingCountry: quote.billingCountry,
      priceBook: quote.book,
      version: quote.version,
      currency: quote.currency,
    },
    prices: planPrices(quote, sub, priceAt, cat),
    overage: planOverage(s?.plan ?? null, s?.status ?? null, usage, quote.currency),
  };
}

/** `GET /tenancy/plan`: the plan view plus what this caller may do about it. */
export interface AcademyPlanForCaller extends AcademyPlanWire {
  /**
   * Whether the caller holds `settings.billing.manage` (backlog S18). The console shows the trial
   * countdown and the "Choose plan" / "Update card" actions only to these people; the write
   * endpoints check the permission again.
   */
  canManageBilling: boolean;
}

/**
 * The founding offer that prices a charge for this academy now (L13), or null: held, still in the
 * catalogue, and inside its months. Checkout, the country guard and the operator re-quote all use
 * it. The terms are the Ops-global settings in force (ACA-2135).
 */
export async function activeOfferOf(
  em: EntityManager,
  now = new Date(),
): Promise<FoundingOffer | null> {
  const s = await planOf(em, now);
  const o = foundingOffer(s?.offer ?? null, await foundingTerms());
  return o && offerActive(o, s?.offerGrantedAt ?? null, now) ? o : null;
}

/**
 * The plan wire's founding offer (L13, ACA-2135); null without one or for a key no longer in the
 * catalogue. `firstChargeAt` is the subscription's own trial end once it has one (Stripe charges
 * then), else the end of the free months, never sooner than the notice period allows.
 */
export function offerWire(
  key: string | null,
  market: OfferMarket,
  grantedAt: Date | null,
  now: Date,
  terms: FoundingOffer,
  extra: { noticeSentAt?: Date | null; trialEnd?: Date | string | null } = {},
): AcademyPlanWire["offer"] {
  const o = foundingOffer(key, terms);
  if (!o || !key) return null;
  const price = offerPriceFor(o, market);
  const lockedUntil = grantedAt ? offerLockedUntil(o, grantedAt) : null;
  const active = offerActive(o, grantedAt, now);
  const firstChargeAt = extra.trialEnd
    ? new Date(extra.trialEnd)
    : grantedAt
      ? offerFirstChargeAt(o, grantedAt, { noticeSentAt: extra.noticeSentAt ?? null })
      : null;
  return {
    key,
    plan: o.plan,
    monthly: price ? { amountMinor: price.monthlyPriceMinor, currency: price.currency } : null,
    yearly: price
      ? {
          amountMinor: offerIsFree(o) ? 0 : (offeredPeriodMinor(o, o.plan, "year", market) ?? 0),
          currency: price.currency,
        }
      : null,
    lockMonths: o.lockMonths,
    lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
    free: offerIsFree(o),
    firstChargeAt: firstChargeAt ? firstChargeAt.toISOString() : null,
    noticeDays: o.noticeDays,
    applies: !!price && active,
    notApplicable: !price ? "no_price_for_market" : !active ? "lock_ended" : null,
  };
}

/** `GET /tenancy/plan` — the active academy's plan, trial state, limits and branches used. */
export const academyPlan = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/plan" },
  async (): Promise<AcademyPlanForCaller> =>
    guard(async () => {
      const a = tenantCaller();
      const view = await withTenant(await getOrm(), a, (em) => planView(em));
      // L13 review: what the academy pays Academorix (the founding offer and until when) is for
      // the people who manage billing; every other member sees the plan without it.
      const canManageBilling = can(a, "settings.billing.manage", null);
      return canManageBilling
        ? { ...view, canManageBilling }
        : { ...view, offer: null, overage: null, canManageBilling };
    }),
);

interface ChoosePlanRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  plan: string;
}

/**
 * `POST /tenancy/plan/choose` — the owner (or whoever holds `settings.billing.manage`) picks
 * Starter, Pro or Business. The academy becomes `active` at once (lifting read-only); Enterprise
 * is arranged with sales. Exempt from the read-only guard: it is how an expired trial resumes.
 */
export const choosePlan = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/plan/choose",
    // READ_ONLY_EXEMPT (platform/service-kit/read-only.ts) — Encore needs the literal here.
    tags: ["read-only-exempt"],
  },
  async (req: ChoosePlanRequest): Promise<AcademyPlanWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      if (!isAcademyPlanId(req.plan))
        throw coded.invalidArgument("tenancy_unknown_plan", "unknown plan");
      if (!isSelfServePlan(req.plan))
        throw coded.failedPrecondition(
          "tenancy_enterprise_is_arranged_with_our_sales",
          "Enterprise is arranged with our sales team",
        );
      // Where Stripe billing is live, a plan is paid for: POST /tenancy/billing/subscribe.
      if (billingProvider()?.name === "stripe")
        throw coded.failedPrecondition(
          "tenancy_choose_and_pay_for_plan",
          "Choose and pay for a plan in Settings → Billing",
        );
      const plan = req.plan;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "choosePlan",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { before, view } = await withTenant(orm, a, async (em) => {
            const now = new Date();
            const row = await em.findOne(TenantPlanRow, {});
            const prev = row ? { plan: row.plan, status: row.status } : null;
            if (row) {
              row.plan = plan;
              row.status = "active";
              row.updatedAt = now;
            } else
              em.create(TenantPlanRow, {
                tenantId: parseId("tenant", a.tenantID),
                plan,
                source: "self_serve",
                status: "active",
                trialEndsAt: null,
                trialDays: null,
                trialNoticeOffset: null,
                startedAt: now,
                updatedAt: now,
              });
            await em.flush();
            return { before: prev, view: await planView(em, now) };
          });
          await recordAudit(a, a.tenantID, {
            action: "plan.changed",
            scopePath: rootPath(a.grantedPaths),
            target: { type: "settings", id: `${a.tenantID}:plan`, label: "Plan" },
            changes: [
              { field: "plan", before: before?.plan ?? null, after: plan, class: "public" },
              { field: "status", before: before?.status ?? null, after: "active", class: "public" },
            ],
            reason: before?.status === "active" ? "Plan changed" : "Plan chosen after the trial",
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

/** Internal: the caller's academy plan and its status (people / iam enforce its limits). */
export const planLimits = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/plan-limits" },
  async (): Promise<{
    plan: string | null;
    status: string | null;
    /** M5: the running subscription's pinned price-book version (its allowances); null = current. */
    pinnedVersion: number | null;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const [s, row] = await withTenant(
        await getOrm(),
        a,
        async (em) => [await planOf(em), await subscriptionRow(em)] as const,
      );
      return {
        plan: s?.plan ?? null,
        status: s?.status ?? null,
        pinnedVersion: allowanceVersionOf(row),
      };
    }),
);

/**
 * Internal, called by the authHandler for every request that enters a tenant: whether the
 * academy is read-only now. `tenantId` is the membership-checked tenant of the session, never
 * client input. A tenant without a plan record (sales-provisioned) is never read-only.
 */
export const planState = api(
  { expose: false, method: "POST", path: "/internal/tenancy/plan-state" },
  async (req: {
    tenantId: string;
  }): Promise<{ readOnly: boolean; suspended?: boolean; staffReadOnly?: boolean }> =>
    guard(async () => {
      const [s, status, dunning] = await withTenant(
        await getOrm(),
        { tenantID: req.tenantId },
        async (em) =>
          [
            await planOf(em),
            (await em.findOne(TenantRow, { id: req.tenantId as never }))?.status ?? "",
            (await subscriptionRow(em))?.dunning_stage ?? null,
          ] as const,
      );
      // A closing academy is read-only for its whole grace period, and stays so while erasing
      // (tenant-erasure policy).
      const readOnly =
        ["closing", "erasing", "erased"].includes(status) || s?.status === "read_only";
      // An operator-suspended academy, or one unpaid past the suspend threshold (row 2.71): every
      // call is refused (platform/service-kit/read-only.ts). An unpaid academy past the read-only threshold is
      // read-only for staff only — the authHandler applies `staffReadOnly` to staff grants, so
      // families are unaffected. Each flag is present only when true, so the common answer stays
      // `{ readOnly }`.
      return {
        readOnly,
        ...(status === "suspended" || dunning === "suspended" ? { suspended: true } : {}),
        ...(dunning === "read_only" ? { staffReadOnly: true } : {}),
      };
    }),
);

/**
 * `GET /tenancy/suspension` — why the caller's academy is suspended, for the console's suspended
 * home (ACA-3186, board SafetyAlwaysSuspended): who suspended it (a platform operator, or the
 * Academorix renewal unpaid past the suspend threshold) and whether the caller can pay the overdue
 * invoice, which restores it at once. The cause and the unpaid date go to billing managers
 * (`settings.billing.manage`) only; every other member gets `suspended` and nothing about billing
 * (rule in suspension-facts.function.ts). Tenant from the session, never from input.
 *
 * Fails closed: when the academy's own row can't be read the answer is unknown, refused with
 * `failed_precondition` `tenancy_suspension_unknown`, never `suspended: false` (the console then
 * keeps its neutral suspended banner, without the way out).
 */
export const academySuspension = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/suspension",
    // READ_ONLY_EXEMPT (platform/service-kit/read-only.ts): the suspended academy's own explanation
    // and its way out stay readable while every other call is refused. Encore needs the literal.
    tags: ["read-only-exempt"],
  },
  async (): Promise<AcademySuspensionFacts> =>
    guard(async () => {
      const a = tenantCaller();
      const [status, sub] = await withTenant(
        await getOrm(),
        a,
        async (em) =>
          [
            (await em.findOne(TenantRow, { id: a.tenantID as never }))?.status ?? null,
            await subscriptionRow(em),
          ] as const,
      );
      const facts = suspensionFacts({
        status,
        dunningStage: sub?.dunning_stage ?? null,
        unpaidSince: sub?.unpaid_since ?? null,
        canManageBilling: can(a, "settings.billing.manage", null),
      });
      if (!facts)
        throw coded.failedPrecondition(
          "tenancy_suspension_unknown",
          "the academy's suspension state can't be read",
        );
      return facts;
    }),
);

/**
 * Internal: set the caller's academy plan (sales, tests). `status: "trialing"` starts a fresh
 * 15-day trial; anything else makes the plan active. Nothing is removed on a downgrade — the
 * limits only stop new additions.
 */
export const setAcademyPlan = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/plan" },
  async (req: {
    plan: string;
    source?: string;
    status?: "trialing" | "active";
  }): Promise<{ plan: string }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isAcademyPlanId(req.plan))
        throw coded.invalidArgument("tenancy_unknown_plan", "unknown plan");
      const plan = req.plan;
      const cat = await billingCatalogue();
      await withTenant(await getOrm(), a, async (em) => {
        const now = new Date();
        const trial = req.status === "trialing" ? newTrial(now, cat) : null;
        const fields = {
          plan: trial?.plan ?? plan,
          status: trial?.status ?? "active",
          trialEndsAt: trial?.trialEndsAt ?? null,
          trialDays: trial?.trialDays ?? null,
          trialNoticeOffset: null,
          updatedAt: now,
        };
        const row = await em.findOne(TenantPlanRow, {});
        if (row) em.assign(row, fields);
        else
          em.create(TenantPlanRow, {
            tenantId: parseId("tenant", a.tenantID),
            source: req.source ?? "sales",
            startedAt: now,
            ...fields,
          });
        await em.flush();
      });
      return { plan: req.status === "trialing" ? TRIAL_PLAN : plan };
    }),
);

/**
 * `POST /dev/expire-trial` — LOCAL ONLY (the `/dev/sign-in` guard, lib/dev-only.ts; `not_found`
 * anywhere but Encore's local cloud). Ends the caller's trial now — tenant from the session,
 * never from input — so the read-only path can be exercised end to end (e2e journey 05). The
 * row keeps its plan; status becomes `read_only`; nothing else changes. Exempt from the
 * read-only guard so it can be repeated.
 */
export const devExpireTrial = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/dev/expire-trial",
    // READ_ONLY_EXEMPT (platform/service-kit/read-only.ts) — Encore needs the literal here.
    tags: ["read-only-exempt"],
  },
  async (): Promise<AcademyPlanWire> =>
    guard(async () => {
      if (!localDevOnly(appMeta().environment))
        throw coded.notFound("tenancy_not_found", "not found");
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(TenantPlanRow, {});
        if (!row)
          throw coded.failedPrecondition(
            "tenancy_this_academy_has_no_plan_record",
            "this academy has no plan record",
          );
        const now = new Date();
        row.status = "read_only";
        row.trialEndsAt = new Date(
          Math.min(row.trialEndsAt?.getTime() ?? now.getTime(), now.getTime()),
        );
        row.updatedAt = now;
        await em.flush();
        return planView(em, now);
      });
    }),
);

/**
 * ACA-2135: the kind of trial a plan record runs. A trialing academy that holds a founding offer is
 * in its free months (sign-up or an operator's grant made the trial those months); any other
 * trialing academy is on the standard 15-day trial.
 *
 * ACA-2189: "holds a founding offer" means the catalogue still recognises the stored key, the same
 * test `offerStatusOf` / `offerWire` make (`isFoundingOfferKey`, the key check inside `foundingOffer`;
 * no terms are read, so the code's defaults never decide it). A retired or unknown key falls back to
 * the normal trial kind, so the banner, the onboarding copy and the sweep's reminders never promise
 * founding months the Ops view and checkout no longer honour.
 */
export function trialKindOf(
  s: Pick<PlanState, "status" | "offer"> | null | undefined,
): "trial" | "founding" | null {
  if (s?.status !== "trialing") return null;
  return isFoundingOfferKey(s.offer) ? "founding" : "trial";
}

/**
 * The hourly trial sweep (Legal v2.2 T11 notices, T09 lifecycle; `@academorix/domain`
 * end-of-service.ts decides, `trialSweepStep`):
 *
 *   - every trial is told 7 days and 1 day before it ends and on the day it ends, then — once the
 *     lifecycle is in force (`legal.endOfService.from`) — 30, 60, 83 and 89 days after; each notice
 *     once (`trial_reminder_day` keeps the last offset sent), a missed one superseded, never late;
 *   - a trial past its end is written back as `read_only` — never a paid plan: a charge needs the
 *     academy's own checkout;
 *   - after the 30-day export window an expired trial is archived (a `trial_expiry` closure,
 *     erasure.ts `beginTrialArchive`), erased inside day 90; the certificate of erasure mailed to
 *     the owner recorded at closing is the completion notice;
 *   - an archived academy that chose a plan is brought back (`restoreTrialArchive`).
 *
 * Notices go to the academy's `settings.billing.manage` holders. The App Store review academy
 * (`is_demo`) is left out. A founding academy (ACA-2135) gets no notice before its free months end
 * (the founding notice instead), and the ones after it like any trial.
 */
export const trialSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/trial-sweep" },
  async (): Promise<{ reminded: number; expired: number; archived: number; restored: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const now = new Date();
      const inForceFrom = await endOfServiceFrom();
      const tenantIds = await withGlobal(orm, async (em) =>
        (await em.find(TenantRow, { isDemo: false }, { fields: ["id"] })).map(
          (t) => t.id as string,
        ),
      );
      let reminded = 0;
      let expired = 0;
      let archived = 0;
      let restored = 0;
      for (const tenantId of tenantIds) {
        const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const row = await em.findOne(TenantPlanRow, {});
          const t = await em.findOne(TenantRow, { id: tenantId });
          if (!row || !t) return null;
          const trialDays = row.trialDays ?? TRIAL_DAYS;
          const step = trialSweepStep(
            {
              planStatus: row.status,
              trialEndsAt: row.trialEndsAt ?? null,
              trialDays,
              lastNotice: row.trialNoticeOffset ?? null,
              tenantStatus: t.status,
              closureSource: t.closureSource ?? null,
              // The key check alone (no terms are read, so the code's defaults never decide it).
              founding: isFoundingOfferKey(row.offer),
              inForceFrom,
            },
            now,
          );
          if (step.expire) row.status = "read_only";
          if (step.notice !== null) row.trialNoticeOffset = step.notice;
          if (step.expire || step.notice !== null) {
            row.updatedAt = now;
            await em.flush();
          }
          return { step, trialEndsAt: row.trialEndsAt ?? null, trialDays };
        });
        if (!out) continue;
        const { step } = out;
        if (step.expire) expired += 1;
        if (step.restore && (await restoreTrialArchive(tenantId))) restored += 1;
        if (step.archive && step.eraseAfter && (await beginTrialArchive(tenantId, step.eraseAfter)))
          archived += 1;
        if (step.notice === null || !out.trialEndsAt) continue;
        const facts = trialNoticeFacts(
          step.notice,
          out.trialEndsAt,
          now,
          endOfServiceBase(out.trialEndsAt, inForceFrom),
        );
        const { holders } = await iam.permissionHolders(
          { permission: "settings.billing.manage" },
          { authData: authAs({ tenantID: tenantId, name: "Trial reminders" }) },
        );
        await trialReminder.publish({
          version: 1,
          tenantId,
          day: trialDay(new Date(out.trialEndsAt.getTime() - out.trialDays * DAY_MS), now),
          daysLeft: facts.daysLeft,
          trialEndsAt: facts.trialEndsAt,
          trialDays: out.trialDays,
          offset: facts.offset,
          stage: facts.stage,
          exportUntil: facts.exportUntil,
          deletesOn: facts.deletesOn,
          recipientUserIds: holders.map((h) => h.userId),
          occurredAt: now.toISOString(),
        });
        reminded += 1;
      }
      return { reminded, expired, archived, restored };
    }),
);

const DAY_MS = 86_400_000;

/**
 * `legal.endOfService.from` (platform, operators only): the day the v2.2 end-of-service lifecycle is
 * in force from; empty = not in force (nothing is archived or deleted). A Settings Service outage
 * reads as not in force for this run: nothing is ever deleted on a guess.
 */
async function endOfServiceFrom(): Promise<Date | null> {
  try {
    const { values } = await settings.platformValues({ keys: [END_OF_SERVICE_FROM_KEY] });
    return endOfServiceFromValue(values[END_OF_SERVICE_FROM_KEY]);
  } catch (e) {
    warn("tenancy: legal.endOfService.from unreadable; the lifecycle waits for the next run", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return null;
  }
}

/** The shortest granted path (the academy root for an owner). */
function rootPath(paths: readonly string[]): string {
  return [...paths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? "root";
}
