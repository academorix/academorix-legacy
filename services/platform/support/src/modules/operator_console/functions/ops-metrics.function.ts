// Academorix file contract:
// Purpose: Pure revenue, payments and growth summaries for the ops dashboard.
// Boundary: what ops-metrics.function declares and nothing the rest of the operator_console module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLANS,
  ANNUAL_MONTHS_CHARGED,
  isAcademyPlanId,
} from "@academorix/domain";

import type {
  OperatorFeeTotalWire,
  OperatorGrowthWire,
  OperatorPaymentsSummaryWire,
  OperatorPaymentsWire,
  OperatorRevenueSummaryWire,
  OperatorSubscriptionWire,
} from "../../support/functions/wire.function";

/*
 * The ops console's revenue tiles (ADR-0015, Subscriptions module), from the plan catalogue —
 * pure, so the numbers are tested without Stripe. Stripe stays the source of truth for invoices.
 */

const DAY_MS = 86_400_000;
/** Stripe statuses that are still being billed. */
const BILLED = new Set(["active", "past_due"]);
const PAST_DUE = new Set(["past_due", "unpaid"]);

/** Monthly recurring revenue of one subscription, in minor units (a yearly plan spread over 12). */
export function monthlyRevenueMinor(
  s: Pick<OperatorSubscriptionWire, "plan" | "interval" | "billingStatus">,
): number {
  if (!isAcademyPlanId(s.plan) || !BILLED.has(s.billingStatus ?? "")) return 0;
  const monthly = ACADEMY_PLANS[s.plan].monthlyPriceMinor;
  return s.interval === "year" ? Math.round((monthly * ANNUAL_MONTHS_CHARGED) / 12) : monthly;
}

export function revenueSummary(
  subs: readonly OperatorSubscriptionWire[],
  now: Date,
): OperatorRevenueSummaryWire {
  const soon = now.getTime() + 7 * DAY_MS;
  let mrrMinor = 0;
  const out = {
    trialing: 0,
    trialsEndingSoon: 0,
    paying: 0,
    readOnly: 0,
    pastDue: 0,
    cancelling: 0,
    churned: 0,
  };
  for (const s of subs) {
    mrrMinor += monthlyRevenueMinor(s);
    if (s.planStatus === "trialing") {
      out.trialing++;
      const end = s.trialEndsAt ? Date.parse(s.trialEndsAt) : NaN;
      if (end >= now.getTime() && end <= soon) out.trialsEndingSoon++;
    }
    if (s.planStatus === "read_only") out.readOnly++;
    if (BILLED.has(s.billingStatus ?? "")) out.paying++;
    if (PAST_DUE.has(s.billingStatus ?? "")) out.pastDue++;
    if (s.cancelAtPeriodEnd) out.cancelling++;
    // Churn: the Stripe subscription ended (cancelled or never paid) — academies, not revenue.
    if (s.billingStatus === "canceled" || s.billingStatus === "incomplete_expired") out.churned++;
  }
  return {
    currency: ACADEMY_PLAN_CURRENCY,
    mrrMinor,
    arrMinor: mrrMinor * 12,
    customers: subs.length,
    ...out,
  };
}

/** The Payments module's tiles (ADR-0015 module 4): Connect states, open disputes, fees per currency. */
export function paymentsSummary(
  rows: readonly OperatorPaymentsWire[],
  now: Date,
): OperatorPaymentsSummaryWire {
  const soon = now.getTime() + 3 * DAY_MS;
  const fees = new Map<string, OperatorFeeTotalWire>();
  const out = { active: 0, pending: 0, notStarted: 0, openDisputes: 0, evidenceDueSoon: 0 };
  for (const r of rows) {
    if (!r.available) continue;
    if (r.connectState === "active") out.active++;
    else if (r.connectState === "not_started") out.notStarted++;
    else out.pending++;
    out.openDisputes += r.openDisputes;
    const due = r.nextEvidenceDueBy ? Date.parse(r.nextEvidenceDueBy) : NaN;
    if (r.openDisputes > 0 && due <= soon) out.evidenceDueSoon++;
    for (const f of r.fees30d) {
      const t = fees.get(f.currency) ?? {
        currency: f.currency,
        charges: 0,
        chargedMinor: 0,
        feeMinor: 0,
      };
      t.charges += f.charges;
      t.chargedMinor += f.chargedMinor;
      t.feeMinor += f.feeMinor;
      fees.set(f.currency, t);
    }
  }
  return {
    academies: rows.length,
    ...out,
    fees30d: [...fees.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/** The month (`YYYY-MM`, UTC) an ISO time falls in; null for a missing or unreadable one. */
function monthOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : new Date(at).toISOString().slice(0, 7);
}

/**
 * Sign-ups and billed academies per month over the last `months` months (UTC), ending with the
 * current one. Sign-ups are tenants by `createdAt`; "billed" is academies billed NOW, placed in
 * the month their billing record was opened, so it is not a history of past customers (churned
 * ones drop out). Counts only; no academy or person is named.
 */
export function growthSeries(
  tenants: readonly { createdAt: string }[],
  subs: readonly Pick<OperatorSubscriptionWire, "billingStatus" | "billingStartedAt">[],
  now: Date,
  months = 12,
): OperatorGrowthWire {
  const keys: string[] = [];
  for (let i = months - 1; i >= 0; i--) {
    keys.push(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7),
    );
  }
  const first = keys[0]!;
  const signups = new Map<string, number>();
  const started = new Map<string, number>();
  let earlierSignups = 0;
  let earlierBilled = 0;
  for (const t of tenants) {
    const m = monthOf(t.createdAt);
    if (!m) continue;
    if (m < first) earlierSignups++;
    else signups.set(m, (signups.get(m) ?? 0) + 1);
  }
  for (const s of subs) {
    if (!BILLED.has(s.billingStatus ?? "")) continue;
    const m = monthOf(s.billingStartedAt);
    if (!m) continue;
    if (m < first) earlierBilled++;
    else started.set(m, (started.get(m) ?? 0) + 1);
  }
  let academies = earlierSignups;
  let billedTotal = earlierBilled;
  return {
    earlierSignups,
    months: keys.map((month) => {
      const su = signups.get(month) ?? 0;
      const bs = started.get(month) ?? 0;
      academies += su;
      billedTotal += bs;
      return { month, signups: su, academies, billingStarted: bs, billedTotal };
    }),
  };
}
