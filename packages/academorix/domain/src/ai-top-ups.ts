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

// ── Sidekick and Video Analytics packs (owner decision 2026-11-12, AI-OWNER-DECISIONS 3 + 7) ──
//
// Two kinds of top-up, one per allowance. Sidekick packs hold token-priced credits (ADR 0038);
// Video Analytics packs hold videos (one video = up to 120 minutes of footage). Both last 12
// months and are spent oldest-expiring first after the plan's monthly allowance. Prices are
// authored per currency in minor units, never converted. Each kind is on sale only behind its
// own flag (`billing.packs.sidekick`, `billing.packs.video`; off everywhere); Sidekick packs also
// need `ai.credits.tokenPriced` (until then the answer packs above stay the ones on sale).

export const SIDEKICK_PACK_IDS = ["sidekick_500", "sidekick_2000", "sidekick_10000"] as const;
export type SidekickPackId = (typeof SIDEKICK_PACK_IDS)[number];

export interface SidekickPack {
  id: SidekickPackId;
  credits: number;
  /** currency → price in minor units. */
  prices: Readonly<Record<string, number>>;
}

export const SIDEKICK_PACKS: Readonly<Record<SidekickPackId, SidekickPack>> = {
  sidekick_500: {
    id: "sidekick_500",
    credits: 500,
    prices: { AED: 4_900, SAR: 4_900, USD: 1_300 },
  },
  sidekick_2000: {
    id: "sidekick_2000",
    credits: 2_000,
    prices: { AED: 16_900, SAR: 16_900, USD: 4_600 },
  },
  sidekick_10000: {
    id: "sidekick_10000",
    credits: 10_000,
    prices: { AED: 69_900, SAR: 69_900, USD: 18_900 },
  },
};

export function isSidekickPack(v: unknown): v is SidekickPackId {
  return typeof v === "string" && (SIDEKICK_PACK_IDS as readonly string[]).includes(v);
}

/** Any pack the AI credits table holds: the answer packs (legacy) or the Sidekick credit packs. */
export type AiCreditPackId = AiTopUpPackId | SidekickPackId;

export function isAiCreditPack(v: unknown): v is AiCreditPackId {
  return isAiTopUpPack(v) || isSidekickPack(v);
}

/** What a pack gives, in its own unit (answers for a legacy pack, credits for a Sidekick pack). */
export function aiCreditPackSize(pack: AiCreditPackId): number {
  return isSidekickPack(pack) ? SIDEKICK_PACKS[pack].credits : AI_TOP_UP_PACKS[pack].credits;
}

/** A pack's price in `currency` (minor units), or null when it isn't sold in that currency. */
export function aiCreditPackPriceMinor(pack: AiCreditPackId, currency: string): number | null {
  const prices = isSidekickPack(pack) ? SIDEKICK_PACKS[pack].prices : AI_TOP_UP_PACKS[pack].prices;
  return prices[currency.toUpperCase()] ?? null;
}

/**
 * Answers left in an answer pack become token-priced credits once, at 2.5 credits per answer
 * (docs/plans/ai-credits-proposal.md §4.2, accepted 2026-11-12), rounded down. Integer maths.
 */
export const legacyAnswersToCredits = (answers: number): number =>
  Math.floor((Math.max(0, Math.trunc(answers)) * 5) / 2);

export const VIDEO_PACK_IDS = ["video_1", "video_5", "video_20"] as const;
export type VideoPackId = (typeof VIDEO_PACK_IDS)[number];

export interface VideoPack {
  id: VideoPackId;
  videos: number;
  /** currency → price in minor units. */
  prices: Readonly<Record<string, number>>;
}

export const VIDEO_PACKS: Readonly<Record<VideoPackId, VideoPack>> = {
  video_1: { id: "video_1", videos: 1, prices: { AED: 2_900, SAR: 2_900, USD: 800 } },
  video_5: { id: "video_5", videos: 5, prices: { AED: 11_900, SAR: 11_900, USD: 3_200 } },
  video_20: { id: "video_20", videos: 20, prices: { AED: 39_900, SAR: 39_900, USD: 10_900 } },
};

export function isVideoPack(v: unknown): v is VideoPackId {
  return typeof v === "string" && (VIDEO_PACK_IDS as readonly string[]).includes(v);
}

/** A video pack's price in `currency` (minor units), or null when it isn't sold there. */
export function videoPackPriceMinor(pack: VideoPackId, currency: string): number | null {
  return VIDEO_PACKS[pack].prices[currency.toUpperCase()] ?? null;
}
