/*
 * Plans, compare and change (R1-71). Pure and display only: nothing here holds a price or decides
 * what may be charged (the server quotes and charges). It orders plans, says whether a move is an
 * upgrade or a downgrade, lists what a move down would stop (from the plan definitions the server
 * enforces, against what the academy uses today), and names when a change takes effect.
 * `plan-change-model.test.ts` runs it with `node:test`. No UI and no domain import: callers pass
 * the capacity in.
 */

export type ChangeDirection = "new" | "upgrade" | "downgrade" | "same";

/** Capacity of one plan, as the plan definitions carry it (`null` = unlimited). */
export interface PlanCapacity {
  athletes: number | null;
  branches: number | null;
  staffLogins: number | null;
  aiCreditsPerMonth: number | null;
  storageBytes: number | null;
  payFeeBps: number;
  features: readonly string[];
}

/** What the academy uses today (`null` = the server does not count it yet). */
export interface PlanUsage {
  athletes: number | null;
  branches: number | null;
  staffLogins: number | null;
}

/** Cheapest first: the order a move is judged by. Unknown ids sort last. */
export function planRank(order: readonly string[], plan: string | null): number {
  if (plan === null) return -1;
  const i = order.indexOf(plan);
  return i === -1 ? order.length : i;
}

export function changeDirection(
  order: readonly string[],
  current: string | null,
  target: string,
): ChangeDirection {
  if (current === null) return "new";
  const a = planRank(order, current);
  const b = planRank(order, target);
  return b > a ? "upgrade" : b < a ? "downgrade" : "same";
}

/** More room is better: unlimited beats any number. */
const roomOf = (v: number | null): number => (v === null ? Number.POSITIVE_INFINITY : v);

export type StopKind =
  | "athletes"
  | "branches"
  | "staffLogins"
  | "aiCredits"
  | "storage"
  | "feature";

/** One thing a move down changes: what, from what, to what, and by how much the academy is over. */
export interface Stop {
  kind: StopKind;
  /** The feature key when `kind` is `feature`. */
  feature?: string;
  from: number | null;
  to: number | null;
  /** How many the academy uses above the new limit; 0 or absent = within it. */
  over: number;
  /** True when the academy would be above the new limit right now (needs action first). */
  blocking: boolean;
}

/**
 * What moving from `from` to `to` takes away. Only things that shrink are listed. A limit the
 * academy is already above today is `blocking` (it must reduce first); the athlete limit is an
 * allowance billed per extra athlete on paid plans, so it never blocks.
 */
export function downgradeStops(
  from: PlanCapacity,
  to: PlanCapacity,
  usage: PlanUsage,
  athletesBilledOver = true,
): Stop[] {
  const stops: Stop[] = [];
  const limit = (
    kind: StopKind,
    a: number | null,
    b: number | null,
    used: number | null,
    hard: boolean,
  ) => {
    if (roomOf(b) >= roomOf(a)) return;
    const over = used !== null && b !== null && used > b ? used - b : 0;
    stops.push({ kind, from: a, to: b, over, blocking: hard && over > 0 });
  };
  limit("athletes", from.athletes, to.athletes, usage.athletes, !athletesBilledOver);
  limit("branches", from.branches, to.branches, usage.branches, true);
  limit("staffLogins", from.staffLogins, to.staffLogins, usage.staffLogins, true);
  limit("aiCredits", from.aiCreditsPerMonth, to.aiCreditsPerMonth, null, false);
  limit("storage", from.storageBytes, to.storageBytes, null, false);
  for (const f of from.features)
    if (!to.features.includes(f))
      stops.push({ kind: "feature", feature: f, from: null, to: null, over: 0, blocking: false });
  return stops;
}

export const hasBlockingStop = (stops: readonly Stop[]): boolean => stops.some((s) => s.blocking);

/** When the change takes effect, said in one of four ways. */
export type EffectiveFrom = "trialEnd" | "now" | "monthStart" | "today";

/**
 * `live`: a running subscription changes in place at once, prorated. `trial`: a trial with more than
 * two days left is carried into the subscription and converts on its last day. Otherwise the first
 * charge is for the days to the 1st (monthly) or starts today (yearly). Mirrors `firstChargeKind`.
 */
export function effectiveFrom(input: {
  live: boolean;
  trialDaysLeft: number | null;
  trialing: boolean;
  interval: "month" | "year";
}): EffectiveFrom {
  if (input.live) return "now";
  if (input.trialing && typeof input.trialDaysLeft === "number" && input.trialDaysLeft > 2)
    return "trialEnd";
  return input.interval === "year" ? "today" : "monthStart";
}

/** GB, whole, for a byte count (the catalogue counts in GB). */
export function storageGb(bytes: number | null): number | null {
  return bytes === null ? null : Math.round(bytes / 1024 ** 3);
}

/** Pay fee in basis points as a percentage string, "1.5". */
export function feePercent(bps: number): string {
  return String(Math.round(bps) / 100);
}
