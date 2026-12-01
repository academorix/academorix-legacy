/*
 * AI usage retention (DPIA C7), the pure part: where the per-call detail ends, and how detail
 * rows add up into monthly totals. No database, no Encore, so it is tested on its own.
 */

/** Per-call detail older than this (UTC month boundary) is folded into monthly totals. */
export function usageCutoff(now: Date, months: number): Date {
  const keep = Math.max(13, Math.trunc(months));
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - keep, 1));
}

export interface UsageDetail {
  capability: string;
  provider: string;
  outcome: string;
  inputTokens: number;
  outputTokens: number;
  createdAt: Date;
  /** Migration 4 (ADR 0038): the row's credits and provider cost; absent = 0. */
  credits?: number;
  costMicros?: number;
  /** Migration 14 (ACA-2751): the channel the call served; absent = in_app. */
  channel?: string;
}

export interface UsageTotal {
  month: string;
  capability: string;
  provider: string;
  outcome: string;
  /** The channel the calls served (ACA-2751); part of the key, so channel totals survive the fold. */
  channel: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  credits: number;
  costMicros: number;
}

const monthOf = (d: Date) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/**
 * Detail rows → one total per (month, capability, provider, outcome, channel); who called is
 * dropped. The credits and provider cost totals are kept (ADR 0038 §4), and so is the channel
 * (ACA-2751).
 */
export function foldUsage(rows: readonly UsageDetail[]): UsageTotal[] {
  const totals = new Map<string, UsageTotal>();
  for (const r of rows) {
    const month = monthOf(r.createdAt);
    const channel = r.channel || "in_app";
    const key = [month, r.capability, r.provider, r.outcome, channel].join("\u0000");
    const t = totals.get(key) ?? {
      month,
      capability: r.capability,
      provider: r.provider,
      outcome: r.outcome,
      channel,
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      credits: 0,
      costMicros: 0,
    };
    t.calls += 1;
    t.inputTokens += r.inputTokens;
    t.outputTokens += r.outputTokens;
    t.credits += Math.max(0, Math.trunc(r.credits ?? 0));
    t.costMicros += Math.max(0, Math.trunc(r.costMicros ?? 0));
    totals.set(key, t);
  }
  return [...totals.values()];
}

/** The same key, for matching an existing monthly row. */
export const totalKey = (
  t: Pick<UsageTotal, "month" | "capability" | "provider" | "outcome" | "channel">,
) => [t.month, t.capability, t.provider, t.outcome, t.channel || "in_app"].join("\u0000");

/**
 * Whether a usage row is one AI credit (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md, C2): a
 * one-shot call (`step` null) or the first step of a product tool loop's question. The later
 * steps of the same question are metered (their tokens are real) but cost nothing more.
 */
export const countsAsCredit = (step: number | null | undefined): boolean =>
  step === null || step === undefined || step === 1;

/** The ORM filter for credit rows (same rule as `countsAsCredit`). */
export const CREDIT_ROWS: { $or: { step: number | null }[] } = {
  $or: [{ step: null }, { step: 1 }],
};
