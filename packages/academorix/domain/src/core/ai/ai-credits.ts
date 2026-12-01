/*
 * AI credits (ADR 0038, cbc6fc6270:docs/plans/ai-credits-proposal.md): the shared, pure part. The ledger
 * itself lives in `services/platform/ai` (prices.ts, credits.ts); this module holds what the
 * server and the apps both need: the member cap default, the alert thresholds, the reset date,
 * the operator's per-capability switch list and the per-reply line's numbers. No Encore, no I/O.
 *
 * One credit = US$0.01 (10,000 micro-dollars) of provider cost at list price, after the US
 * inference multiplier. People only ever see credits, never dollars.
 */

/** Micro-dollars per credit (US$0.01). */
export const MICROS_PER_CREDIT = 10_000;

/** `ai.credits.memberCap`'s default: credits per member per month (0 = no member cap). */
export const DEFAULT_AI_MEMBER_CAP = 150;

/** The highest member cap an owner can set (and a per-member override). */
export const MAX_AI_MEMBER_CAP = 1_000_000;

/** The academy alerts (percent of the month's credits), each sent once per month. */
export const AI_CREDIT_ALERT_THRESHOLDS = [80, 100] as const;
export type AiCreditAlertThreshold = (typeof AI_CREDIT_ALERT_THRESHOLDS)[number];

/** A member at this share of their own cap sees a line under the reply (no notification). */
export const AI_MEMBER_WARNING_PERCENT = 80;

/** `YYYY-MM` of a date in UTC (the credit period; resets at 00:00 UTC on the 1st). */
export const aiCreditMonth = (d: Date = new Date()): string =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

/** The 1st of the month (UTC) the credit period starts on. */
export const aiCreditPeriodStart = (d: Date = new Date()): Date =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/** When this period's credits reset: 00:00 UTC on the 1st of next month. */
export const aiCreditResetsAt = (d: Date = new Date()): Date =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));

/**
 * The highest threshold `used` has reached out of `limit` (null below 80% or with no limit).
 * Integer arithmetic: `used * 100 >= limit * threshold`.
 */
export function aiCreditThresholdReached(
  used: number,
  limit: number | null,
): AiCreditAlertThreshold | null {
  if (limit === null || limit <= 0) return null;
  let hit: AiCreditAlertThreshold | null = null;
  for (const t of AI_CREDIT_ALERT_THRESHOLDS) if (used * 100 >= limit * t) hit = t;
  return hit;
}

/** Whether a member is at 80% (or more) of their own cap (0 / null = no cap, never). */
export const aiMemberNearCap = (used: number, cap: number | null): boolean =>
  cap !== null && cap > 0 && used * 100 >= cap * AI_MEMBER_WARNING_PERCENT;

/**
 * The AI capabilities an operator can switch off one by one (`ai.capabilities.off`, a comma
 * list). An entry switches off that capability and every capability under it: `assistant`
 * covers `assistant.chat`, `assistant.web` and `assistant.title`. The operator console lists
 * these; any other key the engine meters may be typed in by hand.
 */
export const AI_CAPABILITY_SWITCHES = [
  "assistant.chat",
  "assistant.web",
  "assistant.title",
  "assistant.ask",
  "coach",
  "athlete",
  "family",
  "onboarding",
  "studio",
  "workflow",
  // The Website editor's Assistant (sites revamp): `website.section`, `website.translation`.
  "website",
  "mediaday",
] as const;

/** The comma list from the flag → trimmed, lower-case, non-empty entries (at most 50). */
export function parseCapabilitySwitches(value: string | null | undefined): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[a-z][a-z0-9.-]{0,59}$/.test(s)),
    ),
  ].slice(0, 50);
}

/** Whether `capability` is switched off by the list (exact, or a parent: `coach` ⊇ `coach.brief`). */
export function capabilitySwitchedOff(list: readonly string[], capability: string): boolean {
  return list.some((e) => capability === e || capability.startsWith(`${e}.`));
}

/** The list written back to the flag (sorted, comma-separated). */
export const formatCapabilitySwitches = (list: readonly string[]): string =>
  [...new Set(list)].sort().join(",");

/**
 * What the reply line shows: the smaller of the member's and the academy's remaining credits,
 * and which allowance that figure is "of" (the member cap when it binds, else the academy's).
 * Null figures (no limit) never bind.
 */
export function aiRemainingOf(o: {
  memberRemaining: number | null;
  memberCap: number | null;
  academyRemaining: number | null;
  academyAllowance: number | null;
}): { remaining: number | null; allowance: number | null; binding: "member" | "academy" | null } {
  const m = o.memberCap && o.memberCap > 0 ? o.memberRemaining : null;
  const a = o.academyRemaining;
  if (m === null && a === null) return { remaining: null, allowance: null, binding: null };
  if (a === null || (m !== null && m <= a))
    return { remaining: Math.max(0, m ?? 0), allowance: o.memberCap, binding: "member" };
  return { remaining: Math.max(0, a), allowance: o.academyAllowance, binding: "academy" };
}
