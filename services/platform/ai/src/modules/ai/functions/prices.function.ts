/*
 * The AI price table (ADR 0038 §2, cbc6fc6270:docs/plans/ai-credits-proposal.md §3.2). Pure: no Encore, no
 * I/O, tested on its own (prices.test.ts).
 *
 * Every price is an integer: micro-US$ per million tokens, which is the same number as US$ per
 * million tokens × 1,000,000 (Sonnet 5.5 input at US$2.00 / MTok = 2,000,000). A step's cost is
 * worked out in micro-US$ × 1,000,000 (tokens × price) and rounded once, to whole micro-US$, after
 * the inference-location multiplier. No floats are stored anywhere.
 *
 * A model id that is not in the table cannot run while `ai.credits.tokenPriced` is on: the engine
 * answers "not configured" (api.ts `admit`), so an operator flag can never route to an unpriced
 * model. A provider price change is a NEW version below (never an edit of an old one): rows keep
 * the `price_version` they were charged at.
 *
 * Owner item: the figures are the Claude API list cached 2026-11-03 (Haiku 5.5 cache prices at
 * the standard 0.1x / 1.25x multipliers, to confirm). Bedrock's EU profile is priced as the
 * Claude API model it serves.
 *
 * Bedrock prices depend on the Region (`regional`). Z.ai GLM-5 (`zai.glm-5`) in eu-north-1, the
 * only Bedrock model and Region Academorix runs (owner decision 2026-11-12), is priced from the
 * Amazon Bedrock pricing page (https://aws.amazon.com/bedrock/pricing/, Z AI › GLM 5, On-Demand,
 * "Europe (Stockholm)", read 2026-11-12). The 2026-11-03 table keeps its EU Claude-on-Bedrock
 * rows only because old tables are never edited; no call can use them any more.
 */

export interface ModelPrice {
  /** micro-US$ per million input tokens. */
  input: number;
  /** micro-US$ per million output tokens (thinking included). */
  output: number;
  /** micro-US$ per million cache-read tokens. */
  cacheRead: number;
  /** micro-US$ per million cache-write tokens (5-minute cache). */
  cacheWrite: number;
  /**
   * A higher price for a long prompt (Claude Haiku 5.5): a call whose prompt (every input token:
   * uncached, cache reads and cache writes) is over `overTokens` pays `price` for all its tokens.
   * Each call is priced on its own.
   */
  longPrompt?: { overTokens: number; price: Omit<ModelPrice, "longPrompt"> };
}

export interface PriceTable {
  /** Stamped on every `ai_usage` row charged with this table. */
  version: string;
  /** The date of the provider price list it was copied from (YYYY-MM-DD). */
  sourceDate: string;
  /** In force from this instant (UTC); the newest table whose start has passed applies. */
  effectiveFrom: string;
  models: Readonly<Record<string, ModelPrice>>;
  /**
   * Prices that depend on the Bedrock Region: model id → Region → price. Looked up first for a
   * Bedrock call; a model only listed here has no price without a Region.
   */
  regional?: Readonly<Record<string, Readonly<Record<string, ModelPrice>>>>;
  /** micro-US$ per server tool use (web search: US$10 per 1,000). Not geo-multiplied. */
  serverToolUse: number;
  /**
   * micro-US$ per GPU second for the video pipeline (ADR 0041, slice 10). Null until priced:
   * nothing GPU-metered can run before it is set.
   */
  gpuSecondMicros: number | null;
}

const SONNET_5_5: ModelPrice = {
  input: 2_000_000,
  output: 10_000_000,
  cacheRead: 100_000,
  cacheWrite: 2_500_000,
};
const HAIKU_5_5: ModelPrice = {
  input: 100_000,
  output: 500_000,
  cacheRead: 10_000,
  cacheWrite: 125_000,
};
const OPUS_5_5: ModelPrice = {
  input: 4_000_000,
  output: 20_000_000,
  cacheRead: 200_000,
  cacheWrite: 5_000_000,
};

/**
 * Claude Haiku 5.5 from the 2026-11-25.1 table: the same prices up to 100,000 prompt tokens, and
 * US$0.50 in / US$2.50 out (cache US$0.05 read, US$0.625 write) for a longer prompt.
 */
const HAIKU_5_5_LONG: ModelPrice = {
  ...HAIKU_5_5,
  longPrompt: {
    overTokens: 100_000,
    price: { input: 500_000, output: 2_500_000, cacheRead: 50_000, cacheWrite: 625_000 },
  },
};

/** micro-US$ per GPU second for one L4 (US$1.08 / hour): the 2026-11-12.1 table's figure. */
export const GPU_SECOND_MICROS_L4 = 300;
/**
 * Z.ai GLM-5 on Bedrock in eu-north-1 (Stockholm), On-Demand: US$1.20 input / US$3.84 output per
 * MTok. No cache prices: Bedrock gets no cache markers, so its cache tokens are always 0; the
 * cache rates equal the input rate only so a stray count is never free.
 */
const GLM_5_EU_NORTH_1: ModelPrice = {
  input: 1_200_000,
  output: 3_840_000,
  cacheRead: 1_200_000,
  cacheWrite: 1_200_000,
};
/**
 * Z.ai GLM-5 on Bedrock In-Region in us-east-1, us-east-2 and us-west-2, standard On-Demand on the
 * `bedrock-mantle` endpoint: US$1.00 input / US$3.20 output per MTok (AWS Price List, AmazonBedrock
 * offer files of each Region, publication 2026-11-25T18:40:41Z, usage types
 * `USE1/USE2/USW2-zai.glm5-mantle-{input,output}-tokens-standard`, read 2026-11-27). Cache rates
 * as for eu-north-1.
 */
const GLM_5_US: ModelPrice = {
  input: 1_000_000,
  output: 3_200_000,
  cacheRead: 1_000_000,
  cacheWrite: 1_000_000,
};

/*
 * The model tiers' new Bedrock models in eu-north-1 (ACA-2616), Standard on-demand, from the
 * Amazon Bedrock pricing page (https://aws.amazon.com/bedrock/pricing/, read 2026-11-28), USD per
 * million tokens, the row that lists "Europe (Stockholm)" for each model:
 *   Kimi K2.5        US$0.72 in / US$3.60 out ("Europe (Stockholm), Asia Pacific (Jakarta)")
 *   GLM-4.7 Flash    US$0.08 in / US$0.48 out (the Jakarta, Mumbai, Tokyo, Frankfurt, Ireland,
 *                    Milan, Stockholm, São Paulo row)
 *   MiniMax M2.5     US$0.36 in / US$1.44 out ("Europe (Frankfurt), Europe (Stockholm), Asia
 *                    Pacific (Jakarta)")
 * GLM-5 there is unchanged at US$1.20 / US$3.84. gpt-oss-20b had no Stockholm price that day (the
 * page listed Sydney only), so it is not priced and has no offer: it cannot run. Owner step: check
 * these against the eu-north-1 AmazonBedrock Price List offer file (`EUN1-…-mantle-…-standard`
 * usage types), as was done for GLM-5. Cache rates equal the input rate, as for GLM-5 (Bedrock
 * gets no cache markers).
 */
const KIMI_K2_5_EU_NORTH_1: ModelPrice = {
  input: 720_000,
  output: 3_600_000,
  cacheRead: 720_000,
  cacheWrite: 720_000,
};
const GLM_4_7_FLASH_EU_NORTH_1: ModelPrice = {
  input: 80_000,
  output: 480_000,
  cacheRead: 80_000,
  cacheWrite: 80_000,
};
const MINIMAX_M2_5_EU_NORTH_1: ModelPrice = {
  input: 360_000,
  output: 1_440_000,
  cacheRead: 360_000,
  cacheWrite: 360_000,
};

/** The Claude API models (list cached 2026-11-03). */
const CLAUDE_API: Readonly<Record<string, ModelPrice>> = {
  "claude-sonnet-5-5": SONNET_5_5,
  "claude-haiku-5-5": HAIKU_5_5,
  "claude-opus-5-5": OPUS_5_5,
};

/** Every table, oldest first. Append a new one for a price change; never edit an old one. */
export const PRICE_TABLES: readonly PriceTable[] = [
  {
    version: "2026-11-03.1",
    sourceDate: "2026-11-03",
    effectiveFrom: "2026-11-01T00:00:00.000Z",
    models: {
      ...CLAUDE_API,
      "eu.anthropic.claude-sonnet-5-5": SONNET_5_5,
      "eu.anthropic.claude-haiku-5-5": HAIKU_5_5,
    },
    serverToolUse: 10_000,
    gpuSecondMicros: null,
  },
  // Video analysis (slice 10, ADR 0041 rule 7): the same model prices, plus GPU seconds.
  // Owner item: US$1.08 per GPU hour is a planning figure for one L4, first priced as AWS g6.xlarge
  // on demand in me-central-1 (history, ADR 0045); the GPU job now runs on Cloud Run in europe-west4
  // (ADR 0073 EU GPU addendum), to confirm against that price list before the video DPIA sign-off.
  // Only the local fake runs before then, so nothing real is charged at it.
  {
    // The owner's provider set (2026-11-12): the Claude API (prices unchanged) and Z.ai GLM-5 on
    // Amazon Bedrock in eu-north-1. Claude on Bedrock is no longer a path, so its ids are gone.
    version: "2026-11-12.1",
    sourceDate: "2026-11-12",
    effectiveFrom: "2026-11-12T00:00:00.000Z",
    models: CLAUDE_API,
    regional: { "zai.glm-5": { "eu-north-1": GLM_5_EU_NORTH_1 } },
    serverToolUse: 10_000,
    gpuSecondMicros: GPU_SECOND_MICROS_L4,
  },
  {
    // Checked against the Claude API price list on 2026-11-25
    // (https://platform.claude.com/docs/en/about-claude/pricing): Opus 5.5 and Sonnet 5.5 unchanged
    // (cache reads at 0.05x the input price), web search US$10 per 1,000, `inference_geo` "us"
    // 1.1x on every token category. New: Haiku 5.5's price for prompts over 100,000 tokens. The
    // Fable models stay unpriced, so they cannot run while token pricing is on.
    version: "2026-11-25.1",
    sourceDate: "2026-11-25",
    effectiveFrom: "2026-11-25T00:00:00.000Z",
    models: { ...CLAUDE_API, "claude-haiku-5-5": HAIKU_5_5_LONG },
    regional: { "zai.glm-5": { "eu-north-1": GLM_5_EU_NORTH_1 } },
    serverToolUse: 10_000,
    gpuSecondMicros: GPU_SECOND_MICROS_L4,
  },
  {
    // The Bedrock allow-list widened (ACA-1383): GLM-5 In-Region in three US Regions, priced from
    // the AWS Price List (2026-11-25 publication, read 2026-11-27); eu-north-1 re-checked there
    // at the same US$1.20 / US$3.84. Everything else as 2026-11-25.1.
    version: "2026-11-27.1",
    sourceDate: "2026-11-27",
    effectiveFrom: "2026-11-27T00:00:00.000Z",
    models: { ...CLAUDE_API, "claude-haiku-5-5": HAIKU_5_5_LONG },
    regional: {
      "zai.glm-5": {
        "eu-north-1": GLM_5_EU_NORTH_1,
        "us-east-1": GLM_5_US,
        "us-east-2": GLM_5_US,
        "us-west-2": GLM_5_US,
      },
    },
    serverToolUse: 10_000,
    gpuSecondMicros: GPU_SECOND_MICROS_L4,
  },
  {
    // The model tiers (ACA-2616): Kimi K2.5, GLM-4.7 Flash and MiniMax M2.5 In-Region in
    // eu-north-1 (Amazon Bedrock pricing page, read 2026-11-28). Everything else as 2026-11-27.1.
    version: "2026-11-28.1",
    sourceDate: "2026-11-28",
    effectiveFrom: "2026-11-28T00:00:00.000Z",
    models: { ...CLAUDE_API, "claude-haiku-5-5": HAIKU_5_5_LONG },
    regional: {
      "zai.glm-5": {
        "eu-north-1": GLM_5_EU_NORTH_1,
        "us-east-1": GLM_5_US,
        "us-east-2": GLM_5_US,
        "us-west-2": GLM_5_US,
      },
      "moonshotai.kimi-k2.5": { "eu-north-1": KIMI_K2_5_EU_NORTH_1 },
      "zai.glm-4.7-flash": { "eu-north-1": GLM_4_7_FLASH_EU_NORTH_1 },
      "minimax.minimax-m2.5": { "eu-north-1": MINIMAX_M2_5_EU_NORTH_1 },
    },
    serverToolUse: 10_000,
    gpuSecondMicros: GPU_SECOND_MICROS_L4,
  },
];

/** The table in force at `at` (the oldest one before any table starts). */
export function priceTableAt(at: Date = new Date()): PriceTable {
  let t = PRICE_TABLES[0]!;
  for (const x of PRICE_TABLES) if (Date.parse(x.effectiveFrom) <= at.getTime()) t = x;
  return t;
}

/** The price version a row written at `at` was charged at. */
export const priceVersionAt = (at: Date = new Date()): string => priceTableAt(at).version;

/**
 * A model's price in the table in force at `at`, or null when the model is not priced. With a
 * Bedrock Region the Region's price comes first (GLM-5 has no price without one).
 */
export function priceOf(
  modelId: string,
  at: Date = new Date(),
  region?: string | null,
): ModelPrice | null {
  const t = priceTableAt(at);
  const regional = region ? t.regional?.[modelId]?.[region] : undefined;
  return regional ?? t.models[modelId] ?? null;
}

export const isPriced = (modelId: string, at: Date = new Date(), region?: string | null): boolean =>
  priceOf(modelId, at, region) !== null;

/** What the engine says when a model has no price (`failed_precondition`). */
export const modelNotConfigured = (modelId: string) =>
  `AI model ${modelId} is not configured: it has no price yet`;

/**
 * The inference-location multiplier as a fraction (ADR 0007 amendment): 11/10 for the Claude
 * API with `inference_geo: "us"`, 1 otherwise (Bedrock, or "global").
 */
export function geoMultiplier(provider: string, geo: string): { num: number; den: number } {
  return provider === "anthropic" && geo === "us" ? { num: 11, den: 10 } : { num: 1, den: 1 };
}

export interface MeteredTokens {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  serverToolUses?: number;
}

const whole = (n: number | undefined) => Math.max(0, Math.trunc(n ?? 0));

/**
 * The engine's usage (the AI SDK's: `inputTokens` is the whole prompt, cache reads and writes
 * included, and that is what `ai_usage.input_tokens` stores) as priced tokens: `inputTokens`
 * becomes the uncached part only, so a cached token is charged once, at its cache price.
 */
export function meteredTokens(u: MeteredTokens): MeteredTokens {
  const read = whole(u.cacheReadTokens);
  const write = whole(u.cacheWriteTokens);
  return {
    inputTokens: Math.max(0, whole(u.inputTokens) - read - write),
    outputTokens: whole(u.outputTokens),
    cacheReadTokens: read,
    cacheWriteTokens: write,
    serverToolUses: whole(u.serverToolUses),
  };
}

/**
 * One call's (or step's) provider cost in whole micro-US$, from priced tokens (`inputTokens` is
 * the uncached part; `meteredTokens` converts the engine's usage):
 * `round((in × p_in + out × p_out + read × p_read + write × p_write) × geo / 10^6) + tools × p_tool`.
 * An unpriced model costs 0 (it can only have run with token pricing off).
 */
export function costMicros(
  modelId: string,
  usage: MeteredTokens,
  o: { provider: string; geo: string; at?: Date; region?: string | null },
): { costMicros: number; priceVersion: string; priced: boolean } {
  const table = priceTableAt(o.at);
  const row = priceOf(modelId, o.at, o.region);
  if (!row) return { costMicros: 0, priceVersion: table.version, priced: false };
  const prompt =
    whole(usage.inputTokens) + whole(usage.cacheReadTokens) + whole(usage.cacheWriteTokens);
  const p = row.longPrompt && prompt > row.longPrompt.overTokens ? row.longPrompt.price : row;
  const scaled =
    whole(usage.inputTokens) * p.input +
    whole(usage.outputTokens) * p.output +
    whole(usage.cacheReadTokens) * p.cacheRead +
    whole(usage.cacheWriteTokens) * p.cacheWrite;
  const g = geoMultiplier(o.provider, o.geo);
  const tokens = Math.round((scaled * g.num) / (g.den * 1_000_000));
  return {
    costMicros: tokens + whole(usage.serverToolUses) * table.serverToolUse,
    priceVersion: table.version,
    priced: true,
  };
}

/**
 * A video job's GPU cost in whole micro-US$ (ADR 0041 rule 7): seconds × the table's GPU price.
 * `priced: false` (cost 0) while the table in force has no GPU price: nothing GPU-metered may run.
 */
export function gpuCostMicros(
  gpuSeconds: number,
  at: Date = new Date(),
): { costMicros: number; priceVersion: string; priced: boolean } {
  const table = priceTableAt(at);
  if (table.gpuSecondMicros === null)
    return { costMicros: 0, priceVersion: table.version, priced: false };
  return {
    costMicros: whole(gpuSeconds) * table.gpuSecondMicros,
    priceVersion: table.version,
    priced: true,
  };
}
