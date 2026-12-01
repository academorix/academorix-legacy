import { aiCreditMonth, aiCreditThresholdReached } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { randomUUID } from "node:crypto";
import { config } from "~encore/clients";

import { coded } from "#lib/errors";
import { notifyBudgetAlert } from "./budget-alerts.service";
import type { AiPlatformBudgetWire } from "../../credits/functions/credits-wire.function";
import { getOrm } from "../../../database/orm";

/*
 * Two platform-wide spend limits (CTO 2026-11-25, with "enable all ai day 1"):
 *
 * - The monthly ceiling `ai.budget.monthlyCapMicros` (US$200 in production, the owner's Anthropic
 *   workspace limit; 0 = none): the provider cost of every metered call this calendar month (UTC),
 *   every academy and both platform buckets together, kept as one running total per month
 *   (`ai_platform_spend`, added to after each metered row). Reached: every new question or
 *   one-shot call answers resource_exhausted `ai_monthly_budget_reached` until the 1st; a step of a
 *   question already under way still finishes. At 80% and 100%, once each per month
 *   (`ai_platform_budget_alerts` holds the key): a `warn` log line and an email to the operators
 *   with `billing` or `platform_config` (budget-alerts.ts).
 * - The public help chat's daily cap `ai.publicHelp.dailyCapCredits` (credits = US$0.01 of provider
 *   cost; 0 = no public question reaches a model): the cost of today's (UTC) public bucket rows
 *   in `ai_platform_usage`. Reached: resource_exhausted `ai_public_help_daily_cap_reached` until
 *   00:00 UTC. On top of the per-visitor limit and the bucket's hourly limit.
 *
 * Both read a global number flag as the caller (no academy or user can override it). Integer
 * micro-US$ throughout. Parallel calls can each pass the check and overshoot by what is in flight
 * (bounded by the rate limits); the next call is refused.
 */

export const BUDGET_FLAG = "ai.budget.monthlyCapMicros";
export const PUBLIC_DAILY_FLAG = "ai.publicHelp.dailyCapCredits";
/** One credit is US$0.01 of provider cost (ADR 0038). */
export const MICROS_PER_CREDIT = 10_000;

export const AI_MONTHLY_BUDGET_REACHED =
  "Academorix AI has reached this month's platform spending limit. It is back on the 1st (UTC), or sooner if a platform operator raises the limit.";
export const AI_PUBLIC_DAILY_CAP_REACHED =
  "The help chat has answered all it can for today. Please try again tomorrow or contact us.";

/** The log line an operator alert is raised on (Better Stack): numbers only. */
export const BUDGET_ALERT_LOG = "ai platform budget alert";

const whole = (v: number): number => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);

/** The monthly ceiling in micro-US$ (0 = none). */
async function monthlyCapMicros(): Promise<number> {
  return whole((await config.capabilityNumber({ key: "ai.budget.monthlyCapMicros" })).value);
}

/** This month's platform spend so far, micro-US$. */
export async function platformSpend(month: string = aiCreditMonth()): Promise<number> {
  const rows = await (
    await getOrm()
  ).em
    .fork()
    .getConnection()
    .execute<{ cost: string | number }[]>(
      "SELECT cost_micros AS cost FROM ai_platform_spend WHERE month = ?",
      [month],
    );
  return Number(rows[0]?.cost ?? 0);
}

/** Pure: whether spend has reached a ceiling (0 = no ceiling). */
export const budgetReached = (spendMicros: number, capMicros: number): boolean =>
  capMicros > 0 && spendMicros >= capMicros;

/** Pure: whole percent of a ceiling used, rounded down; null when there is no ceiling (0). */
export const budgetPercent = (spendMicros: number, capMicros: number): number | null =>
  capMicros > 0 ? Math.floor((whole(spendMicros) * 100) / capMicros) : null;

/** Refuse a new question or one-shot call once this month's platform spend reached the ceiling. */
export async function assertMonthlyBudget(): Promise<void> {
  const cap = await monthlyCapMicros();
  if (cap <= 0) return;
  if (budgetReached(await platformSpend(), cap))
    throw coded.resourceExhausted("ai_monthly_budget_reached", AI_MONTHLY_BUDGET_REACHED);
}

/**
 * Add one metered row's provider cost to this month's platform spend, then send the 80% / 100%
 * operator alert once per month. Best effort: the call it meters already ran, so a failure here is
 * logged and never thrown.
 */
export async function addPlatformSpend(costMicros: number, now: Date = new Date()): Promise<void> {
  const cost = whole(costMicros);
  if (cost <= 0) return;
  const month = aiCreditMonth(now);
  try {
    const conn = (await getOrm()).em.fork().getConnection();
    const rows = await conn.execute<{ cost: string | number }[]>(
      `INSERT INTO ai_platform_spend (month, cost_micros, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (month) DO UPDATE
         SET cost_micros = ai_platform_spend.cost_micros + EXCLUDED.cost_micros,
             updated_at = EXCLUDED.updated_at
       RETURNING cost_micros AS cost`,
      [month, cost, now],
    );
    const total = Number(rows[0]?.cost ?? 0);
    const cap = await monthlyCapMicros();
    const reached = aiCreditThresholdReached(total, cap > 0 ? cap : null);
    if (reached === null) return;
    for (const threshold of [80, 100] as const) {
      if (threshold > reached) continue;
      const sent = await conn.execute<{ id: string }[]>(
        `INSERT INTO ai_platform_budget_alerts (id, month, threshold, sent_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (month, threshold) DO NOTHING RETURNING id`,
        [randomUUID(), month, threshold, now],
      );
      if (sent.length === 0) continue;
      warn(BUDGET_ALERT_LOG, { month, threshold, spendMicros: total, capMicros: cap });
      // The email to the billing / platform_config operators (budget-alerts.ts; never throws).
      await notifyBudgetAlert({ month, threshold, spendMicros: total, capMicros: cap });
    }
  } catch (e) {
    warn("ai platform spend not recorded", {
      error: e instanceof Error ? e.message : "unknown",
    });
  }
}

/** The public help chat's daily cap in micro-US$ (0 = no public question reaches a model). */
async function publicDailyCapMicros(): Promise<number> {
  const credits = whole(
    (await config.capabilityNumber({ key: "ai.publicHelp.dailyCapCredits" })).value,
  );
  return credits * MICROS_PER_CREDIT;
}

/** Start of the UTC day `now` falls in. */
export const utcDayStart = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** Today's (UTC) public help chat spend, micro-US$. */
async function publicSpendToday(now: Date): Promise<number> {
  const rows = await (
    await getOrm()
  ).em
    .fork()
    .getConnection()
    .execute<{ cost: string | number }[]>(
      `SELECT COALESCE(SUM(cost_micros), 0) AS cost FROM ai_platform_usage
        WHERE bucket = 'public' AND created_at >= ?`,
      [utcDayStart(now)],
    );
  return Number(rows[0]?.cost ?? 0);
}

/** Refuse a public help question once today's public spend reached the daily cap. */
export async function assertPublicDailyCap(now: Date = new Date()): Promise<void> {
  const cap = await publicDailyCapMicros();
  if (cap <= 0)
    throw coded.resourceExhausted("ai_public_help_daily_cap_reached", AI_PUBLIC_DAILY_CAP_REACHED);
  if ((await publicSpendToday(now)) >= cap)
    throw coded.resourceExhausted("ai_public_help_daily_cap_reached", AI_PUBLIC_DAILY_CAP_REACHED);
}

/**
 * The owner's cap reading for the Ops AI spend screen (ACA-1400, AI-D15): the monthly ceiling and
 * this month's spend against it, the operator alerts already sent, and the public help chat's
 * daily cap with today's spend. The same figures the 80% / 100% alert and the gates use; read as
 * the caller (the flags are global, so an operator reads the platform's value). Money only.
 */
export async function platformBudgetReading(now: Date = new Date()): Promise<AiPlatformBudgetWire> {
  const month = aiCreditMonth(now);
  const [capMicros, spendMicros, publicDailyCap, publicTodayMicros, alerts] = await Promise.all([
    monthlyCapMicros(),
    platformSpend(month),
    publicDailyCapMicros(),
    publicSpendToday(now),
    (await getOrm()).em
      .fork()
      .getConnection()
      .execute<{ threshold: string | number }[]>(
        "SELECT threshold FROM ai_platform_budget_alerts WHERE month = ? ORDER BY threshold",
        [month],
      ),
  ]);
  return {
    month,
    capMicros,
    spendMicros,
    percent: budgetPercent(spendMicros, capMicros),
    reached: budgetReached(spendMicros, capMicros),
    alertsSent: alerts.map((r) => Number(r.threshold)),
    publicDailyCapMicros: publicDailyCap,
    publicTodayMicros,
  };
}
