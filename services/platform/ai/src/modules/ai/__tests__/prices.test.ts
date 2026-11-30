import { describe, expect, it } from "vitest";

import {
  costMicros,
  geoMultiplier,
  isPriced,
  meteredTokens,
  modelNotConfigured,
  PRICE_TABLES,
  priceOf,
  priceTableAt,
  priceVersionAt,
  GPU_SECOND_MICROS_L4,
  gpuCostMicros,
} from "../functions/prices.function";
import { BEDROCK_OFFERS } from "../functions/bedrock-policy.function";

describe("AI price table (ADR 0038 §2)", () => {
  it("prices every default model id and stamps a version with its source date", () => {
    // The code defaults (config.ts MODEL_ID) and the small model default.
    for (const id of ["claude-sonnet-5-5", "claude-haiku-5-5"]) expect(isPriced(id)).toBe(true);
    // Bedrock: GLM-5, priced in its Region only.
    expect(isPriced("zai.glm-5", new Date(), "eu-north-1")).toBe(true);
    const t = priceTableAt();
    expect(t.version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(t.sourceDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(priceVersionAt()).toBe(t.version);
    // Every price is an integer (micro-US$ per million tokens); no floats.
    for (const table of PRICE_TABLES)
      for (const p of [
        ...Object.values(table.models),
        ...Object.values(table.regional ?? {}).flatMap((r) => Object.values(r)),
      ]) {
        const { longPrompt, ...base } = p;
        for (const v of [...Object.values(base), ...Object.values(longPrompt?.price ?? {})])
          expect(Number.isInteger(v)).toBe(true);
        expect(Number.isInteger(longPrompt?.overTokens ?? 0)).toBe(true);
      }
    // Slice 10 (video) set the GPU price in a new table; the first table never had one.
    expect(PRICE_TABLES[0]!.gpuSecondMicros).toBeNull();
    expect(t.gpuSecondMicros).toBe(GPU_SECOND_MICROS_L4);
  });

  it("an unpriced model id is refused ('not configured') and costs nothing", () => {
    expect(priceOf("claude-unknown-9")).toBeNull();
    expect(isPriced("claude-unknown-9")).toBe(false);
    expect(modelNotConfigured("claude-unknown-9")).toMatch(/not configured/);
    expect(
      costMicros(
        "claude-unknown-9",
        { inputTokens: 1000, outputTokens: 1000 },
        {
          provider: "anthropic",
          geo: "us",
        },
      ),
    ).toMatchObject({ costMicros: 0, priced: false });
  });

  it("applies the 1.1x US inference multiplier to tokens only (Claude API, geo us)", () => {
    expect(geoMultiplier("anthropic", "us")).toEqual({ num: 11, den: 10 });
    expect(geoMultiplier("anthropic", "global")).toEqual({ num: 1, den: 1 });
    expect(geoMultiplier("bedrock", "us")).toEqual({ num: 1, den: 1 });
    const usage = { inputTokens: 10_000, outputTokens: 800 };
    // ADR example: (20,000 + 8,000) µ$ × 1.1 = 30,800 µ$.
    expect(
      costMicros("claude-sonnet-5-5", usage, { provider: "anthropic", geo: "us" }).costMicros,
    ).toBe(30_800);
    expect(
      costMicros("claude-sonnet-5-5", usage, { provider: "anthropic", geo: "global" }).costMicros,
    ).toBe(28_000);
    // Two web searches at US$10 / 1,000, not multiplied.
    expect(
      costMicros(
        "claude-sonnet-5-5",
        { inputTokens: 0, outputTokens: 0, serverToolUses: 2 },
        { provider: "anthropic", geo: "us" },
      ).costMicros,
    ).toBe(20_000);
  });

  it("proposal example 4: three cached steps on Sonnet cost 29,920 µ$; on Haiku 1,579 µ$", () => {
    const steps = [
      { inputTokens: 300, outputTokens: 250, cacheReadTokens: 5_000 },
      { inputTokens: 2_550, outputTokens: 200, cacheReadTokens: 5_000 },
      { inputTokens: 4_250, outputTokens: 700, cacheReadTokens: 5_000 },
    ];
    const total = (model: string) =>
      steps.reduce(
        (n, s) => n + costMicros(model, s, { provider: "anthropic", geo: "us" }).costMicros,
        0,
      );
    expect(total("claude-sonnet-5-5")).toBe(29_920);
    // Per-step rounding of Haiku: 1,578.5 µ$ in all, within one micro-dollar per step.
    expect(Math.abs(total("claude-haiku-5-5") - 1_579)).toBeLessThanOrEqual(3);
  });

  it("stamps the version of the table in force when the row is written", () => {
    const r = costMicros(
      "claude-sonnet-5-5",
      { inputTokens: 1, outputTokens: 1 },
      { provider: "anthropic", geo: "us", at: new Date("2026-11-12T00:00:00Z") },
    );
    expect(r.priceVersion).toBe(priceVersionAt(new Date("2026-11-12T00:00:00Z")));
  });

  it("GPU seconds are priced from the 2026-11-12.1 table on (video analysis, slice 10)", () => {
    const before = gpuCostMicros(900, new Date("2026-11-11T12:00:00Z"));
    expect(before).toEqual({ costMicros: 0, priceVersion: "2026-11-03.1", priced: false });
    const r = gpuCostMicros(900, new Date("2026-11-12T12:00:00Z"));
    expect(r).toEqual({
      costMicros: 900 * GPU_SECOND_MICROS_L4,
      priceVersion: "2026-11-12.1",
      priced: true,
    });
    expect(gpuCostMicros(-5).costMicros).toBe(0);
    expect(Number.isInteger(gpuCostMicros(12.7).costMicros)).toBe(true);
  });
});

describe("GLM-5 on Bedrock (price version 2026-11-12.1)", () => {
  const at = new Date("2026-11-13T00:00:00Z");

  it("is a new version; the old one stays as it was", () => {
    expect(priceVersionAt(at)).toBe("2026-11-12.1");
    expect(priceVersionAt(new Date("2026-11-05T00:00:00Z"))).toBe("2026-11-03.1");
    expect(
      priceOf("eu.anthropic.claude-sonnet-5-5", new Date("2026-11-05T00:00:00Z")),
    ).not.toBeNull();
  });

  it("prices GLM-5 in eu-north-1 at US$1.20 in / US$3.84 out per MTok (aws.amazon.com/bedrock/pricing, 2026-11-12)", () => {
    expect(priceOf("zai.glm-5", at, "eu-north-1")).toEqual({
      input: 1_200_000,
      output: 3_840_000,
      cacheRead: 1_200_000,
      cacheWrite: 1_200_000,
    });
  });

  it("has no price without its Region, in another Region, or for Claude on Bedrock", () => {
    expect(priceOf("zai.glm-5", at)).toBeNull();
    for (const r of ["eu-west-1", "me-central-1", "us-east-1", "eu-west-2"])
      expect(isPriced("zai.glm-5", at, r), r).toBe(false);
    expect(isPriced("eu.anthropic.claude-sonnet-5-5", at, "eu-north-1")).toBe(false);
    expect(isPriced("eu.anthropic.claude-sonnet-5-5", at)).toBe(false);
  });

  it("costs tokens x price with no geo multiplier on Bedrock", () => {
    // 1,000 in x 1.20 + 500 out x 3.84 = 1,200 + 1,920 micro-US$.
    const r = costMicros(
      "zai.glm-5",
      { inputTokens: 1_000, outputTokens: 500 },
      { provider: "bedrock", geo: "us", at, region: "eu-north-1" },
    );
    expect(r).toEqual({ costMicros: 3_120, priceVersion: "2026-11-12.1", priced: true });
    expect(
      costMicros(
        "zai.glm-5",
        { inputTokens: 1_000, outputTokens: 500 },
        { provider: "bedrock", geo: "us", at },
      ).priced,
    ).toBe(false);
  });
});

describe("price version 2026-11-25.1 (Claude API list checked 2026-11-25)", () => {
  const at = new Date("2026-11-26T00:00:00Z");
  const us = { provider: "anthropic", geo: "us", at };
  const global = { provider: "anthropic", geo: "global", at };

  it("is a new version; the earlier ones stay as they were", () => {
    expect(priceVersionAt(at)).toBe("2026-11-25.1");
    expect(priceVersionAt(new Date("2026-11-24T23:59:59Z"))).toBe("2026-11-12.1");
    expect(
      priceOf("claude-haiku-5-5", new Date("2026-11-24T00:00:00Z"))?.longPrompt,
    ).toBeUndefined();
  });

  it("keeps Opus 5.5 and Sonnet 5.5 at the list (cache reads at 0.05x the input price)", () => {
    expect(priceOf("claude-opus-5-5", at)).toEqual({
      input: 4_000_000,
      output: 20_000_000,
      cacheRead: 200_000,
      cacheWrite: 5_000_000,
    });
    expect(priceOf("claude-sonnet-5-5", at)).toEqual({
      input: 2_000_000,
      output: 10_000_000,
      cacheRead: 100_000,
      cacheWrite: 2_500_000,
    });
    // The Fable models have no price: they cannot run while token pricing is on.
    for (const id of ["claude-fable-5-1", "claude-fable-5-2"]) expect(isPriced(id, at)).toBe(false);
    // GLM-5 on Bedrock and the GPU price carry over.
    expect(isPriced("zai.glm-5", at, "eu-north-1")).toBe(true);
    expect(priceTableAt(at).gpuSecondMicros).toBe(GPU_SECOND_MICROS_L4);
  });

  it("charges Haiku 5.5 the long-prompt price when the whole prompt is over 100,000 tokens", () => {
    // 100,000 prompt tokens: the lower price. 100,000 in x 0.10 + 1,000 out x 0.50 = 10,500 µ$.
    expect(
      costMicros("claude-haiku-5-5", { inputTokens: 100_000, outputTokens: 1_000 }, global)
        .costMicros,
    ).toBe(10_500);
    // 100,001: every token at the higher price. 100,001 x 0.50 + 1,000 x 2.50 = 52,501 µ$ (rounded).
    expect(
      costMicros("claude-haiku-5-5", { inputTokens: 100_001, outputTokens: 1_000 }, global)
        .costMicros,
    ).toBe(52_501);
    // Cache reads and writes count toward the prompt's length, and are priced at the long rates:
    // 10,000 x 0.50 + 80,000 x 0.05 + 20,000 x 0.625 + 0 out = 5,000 + 4,000 + 12,500 µ$, x 1.1.
    expect(
      costMicros(
        "claude-haiku-5-5",
        { inputTokens: 10_000, cacheReadTokens: 80_000, cacheWriteTokens: 20_000, outputTokens: 0 },
        us,
      ).costMicros,
    ).toBe(23_650);
    // Sonnet has no long-prompt price: a 900,000-token prompt is priced like a short one.
    expect(
      costMicros("claude-sonnet-5-5", { inputTokens: 900_000, outputTokens: 0 }, global).costMicros,
    ).toBe(1_800_000);
  });

  it("charges a cached token once, at its cache price (the engine's input count includes the cache)", () => {
    // The AI SDK reports the whole prompt as the input: 1,000 uncached + 8,000 read + 1,000 written.
    const engine = {
      inputTokens: 10_000,
      outputTokens: 500,
      cacheReadTokens: 8_000,
      cacheWriteTokens: 1_000,
    };
    expect(meteredTokens(engine)).toEqual({
      inputTokens: 1_000,
      outputTokens: 500,
      cacheReadTokens: 8_000,
      cacheWriteTokens: 1_000,
      serverToolUses: 0,
    });
    // Sonnet 5.5: 1,000 x 2.00 + 8,000 x 0.10 + 1,000 x 2.50 + 500 x 10.00 = 10,300 µ$.
    expect(costMicros("claude-sonnet-5-5", meteredTokens(engine), global).costMicros).toBe(10_300);
    // A count that does not add up never goes below zero uncached tokens.
    expect(
      meteredTokens({ inputTokens: 100, outputTokens: 0, cacheReadTokens: 500 }).inputTokens,
    ).toBe(0);
    // No cache: unchanged.
    expect(meteredTokens({ inputTokens: 300, outputTokens: 20, serverToolUses: 2 })).toEqual({
      inputTokens: 300,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      serverToolUses: 2,
    });
  });
});

describe("every Bedrock offer is priced per model and Region (AI-D7)", () => {
  it("the table in force prices each allow-listed model in its Region", () => {
    for (const o of BEDROCK_OFFERS)
      expect(isPriced(o.model, new Date(), o.region), `${o.model} @ ${o.region}`).toBe(true);
  });

  it("a Bedrock model has no price outside its Regions", () => {
    for (const r of ["eu-west-1", "eu-central-1", "eu-west-2", "me-central-1"])
      expect(isPriced("zai.glm-5", new Date(), r), r).toBe(false);
    expect(priceOf("zai.glm-5", new Date())).toBeNull();
  });
});

describe("price version 2026-11-27.1 (GLM-5 In-Region in the US, ACA-1383)", () => {
  // Inside 2026-11-27.1's window (2026-11-28.1 starts at midnight on the 28th).
  const at = new Date("2026-11-27T12:00:00Z");

  it("is a new version; the earlier ones stay as they were", () => {
    expect(priceVersionAt(at)).toBe("2026-11-27.1");
    expect(priceVersionAt(new Date("2026-11-26T23:59:59Z"))).toBe("2026-11-25.1");
    expect(isPriced("zai.glm-5", new Date("2026-11-26T00:00:00Z"), "us-east-1")).toBe(false);
  });

  it("prices GLM-5 at US$1.00 in / US$3.20 out per MTok in us-east-1, us-east-2, us-west-2 (AWS Price List)", () => {
    for (const r of ["us-east-1", "us-east-2", "us-west-2"])
      expect(priceOf("zai.glm-5", at, r), r).toEqual({
        input: 1_000_000,
        output: 3_200_000,
        cacheRead: 1_000_000,
        cacheWrite: 1_000_000,
      });
  });

  it("keeps eu-north-1 at US$1.20 / US$3.84 and Claude unchanged", () => {
    expect(priceOf("zai.glm-5", at, "eu-north-1")?.input).toBe(1_200_000);
    expect(priceOf("zai.glm-5", at, "eu-north-1")?.output).toBe(3_840_000);
    expect(priceOf("claude-opus-5-5", at)).toEqual(
      priceOf("claude-opus-5-5", new Date("2026-11-26T00:00:00Z")),
    );
    expect(priceOf("claude-haiku-5-5", at)).toEqual(
      priceOf("claude-haiku-5-5", new Date("2026-11-26T00:00:00Z")),
    );
  });

  it("costs a US call at the US price, with no geo multiplier", () => {
    // 1,000 in x 1.00 + 500 out x 3.20 = 1,000 + 1,600 micro-US$.
    expect(
      costMicros(
        "zai.glm-5",
        { inputTokens: 1_000, outputTokens: 500 },
        { provider: "bedrock", geo: "us", at, region: "us-west-2" },
      ),
    ).toEqual({ costMicros: 2_600, priceVersion: "2026-11-27.1", priced: true });
  });
});

describe("price version 2026-11-28.1 (the model tiers' Bedrock models in eu-north-1, ACA-2616)", () => {
  const at = new Date("2026-11-28T00:00:00Z");
  const per = (input: number, output: number) => ({
    input,
    output,
    cacheRead: input,
    cacheWrite: input,
  });

  it("is a new version; 2026-11-27.1 stays as it was and never priced the new models", () => {
    expect(priceVersionAt(at)).toBe("2026-11-28.1");
    expect(priceVersionAt(new Date("2026-11-27T23:59:59Z"))).toBe("2026-11-27.1");
    for (const id of ["moonshotai.kimi-k2.5", "zai.glm-4.7-flash", "minimax.minimax-m2.5"])
      expect(isPriced(id, new Date("2026-11-27T12:00:00Z"), "eu-north-1"), id).toBe(false);
  });

  it("prices each tier model in Stockholm from the Amazon Bedrock pricing page (USD per MTok)", () => {
    expect(priceOf("moonshotai.kimi-k2.5", at, "eu-north-1")).toEqual(per(720_000, 3_600_000));
    expect(priceOf("zai.glm-5", at, "eu-north-1")).toEqual(per(1_200_000, 3_840_000));
    expect(priceOf("minimax.minimax-m2.5", at, "eu-north-1")).toEqual(per(360_000, 1_440_000));
    expect(priceOf("zai.glm-4.7-flash", at, "eu-north-1")).toEqual(per(80_000, 480_000));
  });

  it("gpt-oss-20b has no confirmed price, so it can never run; the new models have no US price", () => {
    for (const r of ["eu-north-1", "us-east-1", "ap-southeast-2"])
      expect(isPriced("openai.gpt-oss-20b", at, r), r).toBe(false);
    expect(BEDROCK_OFFERS.some((o) => o.model === "openai.gpt-oss-20b")).toBe(false);
    for (const id of ["moonshotai.kimi-k2.5", "zai.glm-4.7-flash", "minimax.minimax-m2.5"]) {
      expect(isPriced(id, at, "us-east-1"), id).toBe(false);
      expect(priceOf(id, at)).toBeNull(); // no price without a Region
    }
  });

  it("costs each model at its own price: 1,000 in + 1,000 out, no geo multiplier", () => {
    const cost = (model: string) =>
      costMicros(
        model,
        { inputTokens: 1_000, outputTokens: 1_000 },
        { provider: "bedrock", geo: "us", at, region: "eu-north-1" },
      );
    // tokens × micro-US$ per MTok / 10^6: 0.72 + 3.60 = 4.32 thousandths of a cent per 1k, etc.
    expect(cost("moonshotai.kimi-k2.5")).toEqual({
      costMicros: 4_320,
      priceVersion: "2026-11-28.1",
      priced: true,
    });
    expect(cost("zai.glm-5").costMicros).toBe(5_040);
    expect(cost("minimax.minimax-m2.5").costMicros).toBe(1_800);
    expect(cost("zai.glm-4.7-flash").costMicros).toBe(560);
    expect(cost("openai.gpt-oss-20b")).toEqual({
      costMicros: 0,
      priceVersion: "2026-11-28.1",
      priced: false,
    });
  });

  it("a million output tokens is 360 / 384 / 144 / 48 credits (1 credit = US$0.01 = 10,000 micros)", () => {
    const credits = (model: string) =>
      costMicros(
        model,
        { inputTokens: 0, outputTokens: 1_000_000 },
        { provider: "bedrock", geo: "us", at, region: "eu-north-1" },
      ).costMicros / 10_000;
    expect(credits("moonshotai.kimi-k2.5")).toBe(360);
    expect(credits("zai.glm-5")).toBe(384);
    expect(credits("minimax.minimax-m2.5")).toBe(144);
    expect(credits("zai.glm-4.7-flash")).toBe(48);
  });
});
