import {
  ACADEMY_PLAN_IDS,
  CATALOGUE_CURRENCIES,
  PLAN_CATALOGUE,
  SELF_SERVE_PLANS,
  STACKING_EXCEPTION_MAX_DAYS,
  stackingExceptionDaysOk,
  stackingOffer,
  stackingOffers,
  type AcademyPlanId,
  type CatalogueCurrency,
  type StackingOffer,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { envConfig } from "../../../../../service-kit/env-config";
import { quotedAdding } from "../../tenancy/actions/add-on-sale-rule";
import { academyAddOnList } from "../../add/actions/add-ons.action";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import { getOrm } from "../../../database/orm";
import { planOf, planPrices, priceNow, pricingQuoteOf } from "../../tenancy/actions/plans.action";
import { subscriptionRow } from "../../tenancy/functions/subscription-row.function";

/*
 * Stacking governance (P23, ACA-769; the rule is `add-on-stacking.ts` in @academorix/domain): what
 * the add-ons an academy runs cost a month on its plan, against how much more a higher plan that
 * includes them costs. "These add-ons cost X a month; Business includes them for Y more."
 *
 *   GET  /tenancy/add-ons/stacking               the caller's academy (`settings.billing.manage`:
 *                                                it says what the academy pays); `adding` names
 *                                                add-ons about to be bought (checkout), so the line
 *                                                can show before the purchase. Self-serve plans only.
 *   POST /internal/tenancy/add-ons/stacking      the same for one academy, for Ops (support's
 *                                                operator console), every higher plan including
 *                                                Enterprise at its "from" price, with the Ops
 *                                                exception in force and `shown`, the comparison
 *                                                the academy's own read answers now (ACA-2492)
 *   POST /internal/tenancy/add-ons/stacking/exception
 *                                                Ops excuses one academy from the comparison for
 *                                                1–365 days (`days`), or clears it (`days: null`);
 *                                                the Support Service's operator gate calls it and
 *                                                audits it (ACA-2492)
 *
 * While an exception runs, the academy's own read answers no comparison: Settings > Plan and
 * checkout show no line. Ops still reads the full comparison. A lapsed exception counts for
 * nothing (`add_on_stacking_exceptions`, migration 73).
 *
 * Prices are the academy's own quote (its price book and currency, the figures checkout charges);
 * add-on prices are the catalogue's in that currency. Display only: nothing is refused here. An
 * academy without a plan record, on a read-only plan, or quoted in a currency the add-on catalogue
 * has no prices for gets no comparison. Tenant ids come from the session or the calling service,
 * never from client input. Ids, plan ids and integer minor units only.
 */

export interface StackingOfferWire {
  /** The higher plan that includes the add-ons. */
  plan: string;
  /** The academy's add-ons that plan includes (catalogue ids, catalogue order). */
  addOns: string[];
  /** What those add-ons cost a month on the academy's plan, integer minor units. */
  stackedMonthlyMinor: number;
  /** How much more the higher plan costs a month, integer minor units (never below 0). */
  gapMonthlyMinor: number;
  /** The higher plan's monthly price as quoted to the academy (Enterprise: its "from" price). */
  planMonthlyMinor: number;
  /** True when the add-ons cost at least the step up: upgrading is the better deal. */
  passesGap: boolean;
  currency: string;
}

export interface AddOnStackingWire {
  /** The plan the add-ons are priced on; null when there is nothing to compare. */
  plan: string | null;
  /** The comparison to show (`stackingOffer`), or null. */
  offer: StackingOfferWire | null;
  /** Every higher plan that includes at least one of the add-ons, cheapest first. */
  offers: StackingOfferWire[];
}

const NONE: AddOnStackingWire = { plan: null, offer: null, offers: [] };

/** An Ops exception in force for one academy (ACA-2492). */
export interface StackingExceptionWire {
  /** The operator's own words. */
  reason: string;
  /** When it lapses (ISO). */
  endsAt: string;
  /** usr_… of the operator who set it. */
  setBy: string;
  /** When it was set (ISO). */
  setAt: string;
}

/**
 * One academy's comparison as Ops reads it: every higher plan, what the academy itself is shown,
 * and the exception in force. `offer` and `offers` cover every plan, Enterprise included (Ops'
 * view); only `shown` is what the academy sees.
 */
export interface AddOnStackingOpsWire extends AddOnStackingWire {
  /**
   * The comparison the academy's own read (`GET /tenancy/add-ons/stacking`, Settings > Plan and
   * checkout) answers now: `stackingOffer` over the self-serve plans only. Null when the academy
   * sees none: an exception runs, or only a plan it can't choose itself (Enterprise) includes the
   * add-ons.
   */
  shown: StackingOfferWire | null;
  /** The Ops exception in force (the academy's own read shows no comparison), or null. */
  exception: StackingExceptionWire | null;
}

/** The longest reason the table keeps (the platform's operator reason rule tops out here). */
const MAX_REASON = 2000;

const iso = (d: Date | string): string => new Date(d).toISOString();

interface ExceptionRow {
  reason: string;
  ends_at: Date | string;
  set_by: string;
  set_at: Date | string;
}

const exceptionWire = (r: ExceptionRow): StackingExceptionWire => ({
  reason: r.reason,
  endsAt: iso(r.ends_at),
  setBy: r.set_by,
  setAt: iso(r.set_at),
});

/**
 * The Ops exception in force for the academy `em` is bound to (RLS) and `tenantId` names, or null.
 * A lapsed row counts for nothing.
 */
export async function stackingExceptionOf(
  em: EntityManager,
  tenantId: string,
): Promise<StackingExceptionWire | null> {
  const [r] = await em.execute<ExceptionRow[]>(
    `SELECT reason, ends_at, set_by, set_at FROM add_on_stacking_exceptions
      WHERE tenant_id = ?::uuid AND ends_at > now()`,
    [fromPublicId("tenant", tenantId)],
  );
  return r ? exceptionWire(r) : null;
}

const asCurrency = (c: string): CatalogueCurrency | null => {
  const up = c.toUpperCase();
  return (CATALOGUE_CURRENCIES as readonly string[]).includes(up)
    ? (up as CatalogueCurrency)
    : null;
};

const toWire = (o: StackingOffer): StackingOfferWire => ({
  plan: o.plan,
  addOns: [...o.addOns],
  stackedMonthlyMinor: o.stackedMonthlyMinor,
  gapMonthlyMinor: o.gapMonthlyMinor,
  planMonthlyMinor: o.planMonthlyMinor,
  passesGap: o.passesGap,
  currency: o.currency,
});

/** The domain rule's input (`stackingOffer` / `stackingOffers` in @academorix/domain). */
type StackingRuleInput = Parameters<typeof stackingOffers>[0];

/**
 * The rule's input for the academy `em` is bound to, for `addOns`, or null when there is nothing
 * to compare (no plan record, a read-only plan, a currency the add-on catalogue has no prices for).
 * `targets` are the plans that may be offered.
 */
async function stackingInputOf(
  em: EntityManager,
  addOns: readonly string[],
  targets: readonly AcademyPlanId[],
): Promise<StackingRuleInput | null> {
  const s = await planOf(em);
  if (!s || s.status === "read_only") return null;
  const sub = await subscriptionRow(em);
  const now = priceNow();
  const quote = await pricingQuoteOf(em, sub, now);
  const currency = asCurrency(quote.currency);
  if (!currency) return null;
  const monthly: Partial<Record<AcademyPlanId, number | null>> = {};
  for (const p of planPrices(quote, sub, now, await billingCatalogue(now)))
    if (p.interval === "month" && p.currency.toUpperCase() === currency)
      monthly[p.plan as AcademyPlanId] = p.amountMinor;
  // Enterprise has no self-serve quote: Ops compares against its "from" price in the same currency.
  for (const p of ACADEMY_PLAN_IDS)
    if (!SELF_SERVE_PLANS.includes(p) && targets.includes(p))
      monthly[p] = PLAN_CATALOGUE[p].monthly[currency];
  return { plan: s.plan, addOns, currency, planMonthlyMinor: monthly, targets };
}

const wireOf = (input: StackingRuleInput | null): AddOnStackingWire => {
  if (!input) return NONE;
  const offer = stackingOffer(input);
  return {
    plan: input.plan,
    offer: offer ? toWire(offer) : null,
    offers: stackingOffers(input).map(toWire),
  };
};

/**
 * The stacking comparison of the academy `em` is bound to, for the add-ons it runs plus `adding`.
 * `targets` are the plans that may be offered.
 */
export async function stackingOf(
  em: EntityManager,
  addOns: readonly string[],
  targets: readonly AcademyPlanId[],
): Promise<AddOnStackingWire> {
  return wireOf(await stackingInputOf(em, addOns, targets));
}

/**
 * The running add-ons of one academy plus `adding` (each checked against the catalogue). An add-on
 * in `adding` that is Coming (the Ads connector, off sale since 28 Nov), or that this environment
 * is not configured to run (ACA-2971), cannot be bought, so it is not quoted at checkout
 * (`quotedAdding`, the one start rule); one the academy already runs is still counted.
 */
async function heldPlus(tenantId: string, adding: readonly string[]): Promise<string[]> {
  const list = await academyAddOnList(tenantId);
  const known = new Set<string>(list.map((x) => x.id));
  for (const id of adding)
    if (!known.has(id))
      throw coded.invalidArgument("tenancy_unknown_add_on", "not an add-on of the catalogue");
  return [...list.filter((x) => x.active).map((x) => x.id), ...quotedAdding(adding, envConfig())];
}

/** At most this many add-ons may be named in one `adding` (the catalogue has fewer). */
const MAX_ADDING = 32;

/** `GET /tenancy/add-ons/stacking` — the caller's academy (checkout, Billing and usage). */
export const academyAddOnStacking = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/add-ons/stacking" },
  async (req: { adding?: Query<string[]> }): Promise<AddOnStackingWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!can(a, "settings.billing.manage", null))
        throw coded.permissionDenied(
          "tenancy_permission_denied",
          "you can't see what this academy pays for add-ons",
        );
      const adding = req.adding ?? [];
      if (adding.length > MAX_ADDING)
        throw coded.invalidArgument("tenancy_unknown_add_on", "too many add-ons named");
      const addOns = await heldPlus(a.tenantID, adding);
      return withTenant(await getOrm(), a, async (em) =>
        // ACA-2492: while Ops has excused the academy, its own read has nothing to compare.
        (await stackingExceptionOf(em, a.tenantID))
          ? NONE
          : stackingOf(em, addOns, SELF_SERVE_PLANS),
      );
    }),
);

/**
 * `POST /internal/tenancy/add-ons/stacking` — one academy's comparison, for Ops (every plan), with
 * the Ops exception in force. `offer` and `offers` are answered whether or not an exception runs;
 * `shown` is what the academy's own read answers now (self-serve plans only, none while an
 * exception runs), so Ops never reads an Enterprise line as one the academy sees.
 */
export const academyAddOnStackingInternal = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/stacking" },
  async (req: { tenantId: string }): Promise<AddOnStackingOpsWire> =>
    guard(async () => {
      const addOns = await heldPlus(req.tenantId, []);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const input = await stackingInputOf(em, addOns, ACADEMY_PLAN_IDS);
        const exception = await stackingExceptionOf(em, req.tenantId);
        // The academy's own read: the same quote, self-serve plans only, nothing under an exception.
        const shown =
          input && !exception ? stackingOffer({ ...input, targets: SELF_SERVE_PLANS }) : null;
        return { ...wireOf(input), shown: shown ? toWire(shown) : null, exception };
      });
    }),
);

export interface SetStackingExceptionRequest {
  tenantId: string;
  /** 1–365 days from now, or null to clear the exception. */
  days: number | null;
  /** The operator's reason (the Support Service checked it against the live rule). */
  reason: string;
  /** usr_… of the operator. */
  operatorId: string;
}

export interface SetStackingExceptionResponse {
  /** The exception in force after the call, or null when cleared. */
  exception: StackingExceptionWire | null;
  /** The exception in force before the call, or null. */
  before: StackingExceptionWire | null;
  /** False only when clearing an academy that had none in force (nothing to record). */
  changed: boolean;
}

/**
 * `POST /internal/tenancy/add-ons/stacking/exception` — set (a new end `days` from now, replacing
 * any earlier one) or clear (`days: null`) one academy's Ops stacking exception (ACA-2492). Only
 * the Support Service calls it, behind its operator gate, and it records the audit and the trail.
 * The tenant id is the academy the operator opened, checked by the Support Service; never client
 * input of the academy itself.
 */
export const opsSetStackingException = api(
  { expose: false, method: "POST", path: "/internal/tenancy/add-ons/stacking/exception" },
  async (req: SetStackingExceptionRequest): Promise<SetStackingExceptionResponse> =>
    guard(async () => {
      const reason = (req.reason ?? "").trim();
      const operatorId = (req.operatorId ?? "").trim();
      if (req.days !== null && !stackingExceptionDaysOk(req.days))
        throw coded.invalidArgument(
          "tenancy_stacking_exception_days",
          `days must be 1–${STACKING_EXCEPTION_MAX_DAYS}, or null to clear`,
        );
      if (req.days !== null && (!reason || reason.length > MAX_REASON || !operatorId))
        throw coded.invalidArgument(
          "tenancy_stacking_exception_reason",
          "an exception needs the operator and a reason",
        );
      const tenant = fromPublicId("tenant", req.tenantId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const before = await stackingExceptionOf(em, req.tenantId);
        if (req.days === null) {
          await em.execute(`DELETE FROM add_on_stacking_exceptions WHERE tenant_id = ?::uuid`, [
            tenant,
          ]);
          return { exception: null, before, changed: before !== null };
        }
        await em.execute(
          `INSERT INTO add_on_stacking_exceptions (tenant_id, reason, ends_at, set_by, set_at)
             VALUES (?::uuid, ?, now() + make_interval(days => ?), ?, now())
           ON CONFLICT (tenant_id) DO UPDATE
             SET reason = EXCLUDED.reason, ends_at = EXCLUDED.ends_at,
                 set_by = EXCLUDED.set_by, set_at = EXCLUDED.set_at`,
          [tenant, reason, req.days, operatorId],
        );
        return { exception: await stackingExceptionOf(em, req.tenantId), before, changed: true };
      });
    }),
);
