/*
 * Two separate things an operator reads about an academy (owner finding 2026-11-11: "live" was
 * invisible because one "Status" mixed them):
 *
 *   lifecycle  where the academy stands as a product: Setting up → Live (→ Suspended / Closing).
 *              From tenancy's status and its live flag (out of setup mode).
 *   billing    where it stands commercially: Trial / Active / Past due / Read-only / Cancelling,
 *              or no plan at all (provisioned by Academorix). From the plan and Stripe Billing.
 *
 * Pure: the server decides both; this only names them. Every list, filter, badge and dashboard
 * count reads these two functions, so the numbers agree everywhere.
 */

export const LIFECYCLES = ["setup", "live", "suspended", "closing"] as const;
/** `unknown`: tenancy could not say whether the academy is live (the page shows a dash). */
export type Lifecycle = (typeof LIFECYCLES)[number] | "unknown";

export interface LifecycleInput {
  /** tenancy status: active | setup | suspended | closing | erasing. */
  status: string;
  /** Out of setup mode; null when tenancy could not say. */
  live: boolean | null;
}

/** Suspension and closure win; otherwise the live flag decides. */
export function lifecycleOf(a: LifecycleInput): Lifecycle {
  if (a.status === "suspended") return "suspended";
  if (a.status === "closing" || a.status === "erasing") return "closing";
  if (a.status === "setup" || a.live === false) return "setup";
  return a.live === true ? "live" : "unknown";
}

export const BILLINGS = ["trial", "active", "pastDue", "readOnly", "cancelling"] as const;
/** `none`: no plan record (an academy Academorix provisioned); not one of the filters. */
export type Billing = (typeof BILLINGS)[number] | "none";

export interface BillingInput {
  /** The academy's plan status: trialing | active | read_only; null = no plan record. */
  planStatus: string | null;
}

export interface SubscriptionLike {
  /** Stripe's own status code; null without a subscription. */
  billingStatus: string | null;
  cancelAtPeriodEnd: boolean;
}

const PAST_DUE = new Set(["past_due", "unpaid"]);

/** Unpaid wins, then read-only, then a cancellation at period end, then the plan status. */
export function billingOf(a: BillingInput, sub: SubscriptionLike | null): Billing {
  if (sub && PAST_DUE.has(sub.billingStatus ?? "")) return "pastDue";
  if (a.planStatus === "read_only") return "readOnly";
  if (sub?.cancelAtPeriodEnd) return "cancelling";
  if (a.planStatus === "trialing") return "trial";
  if (a.planStatus === "active") return "active";
  return "none";
}

/** tenant id → its subscription, for `billingOf`. */
export function subscriptionsByTenant<T extends SubscriptionLike & { tenantId: string }>(
  subs: readonly T[],
): Map<string, T> {
  return new Map(subs.map((s) => [s.tenantId, s]));
}

export type LifecycleCounts = Record<(typeof LIFECYCLES)[number] | "unknown", number>;
export type BillingCounts = Record<Billing, number>;

/** Academies per lifecycle and per billing state (the Academies filters, so numbers agree). */
export function stateCounts(
  tenants: readonly (LifecycleInput & BillingInput & { id: string })[],
  subs: ReadonlyMap<string, SubscriptionLike>,
): { lifecycle: LifecycleCounts; billing: BillingCounts } {
  const lifecycle: LifecycleCounts = { setup: 0, live: 0, suspended: 0, closing: 0, unknown: 0 };
  const billing: BillingCounts = {
    trial: 0,
    active: 0,
    pastDue: 0,
    readOnly: 0,
    cancelling: 0,
    none: 0,
  };
  for (const t of tenants) {
    lifecycle[lifecycleOf(t)] += 1;
    billing[billingOf(t, subs.get(t.id) ?? null)] += 1;
  }
  return { lifecycle, billing };
}

/** The Academies filters: each "all" or one state; both must match. */
export function matchesStates(
  a: LifecycleInput & BillingInput,
  sub: SubscriptionLike | null,
  filter: { lifecycle: Lifecycle | "all"; billing: Billing | "all" },
): boolean {
  return (
    (filter.lifecycle === "all" || lifecycleOf(a) === filter.lifecycle) &&
    (filter.billing === "all" || billingOf(a, sub) === filter.billing)
  );
}

/*
 * The academy page's account actions, shown only where the server would accept them (it re-checks
 * every one). tenancy refuses a trial extension and a plan change while Stripe owns the plan
 * (`LIVE_BILLING` in services/platform/identity/tenancy/src/modules/tenancy/actions/ops.action.ts), a trial extension without a plan record,
 * and a credit without a billing customer. A coupon (ACA-2135) is always accepted: a running
 * subscription gets it at once, any other academy on its first checkout. A trial extension of a
 * founding academy without a card extends its free period.
 */
const LIVE_BILLING = new Set(["active", "trialing", "past_due", "unpaid", "incomplete"]);

export interface AccountActions {
  trial: boolean;
  plan: boolean;
  credit: boolean;
  coupon: boolean;
  /** Mark live: only while setting up (or unknown) and not suspended or closing. */
  markLive: boolean;
  suspend: boolean;
  reinstate: boolean;
}

export function accountActions(
  a: LifecycleInput & BillingInput,
  sub: { billingStatus: string | null; currency?: string | null } | null,
): AccountActions {
  const stripeOwnsPlan = LIVE_BILLING.has(sub?.billingStatus ?? "");
  const lifecycle = lifecycleOf(a);
  return {
    trial: !stripeOwnsPlan && a.planStatus !== null,
    plan: !stripeOwnsPlan,
    credit: !!sub?.currency,
    coupon: true,
    markLive: lifecycle === "setup" || (lifecycle === "unknown" && a.status === "active"),
    suspend: a.status === "active",
    reinstate: a.status === "suspended",
  };
}

/** What the page says about a live academy: since when, and who marked it from ops (if anyone). */
export type LiveLine =
  | { kind: "marked"; at: string | null; by: string; markedAt: string }
  | { kind: "notMarked"; at: string | null };

export function liveLine(
  a: { liveAt: string | null },
  markedBy: { operatorName: string; at: string } | null,
): LiveLine {
  return markedBy
    ? { kind: "marked", at: a.liveAt, by: markedBy.operatorName, markedAt: markedBy.at }
    : { kind: "notMarked", at: a.liveAt };
}
