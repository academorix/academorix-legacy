import { describe, expect, it } from "vitest";

import {
  costMicros,
  geoMultiplier,
  isPriced,
  modelNotConfigured,
  PRICE_TABLES,
  priceOf,
  priceTableAt,
  priceVersionAt,
  GPU_SECOND_MICROS_L4,
  gpuCostMicros,
} from "./prices";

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
      ])
        for (const v of Object.values(p)) expect(Number.isInteger(v)).toBe(true);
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
