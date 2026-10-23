/*
 * AI top-up packs (row 20.32, docs/AI.md §4.2): extra AI credits an academy buys once, spent
 * after the plan's monthly allowance runs out, valid for 12 months from purchase. Prices are
 * AUTHORED per currency in minor units (never FX-derived); a currency with no price sells no pack.
 */

export const AI_TOP_UP_PACK_IDS = ["ai_100", "ai_500", "ai_2000"] as const;
export type AiTopUpPackId = (typeof AI_TOP_UP_PACK_IDS)[number];

export interface AiTopUpPack {
  id: AiTopUpPackId;
  credits: number;
  /** currency → price in minor units. */
  prices: Readonly<Record<string, number>>;
}

export const AI_TOP_UP_PACKS: Readonly<Record<AiTopUpPackId, AiTopUpPack>> = {
  ai_100: { id: "ai_100", credits: 100, prices: { AED: 5_900, SAR: 5_900, USD: 1_700 } },
  ai_500: { id: "ai_500", credits: 500, prices: { AED: 24_900, SAR: 24_900, USD: 6_900 } },
  ai_2000: { id: "ai_2000", credits: 2_000, prices: { AED: 89_900, SAR: 89_900, USD: 24_900 } },
};

/** How long purchased credits last. */
export const AI_TOP_UP_VALID_MONTHS = 12;

export function isAiTopUpPack(v: unknown): v is AiTopUpPackId {
  return typeof v === "string" && (AI_TOP_UP_PACK_IDS as readonly string[]).includes(v);
}

/** A pack's price in `currency` (minor units), or null when it isn't sold in that currency. */
export function aiTopUpPriceMinor(pack: AiTopUpPackId, currency: string): number | null {
  return AI_TOP_UP_PACKS[pack].prices[currency.toUpperCase()] ?? null;
}

/** When credits bought at `purchasedAt` expire (12 months on, UTC). */
export function aiTopUpExpiry(purchasedAt: Date): Date {
  const d = new Date(purchasedAt);
  d.setUTCMonth(d.getUTCMonth() + AI_TOP_UP_VALID_MONTHS);
  return d;
}
