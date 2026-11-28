import {
  ACADEMY_PLANS,
  CATALOGUE_CURRENCIES,
  METERS,
  PLAN_CATALOGUE,
  VIDEO_MINUTES_PER_UNIT,
  isAcademyPlanId,
  rateMonth,
  type CatalogueCurrency,
  type MeterKey,
} from "@academorix/domain";

/*
 * Billing and usage, the metered side (R1-73, ACA-840): one usage ledger for the month — every
 * metered allowance of the plan, what the academy used of it, what happens past it, and the alert
 * state each meter is in. Figures are the owning services' own counts; money is rated by the
 * catalogue's own rater (`rateMonth` in @academorix/domain, the one Ops runs), never by a client.
 *
 * The meters, and what happens past each allowance:
 *   sms, whatsapp   managed sends (`platform/notifications`; an academy's own sender is never
 *                   counted, and the never-metered safety, check-in and security sends are listed
 *                   apart and never rated). Past the allowance they are RATED at the plan's usage
 *                   price. The counts carry no country, so they are rated at the UAE meter
 *                   (`sms.segments.ae`, `whatsapp.utility.ae`): an estimate, labelled so.
 *   ai_credits      Sidekick credits (`platform/ai`, while token pricing is on). Past the allowance
 *                   they draw from top-up PACKS, then the AI gate refuses: never overage.
 *   video           Video Analytics videos (`platform/ai`, while the video allowance is on). Same:
 *                   packs, then refused.
 *   storage         bytes the academy keeps (`platform/files`). An upload past the plan's storage is
 *                   REFUSED (the upgrade prompt), so nothing is billed.
 * A pool whose switch is off is not listed (nothing is metered). A count the server could not read
 * is listed with `used: null` and `unread: true`, never guessed. Capacity (athletes, branches, staff
 * logins) is the plan overage (`plan-overage.ts`), not repeated here.
 *
 * Alerts: each line's `state` is the meter's alert level for the month — `near` from 80 % of the
 * allowance or the academy's own cap (the threshold the AI alerts use), `used_up` at 100 %, `over`
 * past the allowance, `at_cap` at the academy's own cap; null when not read. A Sidekick cap of 0 is
 * a cap (the AI gate refuses every turn, so the line is `at_cap` from the start); on the video pool
 * 0 means no cap, as `billing.credits.video.academyCap` reads it.
 *
 * Null (nothing to show) without a plan record, outside an active plan (a trial holds messages and
 * bills nothing), on Enterprise (the contract prices usage) and in a currency the catalogue has no
 * prices in. Pure: the endpoint (`usage-ledger-api.ts`) calls it with the counts it read.
 */

export type UsageMeterKey = "sms" | "whatsapp" | "ai_credits" | "video" | "storage";

/** What a line counts in. */
export type UsageUnit = "messages" | "credits" | "videos" | "bytes";

/** What happens past the allowance: rated at the usage price, drawn from packs, or refused. */
export type UsagePast = "rated" | "packs" | "refused";

/** The meter's alert level this month. */
export type UsageState = "ok" | "near" | "used_up" | "over" | "at_cap";

type RatedKey = "sms" | "whatsapp";

/** The catalogue meter each rated line is priced at (see the note on country above). */
export const RATED_AT: Readonly<Record<RatedKey, MeterKey>> = {
  sms: "sms.segments.ae",
  whatsapp: "whatsapp.utility.ae",
};

/** The share of the allowance (or the academy's cap) from which a meter is `near`, in percent. */
export const NEAR_PERCENT = 80;

export interface UsageMeterCounts {
  /** Sends this month that count toward the allowance. */
  used: number;
  /** Sends this month on the never-metered list (sent, never counted or rated). */
  notCounted: number;
}

/** A pool drawn from packs past the allowance (`platform/ai`'s own meter). */
export interface PoolCounts {
  used: number;
  /** The plan's allowance after any contract figure; null = no plan limit. */
  allowance: number | null;
  /**
   * The academy's own cap; null = none. On the Sidekick pool 0 is a cap of zero (`ai.monthlyCap`
   * 0 stops every turn); on the video pool 0 means none (`billing.credits.video.academyCap`).
   */
  academyCap: number | null;
  packsLeft: number;
}

/**
 * What the endpoint read. `messaging` / `ai` / `storageBytes` null = not read (the source failed);
 * `ai.sidekick` / `ai.video` null = that pool's switch is off (not metered, not listed).
 */
export interface UsageInputs {
  messaging: Readonly<Record<RatedKey, UsageMeterCounts>> | null;
  ai: { sidekick: PoolCounts | null; video: PoolCounts | null } | null;
  storageBytes: number | null;
}

export interface UsageLedgerLineWire {
  key: UsageMeterKey;
  unit: UsageUnit;
  past: UsagePast;
  /** True when the server could not read this meter's count this time. */
  unread: boolean;
  /** Counted this month; null when not read. */
  used: number | null;
  /** Never-metered sends this month (messages only); null when not read or not a message meter. */
  notCounted: number | null;
  /** The plan's monthly allowance; null = no plan limit. */
  included: number | null;
  /** Units past the allowance (0 when inside it or not read). */
  over: number;
  /** The academy's own cap (packs meters); null = none. */
  cap: number | null;
  /** Purchased units left (packs meters); null when not read or not a packs meter. */
  packsLeft: number | null;
  /** The alert level; null when not read. */
  state: UsageState | null;
  /** The usage price of one unit past the allowance, integer minor units; null when not rated. */
  perUnitMinor: number | null;
  /** What `over` comes to, integer minor units (0 unless rated and past the allowance). */
  amountMinor: number;
}

export interface UsageLedgerWire {
  currency: string;
  /** The calendar month (UTC) the ledger covers, `YYYY-MM`. */
  month: string;
  lines: UsageLedgerLineWire[];
  /** Sum of the lines' `amountMinor`. */
  totalMinor: number;
}

const RATED: readonly RatedKey[] = ["sms", "whatsapp"];

const isCatalogueCurrency = (c: string): c is CatalogueCurrency =>
  CATALOGUE_CURRENCIES.some((x) => x === c);

/** `YYYY-MM` of `now` in UTC, the month the counts cover. */
export const ledgerMonth = (now: Date): string => now.toISOString().slice(0, 7);

/**
 * The alert level of a meter from its count, allowance and the academy's own cap (null = none; any
 * number is a cap, 0 included: a cap of zero is reached before the first unit).
 */
export function usageState(used: number, included: number | null, cap: number | null): UsageState {
  if (cap !== null && used >= cap) return "at_cap";
  if (included !== null && used > included) return "over";
  if (included !== null && included > 0 && used >= included) return "used_up";
  const limit = cap !== null && (included === null || cap < included) ? cap : included;
  if (limit !== null && limit > 0 && used * 100 >= limit * NEAR_PERCENT) return "near";
  return "ok";
}

const over = (used: number | null, included: number | null) =>
  used === null || included === null ? 0 : Math.max(0, used - included);

function poolLine(
  key: "ai_credits" | "video",
  unit: UsageUnit,
  pool: PoolCounts | null,
  catalogueAllowance: number,
  zeroCapIsNone: boolean,
): UsageLedgerLineWire {
  const base = { key, unit, past: "packs" as const, notCounted: null, perUnitMinor: null };
  if (!pool)
    return {
      ...base,
      unread: true,
      used: null,
      included: catalogueAllowance,
      over: 0,
      cap: null,
      packsLeft: null,
      state: null,
      amountMinor: 0,
    };
  const cap =
    pool.academyCap === null || (zeroCapIsNone && pool.academyCap <= 0) ? null : pool.academyCap;
  return {
    ...base,
    unread: false,
    used: pool.used,
    included: pool.allowance,
    over: over(pool.used, pool.allowance),
    cap,
    packsLeft: pool.packsLeft,
    state: usageState(pool.used, pool.allowance, cap),
    amountMinor: 0,
  };
}

export function usageLedger(
  plan: string | null,
  status: string | null,
  inputs: UsageInputs,
  currency: string,
  now: Date = new Date(),
): UsageLedgerWire | null {
  if (!plan || !isAcademyPlanId(plan) || status !== "active") return null;
  if (ACADEMY_PLANS[plan].priceFrom || !isCatalogueCurrency(currency)) return null;
  const allowances = PLAN_CATALOGUE[plan].allowances;
  const meters: Partial<Record<MeterKey, number>> = {};
  for (const k of RATED) {
    const c = inputs.messaging?.[k];
    if (c && c.used > 0) meters[RATED_AT[k]] = c.used;
  }
  // The one rater: capacity is left at zero so only the meter lines come back.
  const bill = rateMonth(
    plan,
    { athletesPeak: 0, academies: 0, branches: 0, staffLogins: 0, addOns: [], meters },
    currency,
  );
  const amountOf = (k: RatedKey) =>
    bill.lines.find((l) => l.key === `meter:${RATED_AT[k]}`)?.amountMinor ?? 0;
  const lines: UsageLedgerLineWire[] = RATED.map((k) => {
    const c = inputs.messaging?.[k] ?? null;
    const included = allowances[k];
    const price = METERS[RATED_AT[k]].overage;
    return {
      key: k,
      unit: "messages",
      past: "rated",
      unread: c === null,
      used: c ? c.used : null,
      notCounted: c ? c.notCounted : null,
      included,
      over: over(c ? c.used : null, included),
      cap: null,
      packsLeft: null,
      state: c ? usageState(c.used, included, null) : null,
      perUnitMinor: price ? price[currency] : null,
      amountMinor: amountOf(k),
    };
  });
  const ai = inputs.ai;
  if (!ai || ai.sidekick)
    lines.push(
      poolLine("ai_credits", "credits", ai?.sidekick ?? null, allowances["ai.credits"], false),
    );
  if (!ai || ai.video)
    lines.push(
      poolLine(
        "video",
        "videos",
        ai?.video ?? null,
        Math.floor(allowances["video.footage_minutes"] / VIDEO_MINUTES_PER_UNIT),
        true,
      ),
    );
  const storageIncluded = ACADEMY_PLANS[plan].storageBytes;
  const stored = inputs.storageBytes;
  lines.push({
    key: "storage",
    unit: "bytes",
    past: "refused",
    unread: stored === null,
    used: stored,
    notCounted: null,
    included: storageIncluded,
    over: over(stored, storageIncluded),
    cap: null,
    packsLeft: null,
    state: stored === null ? null : usageState(stored, storageIncluded, null),
    perUnitMinor: null,
    amountMinor: 0,
  });
  return {
    currency,
    month: ledgerMonth(now),
    lines,
    totalMinor: lines.reduce((s, l) => s + l.amountMinor, 0),
  };
}
