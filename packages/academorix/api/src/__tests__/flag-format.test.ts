import { describe, expect, it } from "vitest";

import {
  FLAG_CATALOGUE,
  flagValueProblem,
  isPlainPublicHostname,
  type FlagDefinition,
} from "../flags";

/* Text flags that are really values: every one declares its shape, and the shape is enforced. */

const def = (key: keyof typeof FLAG_CATALOGUE): FlagDefinition => FLAG_CATALOGUE[key];

describe("flagValueProblem", () => {
  it("every text flag declares a format that its own defaults fit", () => {
    const text = Object.entries(FLAG_CATALOGUE as Record<string, FlagDefinition>).filter(
      ([, d]) => d.type === "string",
    );
    expect(text.length).toBeGreaterThan(0);
    for (const [key, d] of text) {
      expect(d.format, key).toBeDefined();
      for (const v of Object.values(d.default)) expect(flagValueProblem(d, v), key).toBeNull();
    }
  });

  it("ignores flags without a format, removals and non-text values", () => {
    expect(flagValueProblem(def("earlyAccess"), true)).toBeNull();
    expect(flagValueProblem(def("ai.anthropic.model"), null)).toBeNull();
    expect(flagValueProblem(def("ai.anthropic.model"), 5)).toBeNull();
  });

  it("model ids: the provider's own shape only", () => {
    const a = def("ai.anthropic.model");
    expect(flagValueProblem(a, "claude-opus-5-5")).toBeNull();
    for (const bad of [
      "gpt-4o",
      "claude",
      "Claude-Sonnet-5",
      "claude-sonnet 5",
      "claude-" + "a".repeat(200),
    ])
      expect(flagValueProblem(a, bad), bad).not.toBeNull();
    // Each Bedrock tier takes its own allow-list only (bedrock-offers.ts MODEL_TIER_ALLOW), or
    // empty (= the tier's default); a model of another tier is refused at the door.
    const deep = def("ai.model.deep");
    const main = def("ai.model.main");
    const fast = def("ai.model.fast");
    const vision = def("ai.model.vision");
    for (const ok of ["moonshotai.kimi-k2.5", "zai.glm-5", ""])
      expect(flagValueProblem(deep, ok), ok).toBeNull();
    for (const ok of ["zai.glm-5", "minimax.minimax-m2.5", "moonshotai.kimi-k2.5", ""])
      expect(flagValueProblem(main, ok), ok).toBeNull();
    // MiniMax M2.5 is on the fast list too (ACA-2616 r3: the fast tier's fallback).
    for (const ok of ["zai.glm-4.7-flash", "minimax.minimax-m2.5", "openai.gpt-oss-20b", ""])
      expect(flagValueProblem(fast, ok), ok).toBeNull();
    // The vision tier takes Kimi K2.5 only (the one allow-listed model that reads images).
    for (const ok of ["moonshotai.kimi-k2.5", ""])
      expect(flagValueProblem(vision, ok), ok).toBeNull();
    for (const bad of [
      "zai.glm-5",
      "minimax.minimax-m2.5",
      "zai.glm-4.7-flash",
      "openai.gpt-oss-20b",
    ])
      expect(flagValueProblem(vision, bad), bad).not.toBeNull();
    for (const bad of [
      "eu.anthropic.claude-sonnet-5-5",
      "anthropic.claude-3-haiku-20240307-v1:0",
      "claude-sonnet-5-5",
      "zai.glm-5.1",
      "openai.gpt-oss-20b-1:0",
    ])
      for (const d of [deep, main, fast, vision])
        expect(flagValueProblem(d, bad), bad).not.toBeNull();
    expect(flagValueProblem(deep, "zai.glm-4.7-flash")).not.toBeNull();
    expect(flagValueProblem(main, "openai.gpt-oss-20b")).not.toBeNull();
    expect(flagValueProblem(fast, "zai.glm-5")).not.toBeNull();
    // A small model may be unset.
    expect(flagValueProblem(def("ai.anthropic.smallModel"), "")).toBeNull();
  });

  it("the other AI and video text flags read as the code reads them", () => {
    const region = def("ai.bedrock.region");
    expect(flagValueProblem(region, "eu-north-1")).toBeNull();
    // The offered Regions (bedrock-offers.ts, ACA-1383) pass; a Region with no offer is refused.
    for (const ok of ["us-east-1", "us-east-2", "us-west-2"])
      expect(flagValueProblem(region, ok), ok).toBeNull();
    for (const bad of ["eu-west-1", "eu-central-1", "me-central-1", "us-east-3", "EU-NORTH-1"])
      expect(flagValueProblem(region, bad), bad).not.toBeNull();
    // Empty reads as the default on the server, so it is accepted (and as "remove the override").
    expect(flagValueProblem(region, "")).toBeNull();
    expect(flagValueProblem(def("ai.anthropic.model"), "")).toBeNull();
    expect(flagValueProblem(def("ai.capabilities.off"), "Studio")).toMatch(/canonical form/);
    const provider = def("ai.provider.default");
    for (const ok of ["anthropic", "bedrock"]) expect(flagValueProblem(provider, ok)).toBeNull();
    expect(flagValueProblem(provider, "openai")).not.toBeNull();
    const runner = def("video.analysis.runner");
    for (const ok of ["fake", "rfdetr", "batch", "cloudrun"])
      expect(flagValueProblem(runner, ok)).toBeNull();
    expect(flagValueProblem(runner, "gpu")).not.toBeNull();
    for (const key of [
      "video.highlights.runner",
      "video.skills.runner",
      "video.trialDay.runner",
    ] as const) {
      for (const ok of ["fake", "cloudrun"]) expect(flagValueProblem(def(key), ok)).toBeNull();
      expect(flagValueProblem(def(key), "rfdetr")).not.toBeNull();
    }
    const storage = def("video.storage.provider");
    // "gcs" is the Doha bucket (ADR 0073); anything else is refused.
    for (const ok of ["fake", "gcs", "s3"]) expect(flagValueProblem(storage, ok)).toBeNull();
    for (const bad of ["GCS", "gcs-europe", "azure"])
      expect(flagValueProblem(storage, bad)).not.toBeNull();

    const by = def("ai.provider.byCapability");
    expect(flagValueProblem(by, "")).toBeNull();
    expect(
      flagValueProblem(by, '{"assistant.web":"anthropic","coach.brief":"bedrock"}'),
    ).toBeNull();
    for (const bad of [
      "{",
      "[]",
      '"bedrock"',
      '{"assistant.web":"openai"}',
      '{"Assistant":"bedrock"}',
      '{"assistant.web":1}',
    ])
      expect(flagValueProblem(by, bad), bad).not.toBeNull();

    const off = def("ai.capabilities.off");
    expect(flagValueProblem(off, "")).toBeNull();
    expect(flagValueProblem(off, "studio,assistant.web")).toBeNull();
    for (const bad of ["Studio", "studio, coach", "studio,studio", "studio,,coach", "a b"])
      expect(flagValueProblem(off, bad), bad).not.toBeNull();
  });

  it("the token cap is a whole number inside its bounds", () => {
    const d = def("ai.agent.turnTokenCap");
    for (const ok of ["1000", "60000", "1000000"]) expect(flagValueProblem(d, ok), ok).toBeNull();
    for (const bad of ["999", "1000001", "60k", "6e4", "-1", "1.5", "", " 60000"])
      expect(flagValueProblem(d, bad), bad).not.toBeNull();
  });

  it("the inference location is one of two words", () => {
    const d = def("ai.anthropic.inferenceGeo");
    expect(flagValueProblem(d, "us")).toBeNull();
    expect(flagValueProblem(d, "global")).toBeNull();
    expect(flagValueProblem(d, "eu")).toMatch(/us, global/);
  });

  it("a domain list is plain public hostnames, unique, at most twenty", () => {
    const d = def("ai.webSearch.allowedDomains");
    for (const ok of ["", "fifa.com", "fifa.com, theifab.com", "a.b.example.org,uefa.com"])
      expect(flagValueProblem(d, ok), ok).toBeNull();
    for (const bad of [
      "https://fifa.com",
      "fifa.com/laws",
      "fifa.com:443",
      "localhost",
      "127.0.0.1",
      "fifa",
      "FIFA.com",
      "fifa.com,",
      "fifa.com, fifa.com",
      "printer.local",
    ])
      expect(flagValueProblem(d, bad), bad).not.toBeNull();
    const many = Array.from({ length: 21 }, (_, i) => `site${i}.example.com`).join(",");
    expect(flagValueProblem(d, many)).toMatch(/at most 20/);
  });

  it("isPlainPublicHostname", () => {
    expect(isPlainPublicHostname("www.theifab.com")).toBe(true);
    for (const bad of ["", "x", "a..b", "-a.com", "a.com-", "a_b.com", "1.2.3.4", "a.test"])
      expect(isPlainPublicHostname(bad), bad).toBe(false);
  });
});
