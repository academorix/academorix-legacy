/**
 * Plan-value tokens: how a plan value is written inside content (a document, a dictionary, a Studio
 * field), the way `./tokens.constant.ts` writes a price.
 *
 * A plan value is never typed. The trial length, a plan's limits and allowances, the number of
 * plans, the card fee, the founding offer's terms and the currency plans are invoiced in come from
 * the plan catalogue: a sentence that carries one carries a token, and `resolvePlanValues` fills it
 * from the public catalogue (the plan tables in code as the fallback, `./plan-values.constant.ts`), after
 * translation, so a dictionary entry holds the same token as its English key.
 *
 *   {{plan:KEY}}         the value, Latin digits with grouping: "15", "2,000", "1.5", "AED"
 *   {{plan:KEY|word}}    a whole number as a word in English ("four"), digits in other languages
 *   {{plan:KEY|Word}}    the same, capitalised ("Four")
 *   {{plan:KEY|1dp}}     at least one decimal ("1.0", "1.5", "0.75"): the fee cards' shape
 *
 * KEY is a dotted path (all lower case):
 *
 *   trial.days                           the free trial's length in days
 *   trial.reminder_1 | .reminder_2       the trial days we send the two reminders on
 *   plans.count                          how many plans there are
 *   plans.currency                       the currency the plans are invoiced in ("AED")
 *   plans.annual_months                  the months a yearly period charges ("pay for 10 months")
 *   plans.tolerance_pct                  athletes above a plan's cap that are never billed, in %
 *   <plan>.athletes | .branches          a plan's capacity (athletes, branches, staff logins and
 *     | .staff_logins | .academies         academies under one organization)
 *   <plan>.tolerance_pct                 athletes above the cap that are never billed, in percent
 *   <plan>.fee_pct                       the card fee on family payments, in percent ("1.5")
 *   <plan>.annual_months                 the months a yearly period charges
 *   <plan>.term_months                   the plan's minimum term in months
 *   <plan>.ai_credits                    the AI credits a month the plan includes
 *   <plan>.video_hours                   the footage hours of video analysis a month
 *   <plan>.api_requests                  the developer API requests a month
 *   <plan>.storage_gb | .sms | .whatsapp  the other monthly allowances: storage in GB, SMS
 *     | .email_bulk                        segments, WhatsApp messages, bulk and marketing email
 *   <plan>.stream_stored | .stream_delivered   live-stream minutes stored and delivered a month
 *   addon.<addon>.<plan>.included        the units an add-on includes on a plan (employees, …)
 *   addon.<addon>.includes.stream_stored  the allowance an add-on brings on any plan (live
 *     | .stream_delivered                  streaming's minutes)
 *   pack.<pack>.units | .hours | .videos the size of a prepaid pack
 *   meter.<meter>.per                    the units one usage price is per (meter keys carry dots)
 *   founding.<offer>.max_grants          the founding offer's places, its free months and the days
 *     | .lock_months | .notice_days        of notice before the first charge
 *
 * A percentage token prints the number alone: the sentence writes the sign ("{{plan:pro.fee_pct}}%"),
 * so a language that puts the sign first keeps its own order. A plan's NAME is not a token: the
 * names are words each language translates (the Arabic pages name the plans in Arabic).
 */

/** A plan-value token: group 1 the key, group 2 the optional format. */
export const PLAN_TOKEN = /\{\{plan:([a-z0-9_.]+)(?:\|(word|Word|1dp))?\}\}/g;

export type PlanTokenFormat = "number" | "word" | "Word" | "1dp";

const PLAN = "(?:starter|pro|business|enterprise)";
const PLAN_FIELD =
  "(?:athletes|branches|staff_logins|academies|tolerance_pct|fee_pct|annual_months|term_months|ai_credits|video_hours|api_requests|storage_gb|sms|whatsapp|email_bulk|stream_stored|stream_delivered)";
export const PLAN_KEY = new RegExp(
  `^(?:trial\\.(?:days|reminder_1|reminder_2)|plans\\.(?:count|currency|annual_months|tolerance_pct)` +
    `|${PLAN}\\.${PLAN_FIELD}` +
    `|addon\\.[a-z_]+\\.${PLAN}\\.included` +
    `|addon\\.[a-z_]+\\.includes\\.(?:stream_stored|stream_delivered)` +
    `|pack\\.[a-z0-9_]+\\.(?:units|hours|videos)` +
    `|meter\\.[a-z_]+(?:\\.[a-z_]+)*\\.per` +
    `|founding\\.[a-z0-9_]+\\.(?:max_grants|lock_months|notice_days))$`,
);

export const isPlanKey = (key: string): boolean => PLAN_KEY.test(key);

/** `{{plan:KEY}}`, or `{{plan:KEY|word}}`, `{{plan:KEY|Word}}`, `{{plan:KEY|1dp}}`. */
export const planValue = (key: string, format: PlanTokenFormat = "number"): string =>
  format === "number" ? `{{plan:${key}}}` : `{{plan:${key}|${format}}}`;

export interface FoundPlanToken {
  key: string;
  format: PlanTokenFormat;
  /** The token as written, braces included. */
  raw: string;
}

/** Every plan-value token in `text`, in order. */
export function planTokensIn(text: string): FoundPlanToken[] {
  return [...text.matchAll(PLAN_TOKEN)].map((m) => ({
    key: m[1]!,
    format: (m[2] ?? "number") as PlanTokenFormat,
    raw: m[0],
  }));
}

export const hasPlanToken = (text: string): boolean => new RegExp(PLAN_TOKEN.source).test(text);

/** Every plan-value token anywhere in a content value (strings in objects and arrays). */
export function collectPlanTokens(value: unknown, into: FoundPlanToken[] = []): FoundPlanToken[] {
  if (typeof value === "string") into.push(...planTokensIn(value));
  else if (Array.isArray(value)) for (const v of value) collectPlanTokens(v, into);
  else if (value && typeof value === "object")
    for (const v of Object.values(value)) collectPlanTokens(v, into);
  return into;
}

/* ------------------------------------------------------------------------------- resolving */

/** key → value: a number, or a code ("AED"). `./plan-values.constant.ts` builds it. */
export type PlanValueTable = Record<string, number | string>;

export interface PlanValueContext {
  /** The page's language: `word` formats print English words in English only. */
  locale: string;
  table: PlanValueTable;
  /** Called once per token the table does not carry. */
  onMissing?: (key: string) => void;
}

const WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

const digits = (value: number, minimumFractionDigits = 0): string =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits, maximumFractionDigits: 2 }).format(value);

/** One value in the token's format. */
export function formatPlanValue(
  value: number | string,
  format: PlanTokenFormat,
  locale: string,
): string {
  if (typeof value === "string") return value;
  if (format === "1dp") return digits(value, 1);
  if (format === "number" || locale !== "en" || !Number.isInteger(value)) return digits(value);
  const word = WORDS[value];
  if (word === undefined) return digits(value);
  return format === "Word" ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

/**
 * `text` with its plan-value tokens filled. A token the table does not carry prints nothing (the
 * value is left out, never guessed) and is reported through `ctx.onMissing`;
 * `scripts/__tests__/plan-tokens.test.mjs` makes that unreachable for shipped content.
 */
export function resolvePlanText(text: string, ctx: PlanValueContext): string {
  if (!text.includes("{{plan:")) return text;
  let missing = false;
  const out = text.replace(PLAN_TOKEN, (_raw, key: string, format: string | undefined) => {
    const value = ctx.table[key];
    if (value === undefined) {
      missing = true;
      ctx.onMissing?.(key);
      return "";
    }
    return formatPlanValue(value, (format ?? "number") as PlanTokenFormat, ctx.locale);
  });
  return missing ? out.replace(/ {2,}/g, " ").trim() : out;
}

/** `value` with every string's plan-value tokens filled; the same object back when nothing changed. */
export function resolvePlanValues<T>(value: T, ctx: PlanValueContext): T {
  if (typeof value === "string") return resolvePlanText(value, ctx) as T;
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    value.forEach((v, i) => {
      const n = resolvePlanValues(v, ctx);
      if (n !== v) (out ??= [...value])[i] = n;
    });
    return (out ?? value) as T;
  }
  if (value && typeof value === "object") {
    let out: Record<string, unknown> | null = null;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const n = resolvePlanValues(v, ctx);
      if (n !== v) (out ??= { ...(value as Record<string, unknown>) })[k] = n;
    }
    return (out ?? value) as T;
  }
  return value;
}

/** `{{plan:trial.days}}`: the free trial's length in days. */
export const TRIAL_DAYS_TOKEN = planValue("trial.days");
