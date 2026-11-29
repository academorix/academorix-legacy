import { MICROS_PER_CREDIT } from "@academorix/domain";

/*
 * Credits from cost (ADR 0038 §3), the pure part: no Encore, no I/O (credits.test.ts).
 *
 * A question's credits = its provider cost ÷ 10,000 micro-US$, rounded to the nearest whole credit
 * (half up), at least 1 once anything was answered. A question is one `turn_id` (1–6 steps of a
 * product tool loop, plus the side tasks that serve it: the conversation title runs as one more
 * step of the same turn) or one one-shot call. Only `outcome = 'ok'` rows are charged: an error, a
 * held draft's refusal or a Stop costs the member nothing; its cost is still stored for the
 * operator.
 *
 * The ledger is append-only and settled per step, so each step's row holds the whole-number change
 * that step makes to the question's charge: `charge(cost so far) − charge(cost before)`, where
 * `charge(c) = max(1, round(c / 10,000))` once a step was answered and 0 before. The rows of one
 * question therefore always add up to its credits. Because a step cannot know it is the last, the
 * minimum of 1 lands on the first answered row (for a one-step question that is also the last).
 */

/** Whole credits for a cost in micro-US$, rounded to the nearest (half up). */
export const creditsOf = (costMicros: number): number =>
  Math.floor((Math.max(0, Math.trunc(costMicros)) + MICROS_PER_CREDIT / 2) / MICROS_PER_CREDIT);

/** A question's credits once it has answered at least once (minimum 1); 0 before. */
export const questionCredits = (costMicros: number, answered: boolean): number =>
  answered ? Math.max(1, creditsOf(costMicros)) : 0;

export interface StepBefore {
  /** Sum of `cost_micros` of the question's earlier ok rows. */
  okCostMicros: number;
  /** Whether any earlier row of the question was ok. */
  answered: boolean;
}

/**
 * The credits one row is charged: its share of the question's rounded charge. `before` covers the
 * question's earlier rows (zeros for a one-shot call or a first step).
 */
export function rowCredits(
  before: StepBefore,
  row: { costMicros: number; outcome: string },
): number {
  if (row.outcome !== "ok") return 0;
  const was = questionCredits(before.okCostMicros, before.answered);
  const now = questionCredits(before.okCostMicros + Math.max(0, row.costMicros), true);
  return Math.max(0, now - was);
}

/**
 * The rows of one question, in order → each row's credits (what the ledger writes, step by step).
 * Exported for the test: their sum equals `questionCredits(total ok cost, any ok)`.
 */
export function questionRows(rows: readonly { costMicros: number; outcome: string }[]): number[] {
  const before: StepBefore = { okCostMicros: 0, answered: false };
  return rows.map((r) => {
    const c = rowCredits(before, r);
    if (r.outcome === "ok") {
      before.okCostMicros += Math.max(0, r.costMicros);
      before.answered = true;
    }
    return c;
  });
}

/**
 * Which pool pays a row's credits (ADR 0038 §8): the plan allowance while any is left, then
 * purchased top-ups. `usedBefore` = the academy's credits this month before the row; `allowance`
 * null = no plan limit. Returns the part paid from top-ups and the row's `source`.
 */
export function paidFrom(
  usedBefore: number,
  credits: number,
  allowance: number | null,
): { source: "plan" | "top_up"; fromTopUp: number } {
  if (allowance === null || credits <= 0) return { source: "plan", fromTopUp: 0 };
  const planLeft = Math.max(0, allowance - usedBefore);
  const fromTopUp = Math.max(0, credits - planLeft);
  return { source: fromTopUp > 0 ? "top_up" : "plan", fromTopUp };
}

export type CreditStop = "member_cap" | "academy_cap" | "allowance" | null;

export interface GateNumbers {
  /** The member's credits this month (+ their open holds). */
  memberUsed: number;
  /** 0 / null = no member cap. */
  memberCap: number | null;
  /** The academy's credits this month (+ open holds). */
  academyUsed: number;
  /** The academy's own `monthly_cap` (credits); null = none. */
  academyCap: number | null;
  /** The plan allowance; null = no plan limit. */
  allowance: number | null;
  /** Purchased credits left (minus open holds that would be paid from them). */
  topUpsLeft: number;
}

/**
 * The order of checks (ADR 0038 §6): member cap → academy cap → plan allowance → top-ups. A turn
 * may start with at least 1 credit left at every level that applies. Top-ups never lift a member
 * cap or the academy's own cap. Returns the first level without room (null = go), and whether the
 * turn would be paid from top-ups.
 */
export function creditGate(n: GateNumbers): { stop: CreditStop; fromTopUp: boolean } {
  if (n.memberCap !== null && n.memberCap > 0 && n.memberUsed >= n.memberCap)
    return { stop: "member_cap", fromTopUp: false };
  if (n.academyCap !== null && n.academyUsed >= n.academyCap)
    return { stop: "academy_cap", fromTopUp: false };
  if (n.allowance === null || n.academyUsed < n.allowance) return { stop: null, fromTopUp: false };
  return n.topUpsLeft >= 1
    ? { stop: null, fromTopUp: true }
    : { stop: "allowance", fromTopUp: false };
}

/** The reset date in English for the pause line ("1 December 2026"). */
export const resetDay = (resetsAt: Date): string =>
  resetsAt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** The pause line (`resource_exhausted`): who can add credits and when they reset. */
export function pauseMessage(stop: Exclude<CreditStop, null>, cap: number | null, resetsAt: Date) {
  const day = resetDay(resetsAt);
  if (stop === "member_cap")
    return `You've used your ${cap ?? 0} AI credits for this month. They reset on ${day}.`;
  if (stop === "academy_cap")
    return `This academy reached its own AI credit limit for this month. It resets on ${day}; an owner or admin can raise the limit in Settings → AI.`;
  return `This academy's AI credits for this month are used up. They reset on ${day}; an owner can add credits in Billing.`;
}
