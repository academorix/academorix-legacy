import { ADD_ONS, type AddOnId, type BillingInterval, type ErrorCode } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { envConfig } from "../../../../../service-kit/env-config";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import {
  academyAddOnList,
  assertAddOnStartable,
  endAddOn,
  startAddOn,
  type AcademyAddOnWire,
  type AddOnSource,
} from "../../add/actions/add-ons.action";
import { requireAppStartStepUp, storeStatusHere } from "./add-on-install";
import { selfServeStartRefusal, startRefusalMessage } from "./add-on-sale-rule";
import {
  addOnSettlements,
  addOnTerms,
  isAddOnId,
  type AddOnNotSold,
  type AddOnTerms,
} from "./add-on-purchase-rule";
import {
  billingProvider,
  type BillingProvider,
} from "../../billing/services/billing-provider.service";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { LIVE_SUBSCRIPTION, planOf, pricingQuoteOf } from "./plans.action";
import { subscriptionRow, type SubscriptionRow } from "../functions/subscription-row.function";

/*
 * Buying an add-on yourself (ACA-750, row 0.14; pricing decision D28): the own domain, and every
 * other add-on sold at a flat price with the plan's interval (add-on-purchase-rule.ts). The owner,
 * or whoever holds `settings.billing.manage`, buys it from the Billing page; it is charged at once
 * as its own Stripe Subscription on the academy's Customer, with the plan subscription's card, and
 * starts in the add-on store (`tenant_add_ons`, source `purchase`, audited `add_on.started` with
 * the member's id). Tenant from AuthData only; ids, a source word, times and integer minor units.
 *
 *   GET  /tenancy/billing/add-ons                every catalogue add-on with its price on the
 *                                                academy's plan, interval and currency (or why it
 *                                                isn't sold here) and whether it runs
 *   POST /tenancy/billing/add-ons/:addOn/buy     buy it (a trial of it becomes the purchase; one
 *                                                that was stopping keeps going and is not charged
 *                                                twice)
 *   POST /tenancy/billing/add-ons/:addOn/cancel  stop it at the end of the paid period (it runs,
 *                                                and is paid for, until then; audited add_on.ended)
 *
 * After a plan change (subscribe, the webhook) `settleAddOnSubscriptions` stops the subscriptions
 * of add-ons the new plan includes or no longer sells at the end of their paid period, and ends
 * every one at once when the plan subscription itself is cancelled.
 *
 * Never sell what this environment can't deliver (ACA-2971): before ANY charge, buying asks the one
 * start rule (`assertAddOnStartable`, add-ons.ts): an add-on Coming in the price book, or one this
 * environment is not configured to run (Own WhatsApp number in production), is refused with no
 * Stripe call and no entitlement row. One the academy already holds (a trial, or a purchase that
 * is stopping) keeps going as before. Buying is the academy's own start, so it then asks the Apps
 * store's status here too (`storeStatusHere`, add-on-install.ts: the Ops chip and the pilot switch;
 * `selfServeStartRefusal`, ACA-2971 s2): what the store shows Coming is not sold from this page
 * either, and a status that can't be read sells nothing. `canBuy` reads the same rules (an
 * unreadable status offers no Buy). Add-on subscription events
 * reach the billing webhook too: `applyAddOnSubscriptionEvent` ends a bought add-on whose
 * subscription Stripe ended, and they never touch the plan's own state or unpaid clock.
 */

export interface BillingAddOnWire {
  id: AddOnId;
  /** The price per billing period on the academy's plan, integer minor units; null when not sold here. */
  amountMinor: number | null;
  currency: string | null;
  interval: BillingInterval | null;
  /** Why it can't be bought here, or null when it can. */
  notSold: AddOnNotSold | null;
  active: boolean;
  source: AddOnSource | null;
  /** Running with an end already scheduled (ISO), or null. */
  endsAt: string | null;
  /** The academy can buy it now (sold here, a live plan subscription, not already running for good). */
  canBuy: boolean;
  /** The academy bought it and can stop it at the end of the paid period. */
  canCancel: boolean;
}

export interface BillingAddOnsWire {
  /** A paid plan runs (add-ons are bought on top of it); false: choose a plan first. */
  subscribed: boolean;
  addOns: BillingAddOnWire[];
}

export interface BuyAddOnRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  addOn: string;
}

export interface BillingAddOnResponse {
  addOn: BillingAddOnWire;
  billing: BillingAddOnsWire;
}

const NOT_SOLD: Record<AddOnNotSold, [ErrorCode, string]> = {
  included: ["tenancy_add_on_included", "your plan already includes this add-on"],
  contract: [
    "tenancy_add_on_not_sold_here",
    "this add-on is agreed in your order form: ask Academorix about it",
  ],
  not_sold: [
    "tenancy_add_on_not_sold_here",
    "this add-on is not sold on your plan: a higher plan has it",
  ],
  not_self_serve: [
    "tenancy_add_on_not_sold_here",
    "this add-on is bought with Academorix, not from this page",
  ],
  no_price: ["tenancy_add_on_not_sold_here", "this add-on has no price in your currency yet"],
};

/** The academy's running plan subscription, or null when none runs. */
function liveSubscription(row: SubscriptionRow | null): {
  customerRef: string;
  subscriptionRef: string;
  interval: BillingInterval;
} | null {
  if (!row?.subscription_ref || !row.billing_interval) return null;
  if (!row.status || !LIVE_SUBSCRIPTION.has(row.status)) return null;
  return {
    customerRef: row.customer_ref,
    subscriptionRef: row.subscription_ref,
    interval: row.billing_interval,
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

interface BillingState {
  row: SubscriptionRow | null;
  plan: Awaited<ReturnType<typeof planOf>>;
  currency: string;
  book: string;
  version: number;
  held: AcademyAddOnWire[];
  /**
   * The add-ons this academy could buy now but the Apps store shows Coming here, or whose status
   * can't be read (ACA-2971 s2): `canBuy` is false for them. Read only for an add-on sold on the
   * plan that the academy does not hold (or holds as a trial only), while a plan subscription runs.
   */
  storeComing: ReadonlySet<AddOnId>;
}

async function billingState(tenantId: string): Promise<BillingState> {
  const st = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const row = await subscriptionRow(em);
    const quote = await pricingQuoteOf(em, row);
    return {
      row,
      plan: await planOf(em),
      currency: quote.currency,
      book: quote.book,
      version: quote.version,
    };
  });
  const base: BillingState = {
    ...st,
    held: await academyAddOnList(tenantId),
    storeComing: new Set(),
  };
  return { ...base, storeComing: await storeComingOf(base) };
}

/**
 * The candidates to buy (sold on the plan, not held, a plan subscription running) that the Apps
 * store shows Coming here. A status that can't be read counts as Coming: no Buy on a guess.
 */
async function storeComingOf(st: BillingState): Promise<ReadonlySet<AddOnId>> {
  if (!liveSubscription(st.row)) return new Set();
  const candidates = st.held
    .filter((h) => !(h.active && h.source !== "trial") && termsOf(st, h.id).sold)
    .map((h) => h.id);
  const coming = await Promise.all(
    candidates.map(async (id) => {
      try {
        return (await storeStatusHere(id)) === "coming";
      } catch {
        return true;
      }
    }),
  );
  return new Set(candidates.filter((_, i) => coming[i]));
}

function termsOf(st: BillingState, id: AddOnId): AddOnTerms {
  const live = liveSubscription(st.row);
  const plan = live ? (st.row?.plan ?? st.plan?.plan ?? null) : (st.plan?.plan ?? null);
  if (!plan) return { sold: false, why: "contract" };
  return addOnTerms(id, plan, live?.interval ?? "month", st.currency);
}

function wiresOf(st: BillingState): BillingAddOnsWire {
  const subscribed = !!liveSubscription(st.row);
  const config = envConfig();
  return {
    subscribed,
    addOns: st.held.map((h) => {
      const t = termsOf(st, h.id);
      const stopping = h.active && h.source === "purchase" && !!h.endsAt;
      const open = !h.active || h.source === "trial" || stopping;
      return {
        id: h.id,
        amountMinor: t.sold ? t.amountMinor : null,
        currency: t.sold ? t.currency : null,
        interval: t.sold ? t.interval : null,
        notSold: t.sold ? null : t.why,
        active: h.active,
        source: h.source,
        endsAt: h.endsAt,
        canBuy:
          subscribed &&
          t.sold &&
          open &&
          selfServeStartRefusal({
            addOn: h.id,
            // A trial is replaced by a new purchase stretch: a new start (see `buyAddOn`).
            holding: h.active && h.source !== "trial",
            config,
            storeStatus: st.storeComing.has(h.id) ? "coming" : null,
          }) === null,
        canCancel: h.active && h.source === "purchase" && !h.endsAt,
      };
    }),
  };
}

function knownAddOn(v: string): AddOnId {
  if (!isAddOnId(v))
    throw coded.notFound("tenancy_unknown_add_on", "not an add-on of the catalogue");
  return v;
}

/** The academy's record of one catalogue add-on (the add-on store lists every one of them). */
function heldOf(st: BillingState, id: AddOnId): AcademyAddOnWire {
  const held = st.held.find((x) => x.id === id);
  if (!held) throw coded.notFound("tenancy_unknown_add_on", "not an add-on of the catalogue");
  return held;
}

function response(st: BillingState, id: AddOnId): BillingAddOnResponse {
  const billing = wiresOf(st);
  const addOn = billing.addOns.find((x) => x.id === id);
  if (!addOn) throw coded.notFound("tenancy_unknown_add_on", "not an add-on of the catalogue");
  return { addOn, billing };
}

/** `GET /tenancy/billing/add-ons` — the add-ons the academy can buy here, with their prices. */
export const billingAddOns = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/billing/add-ons" },
  async (): Promise<BillingAddOnsWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      return wiresOf(await billingState(a.tenantID));
    }),
);

/** `POST /tenancy/billing/add-ons/:addOn/buy` — buy an add-on on top of the plan. */
export const buyAddOn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/billing/add-ons/:addOn/buy",
  },
  async (req: BuyAddOnRequest): Promise<BillingAddOnResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      const addOn = knownAddOn(req.addOn);
      // ACA-3565: buying starts the app as installing it does, so it is asked the same way.
      await requireAppStartStepUp(a, addOn);
      const p = provider();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `buyAddOn:${addOn}`,
          key: req.idempotencyKey,
        },
        async () => {
          const st = await billingState(a.tenantID);
          const held = heldOf(st, addOn);
          // Only a running purchase is kept by buying (the resume below goes on with its stretch). A
          // trial is ended and a NEW purchase stretch starts in its place, which `startAddOn` checks
          // as a new start: asked as a holder here, a trial of an add-on that may not start would be
          // charged and then refused, a charge with no add-on (ACA-2971 s2).
          const keeps = held.active && held.source !== "trial";
          // First, before any charge: never sell what this environment can't deliver (ACA-2971).
          assertAddOnStartable(addOn, keeps);
          // Then, as the academy's own start, the Apps store's status here, read fresh (ACA-2971 s2):
          // what the store shows Coming (Ops chip, pilot switch) is not sold here either; a status
          // that can't be read refuses (`tenancy_add_on_status_unavailable`). A holder keeps it.
          if (!keeps) {
            const refusal = selfServeStartRefusal({
              addOn,
              holding: false,
              config: envConfig(),
              storeStatus: await storeStatusHere(addOn),
            });
            if (refusal)
              throw coded.failedPrecondition(refusal, startRefusalMessage(addOn, refusal));
          }
          const live = liveSubscription(st.row);
          if (!live)
            throw coded.failedPrecondition(
              "tenancy_choose_paid_plan_before_buying_add_on",
              "Choose a paid plan before buying an add-on",
            );
          const terms = termsOf(st, addOn);
          if (!terms.sold) {
            const [code, message] = NOT_SOLD[terms.why];
            throw coded.failedPrecondition(code, message);
          }
          const stopping = held.active && held.source === "purchase" && !!held.endsAt;
          if (held.active && held.source !== "trial" && !stopping)
            throw coded.failedPrecondition(
              "tenancy_add_on_running",
              "this add-on is already running",
            );
          // One that was stopping at the end of its paid period keeps going on the same subscription:
          // that period is paid, so nothing is charged again now.
          let resumed = false;
          if (stopping) {
            const waiting = (await p.addOnSubscriptions(live.customerRef)).find(
              (s) => s.addOn === addOn && s.cancelAtPeriodEnd,
            );
            if (waiting) {
              await p.setAddOnCancelAtPeriodEnd({
                subscriptionRef: waiting.id,
                cancel: false,
                idempotencyKey: `${a.tenantID}:add-on-resume:${req.idempotencyKey}`,
              });
              resumed = true;
            }
          }
          if (!resumed) {
            const priceRef = await p.addOnPrice({
              addOn,
              addOnName: ADD_ONS[addOn].name,
              interval: terms.interval,
              book: st.book,
              version: st.version,
              amountMinor: terms.amountMinor,
              currency: terms.currency,
            });
            await p.startAddOnSubscription({
              customerRef: live.customerRef,
              priceRef,
              planSubscriptionRef: live.subscriptionRef,
              tenantId: a.tenantID,
              addOn,
              interval: terms.interval,
              purchasedBy: a.userID,
              idempotencyKey: `${a.tenantID}:add-on:${addOn}:${req.idempotencyKey}`,
            });
          }
          const now = new Date();
          // A trial of it ends now and the purchase starts in its place (a new stretch, source purchase).
          if (held.active && held.source === "trial")
            await endAddOn({ tenantId: a.tenantID, addOn, at: now.toISOString() });
          await startAddOn({
            tenantId: a.tenantID,
            addOn,
            source: "purchase",
            by: a.userID,
            at: now.toISOString(),
          });
          return response(await billingState(a.tenantID), addOn);
        },
      );
    }),
);

/** `POST /tenancy/billing/add-ons/:addOn/cancel` — stop a bought add-on at the end of its paid period. */
export const cancelAddOn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/billing/add-ons/:addOn/cancel",
  },
  async (req: BuyAddOnRequest): Promise<BillingAddOnResponse> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.billing.manage", null);
      const addOn = knownAddOn(req.addOn);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `cancelAddOn:${addOn}`,
          key: req.idempotencyKey,
        },
        async () => {
          const st = await billingState(a.tenantID);
          const held = heldOf(st, addOn);
          if (!held.active || held.source !== "purchase")
            throw coded.failedPrecondition(
              "tenancy_add_on_not_bought",
              "this add-on wasn't bought here, so there is nothing to stop",
            );
          // Already stopping: the same answer again.
          if (held.endsAt) return response(st, addOn);
          const now = new Date();
          let endAt = now;
          const p = billingProvider();
          if (p && st.row?.customer_ref) {
            const sub = (await p.addOnSubscriptions(st.row.customer_ref)).find(
              (s) => s.addOn === addOn && !s.cancelAtPeriodEnd,
            );
            if (sub) {
              const stopped = await p.setAddOnCancelAtPeriodEnd({
                subscriptionRef: sub.id,
                cancel: true,
                idempotencyKey: `${a.tenantID}:add-on-cancel:${req.idempotencyKey}`,
              });
              if (stopped.currentPeriodEnd && stopped.currentPeriodEnd.getTime() > now.getTime())
                endAt = stopped.currentPeriodEnd;
            }
          }
          await endAddOn({ tenantId: a.tenantID, addOn, at: endAt.toISOString() });
          return response(await billingState(a.tenantID), addOn);
        },
      );
    }),
);

/** End the academy's record of an add-on, only when the running stretch is a purchase. */
async function endPurchase(tenantId: string, addOn: AddOnId, at: Date | null): Promise<void> {
  const held = (await academyAddOnList(tenantId)).find((x) => x.id === addOn);
  if (!held?.active || held.source !== "purchase") return;
  // An end already scheduled sooner stays.
  if (at && held.endsAt && new Date(held.endsAt).getTime() <= at.getTime()) return;
  await endAddOn({ tenantId, addOn, ...(at ? { at: at.toISOString() } : {}) });
}

/**
 * After the academy's plan subscription changed: stop or end the add-on subscriptions the new plan
 * includes or no longer sells, or all of them when the plan subscription was cancelled. Never
 * throws: a failure is logged (ids only) and the next plan event applies it again.
 */
export async function settleAddOnSubscriptions(tenantId: string): Promise<void> {
  try {
    const p = billingProvider();
    if (!p) return;
    const { row, plan } = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
      row: await subscriptionRow(em),
      plan: await planOf(em),
    }));
    if (!row?.customer_ref) return;
    const subs = await p.addOnSubscriptions(row.customer_ref);
    if (!subs.length) return;
    const steps = addOnSettlements({
      plan: row.plan ?? plan?.plan ?? null,
      planStatus: row.status,
      subs,
    });
    for (const s of steps) {
      if (s.action === "cancel_now")
        await p.cancelAddOnSubscriptionNow({
          subscriptionRef: s.subscriptionRef,
          idempotencyKey: `${tenantId}:add-on-end:${s.subscriptionRef}`,
        });
      else await p.setAddOnCancelAtPeriodEnd({ subscriptionRef: s.subscriptionRef, cancel: true });
      if (s.endAt) await endPurchase(tenantId, s.addOn, s.endAt === "now" ? null : s.endAt);
    }
  } catch (err) {
    warn("add-on subscriptions not settled", {
      tenantId,
      error: err instanceof Error ? err.name : "unknown",
    });
  }
}

const GONE = new Set(["canceled", "incomplete_expired"]);

/** Whether a verified billing webhook object belongs to an add-on subscription (ours: metadata kind). */
export function isAddOnBillingObject(o: {
  metadata?: Record<string, string> | null;
  subscription_details?: { metadata?: Record<string, string> | null } | null;
  parent?: { subscription_details?: { metadata?: Record<string, string> | null } | null } | null;
}): boolean {
  return (
    (o.metadata?.kind ??
      o.subscription_details?.metadata?.kind ??
      o.parent?.subscription_details?.metadata?.kind) === "add_on"
  );
}

/**
 * A verified webhook event of an add-on subscription. Its invoices never touch the plan's unpaid
 * clock; a subscription Stripe ended (unpaid retries ran out, or it was cancelled in the portal)
 * ends the bought add-on now. The customer must be the academy's own.
 */
export async function applyAddOnSubscriptionEvent(
  tenantId: string,
  ev: {
    subscription: boolean;
    customer: string | null;
    status: string | null;
    addOn: string | null;
  },
): Promise<"applied" | "ignored"> {
  if (!ev.subscription || !ev.status || !GONE.has(ev.status) || !isAddOnId(ev.addOn))
    return "ignored";
  const row = await withTenant(await getOrm(), { tenantID: tenantId }, subscriptionRow);
  if (!row || !ev.customer || row.customer_ref !== ev.customer) return "ignored";
  await endPurchase(tenantId, ev.addOn, null);
  return "applied";
}
