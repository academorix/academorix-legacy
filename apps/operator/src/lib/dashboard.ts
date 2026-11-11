import { SEGMENTS, segmentOf, type Segment } from "./filter.ts";

/*
 * The dashboard's derivations (pure): everything on the landing page is computed from what the
 * operator API already returns — the academies list, subscriptions, leads, invites, the health
 * answer and the operator trail. Nothing is estimated or invented; a number the API does not
 * give is not shown.
 */

const DAY = 86_400_000;
/** A trial counts as "ending soon" within this many days. */
export const TRIAL_SOON_DAYS = 7;
/** An academy still in setup after this many days is worth a nudge. */
export const STUCK_SETUP_DAYS = 7;

export interface TenantLike {
  id: string;
  name: string;
  status: string;
  plan: string | null;
  planStatus: string | null;
  trialEndsAt: string | null;
  createdAt: string;
}

export interface SubscriptionLike {
  tenantId: string;
  billingStatus: string | null;
  cancelAtPeriodEnd: boolean;
}

/** tenant id → Stripe billing status, for `segmentOf`. */
export function billingByTenant(subs: readonly SubscriptionLike[]): Map<string, string | null> {
  return new Map(subs.map((s) => [s.tenantId, s.billingStatus]));
}

export type SegmentCounts = Record<Segment, number>;

/** Academies by commercial segment (the Academies screen's own filter, so the numbers agree). */
export function segmentCounts(
  tenants: readonly TenantLike[],
  billing: ReadonlyMap<string, string | null>,
): SegmentCounts {
  const out = Object.fromEntries(SEGMENTS.map((s) => [s, 0])) as SegmentCounts;
  for (const t of tenants) out[segmentOf(t, billing.get(t.id) ?? null)] += 1;
  return out;
}

/** Academies per plan id (null = no plan record), most first. */
export function planCounts(
  tenants: readonly TenantLike[],
): { plan: string | null; count: number }[] {
  const by = new Map<string | null, number>();
  for (const t of tenants) by.set(t.plan, (by.get(t.plan) ?? 0) + 1);
  return [...by].map(([plan, count]) => ({ plan, count })).sort((a, b) => b.count - a.count);
}

/** Whole days from `now` to `iso` (negative once past); null for an unreadable date. */
export function daysUntil(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : Math.ceil((at - now) / DAY);
}

export interface TrialEnding {
  tenant: TenantLike;
  /** Negative: the trial ended and the academy is still on it. */
  daysLeft: number;
}

/** Trialing academies whose trial ends within `days` (or already ended), soonest first. */
export function trialsEnding(
  tenants: readonly TenantLike[],
  now: number,
  days = TRIAL_SOON_DAYS,
): TrialEnding[] {
  const out: TrialEnding[] = [];
  for (const tenant of tenants) {
    if (tenant.planStatus !== "trialing" || tenant.status === "suspended") continue;
    const daysLeft = daysUntil(tenant.trialEndsAt, now);
    if (daysLeft !== null && daysLeft <= days) out.push({ tenant, daysLeft });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft || a.tenant.name.localeCompare(b.tenant.name));
}

export type AttentionKind =
  | "suspended"
  | "past_due"
  | "read_only"
  | "trial_ended"
  | "trial_ending"
  | "stuck_setup"
  | "cancelling";

export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  severity: "danger" | "warning";
  tenantId: string;
  name: string;
  /** Days left (trial ending) / days in setup (stuck setup); null otherwise. */
  days: number | null;
}

const SEVERITY: Record<AttentionKind, "danger" | "warning"> = {
  suspended: "danger",
  past_due: "danger",
  trial_ended: "danger",
  read_only: "warning",
  trial_ending: "warning",
  stuck_setup: "warning",
  cancelling: "warning",
};

/** Most serious first: the danger kinds, then the warnings. */
const ORDER: readonly AttentionKind[] = [
  "trial_ended",
  "past_due",
  "suspended",
  "trial_ending",
  "read_only",
  "cancelling",
  "stuck_setup",
];

/**
 * Academies that need an operator's eye, one reason each (the most serious): suspended, past due,
 * read-only, a trial that ended or ends within a week, setup that stalled, a cancellation at
 * period end. Danger first, then by days, then by name.
 */
export function academyAttention(
  tenants: readonly TenantLike[],
  subs: readonly SubscriptionLike[],
  now: number,
): AttentionItem[] {
  const billing = billingByTenant(subs);
  const cancelling = new Set(subs.filter((s) => s.cancelAtPeriodEnd).map((s) => s.tenantId));
  const out: AttentionItem[] = [];
  const add = (t: TenantLike, kind: AttentionKind, days: number | null) =>
    out.push({
      id: `${kind}:${t.id}`,
      kind,
      severity: SEVERITY[kind],
      tenantId: t.id,
      name: t.name,
      days,
    });
  for (const t of tenants) {
    const segment = segmentOf(t, billing.get(t.id) ?? null);
    if (segment === "suspended") add(t, "suspended", null);
    else if (segment === "pastDue") add(t, "past_due", null);
    else if (segment === "readOnly") add(t, "read_only", null);
    else if (segment === "setup") {
      const age = daysUntil(t.createdAt, now);
      if (age !== null && -age >= STUCK_SETUP_DAYS) add(t, "stuck_setup", -age);
    } else if (segment === "trial") {
      const left = daysUntil(t.trialEndsAt, now);
      if (left !== null && left < 0) add(t, "trial_ended", left);
      else if (left !== null && left <= TRIAL_SOON_DAYS) add(t, "trial_ending", left);
      else if (cancelling.has(t.id)) add(t, "cancelling", null);
    } else if (cancelling.has(t.id)) add(t, "cancelling", null);
  }
  return out.sort(
    (a, b) =>
      ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) ||
      // Trials: soonest (or longest overdue) first; setup: the oldest first.
      (a.kind === "stuck_setup" ? (b.days ?? 0) - (a.days ?? 0) : (a.days ?? 0) - (b.days ?? 0)) ||
      a.name.localeCompare(b.name),
  );
}

export interface InviteLike {
  status: string;
  expiresAt: string;
}

/** Open invites, and how many of them expire within `days`. */
export function inviteCounts(
  invites: readonly InviteLike[],
  now: number,
  days = TRIAL_SOON_DAYS,
): { open: number; expiringSoon: number } {
  const open = invites.filter((i) => i.status === "open");
  const expiringSoon = open.filter((i) => {
    const left = daysUntil(i.expiresAt, now);
    return left !== null && left <= days;
  }).length;
  return { open: open.length, expiringSoon };
}

export const LEAD_STAGES = ["setup", "exploring", "activated", "lapsed"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export function leadCounts(leads: readonly { stage: string }[]): Record<LeadStage, number> {
  const out = Object.fromEntries(LEAD_STAGES.map((s) => [s, 0])) as Record<LeadStage, number>;
  for (const l of leads)
    if ((LEAD_STAGES as readonly string[]).includes(l.stage)) out[l.stage as LeadStage] += 1;
  return out;
}

export interface HealthLike {
  deliveries: {
    failed24h: readonly { count: number }[];
    overdueQueued: number;
    failedJobs24h: readonly { count: number }[];
  } | null;
  platform: { state: string } | null;
  openTickets: number | null;
  reviewSeed: { status: string } | null;
}

export type HealthSignalKind =
  | "failed_deliveries"
  | "failed_jobs"
  | "overdue_queue"
  | "maintenance"
  | "review_seed_failed"
  | "deliveries_unavailable";

export interface HealthSignal {
  kind: HealthSignalKind;
  severity: "danger" | "warning";
  /** The count behind the signal; null when it is a state, not a count. */
  count: number | null;
}

const sum = (l: readonly { count: number }[]) => l.reduce((n, x) => n + x.count, 0);

/** What is wrong right now, from the health answer alone; empty means all clear. */
export function healthSignals(h: HealthLike): HealthSignal[] {
  const out: HealthSignal[] = [];
  if (h.platform?.state === "maintenance")
    out.push({ kind: "maintenance", severity: "warning", count: null });
  if (!h.deliveries) {
    out.push({ kind: "deliveries_unavailable", severity: "warning", count: null });
  } else {
    const failed = sum(h.deliveries.failed24h);
    const jobs = sum(h.deliveries.failedJobs24h);
    if (failed > 0) out.push({ kind: "failed_deliveries", severity: "danger", count: failed });
    if (jobs > 0) out.push({ kind: "failed_jobs", severity: "danger", count: jobs });
    if (h.deliveries.overdueQueued > 0)
      out.push({ kind: "overdue_queue", severity: "warning", count: h.deliveries.overdueQueued });
  }
  if (h.reviewSeed?.status === "failed")
    out.push({ kind: "review_seed_failed", severity: "danger", count: null });
  return out.sort((a, b) => Number(b.severity === "danger") - Number(a.severity === "danger"));
}

export interface TrailLike {
  id: string;
  at: string;
}

/** The newest `n` operator actions. */
export function recentTrail<T extends TrailLike>(trail: readonly T[], n = 8): T[] {
  return [...trail]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id))
    .slice(0, n);
}

/** Flags an operator has overridden platform-wide (value differs from the default). */
export function overriddenFlags(flags: readonly { override: unknown }[]): number {
  return flags.filter((f) => f.override !== null && f.override !== undefined).length;
}

export interface UsageLike {
  id: string;
  name: string;
  usage: { athletes: number | null };
  limits: { athletes: number | null };
}

/**
 * Academies by athletes on the books, most first (counts as the API reports them; an academy
 * with no count yet is left out). `share` is athletes / plan limit, null for an unlimited plan.
 */
export function usageRanking(
  tenants: readonly UsageLike[],
  limit = 6,
): { id: string; name: string; athletes: number; cap: number | null; share: number | null }[] {
  const rows: {
    id: string;
    name: string;
    athletes: number;
    cap: number | null;
    share: number | null;
  }[] = [];
  for (const t of tenants) {
    const athletes = t.usage.athletes;
    if (athletes === null || athletes <= 0) continue;
    const cap = t.limits.athletes;
    rows.push({ id: t.id, name: t.name, athletes, cap, share: cap ? athletes / cap : null });
  }
  return rows
    .sort((a, b) => b.athletes - a.athletes || a.name.localeCompare(b.name))
    .slice(0, limit);
}
