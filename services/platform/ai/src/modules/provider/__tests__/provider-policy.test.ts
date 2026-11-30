import { describe, expect, it } from "vitest";

import { BEDROCK_MODEL_ID, FLAG_CATALOGUE } from "@academorix/api";

import {
  BEDROCK_AREAS,
  BEDROCK_MODEL,
  BEDROCK_MODELS,
  BEDROCK_OFFERS,
  BEDROCK_REGION,
  BEDROCK_REGIONS,
  bedrockAreaOf,
  bedrockModelFrom,
  bedrockOffered,
  bedrockOfferRefused,
  bedrockRegionFrom,
} from "../../ai/functions/bedrock-policy.function";
import {
  CAPABILITY_MATRIX,
  NOT_WITH_PROVIDER,
  featureNotes,
  missingFeature,
  parseNeeds,
  supports,
} from "../functions/provider-features.function";
import {
  BEDROCK_NOTICE_FROM,
  byCapabilityFrom,
  capabilityExceptions,
  choiceOf,
  defaultProviderFrom,
  environmentDefaultProvider,
  flagOnFromStore,
  noticeNamesBedrock,
  noticeVersionAtLeast,
  resolveProvider,
  selectableChoices,
  selectableProviders,
} from "../functions/provider-policy.function";

const AI_PROVIDERS = ["bedrock", "anthropic"] as const; // config.ts, without Encore
const off = { bedrockAllowed: false, platformDefault: "bedrock" as const, byCapability: {} };
const on = { bedrockAllowed: true, platformDefault: "anthropic" as const, byCapability: {} };

describe("provider resolution (one pure function)", () => {
  it("Bedrock off (the default): the Claude API, whatever the academy, default or override say", () => {
    for (const stored of ["bedrock", "anthropic", "default", null, undefined, "x"])
      expect(resolveProvider({ stored, ...off }).provider).toBe("anthropic");
    expect(
      resolveProvider({
        stored: "bedrock",
        ...off,
        byCapability: { "coach.brief": "bedrock" },
        capability: "coach.brief",
      }),
    ).toEqual({ provider: "anthropic", source: "bedrock_off" });
  });

  it("Bedrock on: the academy's explicit choice, else the platform default", () => {
    expect(resolveProvider({ stored: "bedrock", ...on })).toEqual({
      provider: "bedrock",
      source: "academy",
    });
    expect(resolveProvider({ stored: "anthropic", ...on, platformDefault: "bedrock" })).toEqual({
      provider: "anthropic",
      source: "academy",
    });
    expect(resolveProvider({ stored: "default", ...on, platformDefault: "bedrock" })).toEqual({
      provider: "bedrock",
      source: "platform",
    });
    expect(resolveProvider({ stored: null, ...on }).provider).toBe("anthropic");
  });

  it("an operator's per-capability override beats the academy and the default", () => {
    const byCapability = {
      "assistant.web": "anthropic" as const,
      "coach.brief": "bedrock" as const,
    };
    expect(
      resolveProvider({ stored: "bedrock", ...on, byCapability, capability: "assistant.web" }),
    ).toEqual({ provider: "anthropic", source: "capability" });
    // An academy on the platform default follows an override either way.
    expect(
      resolveProvider({ stored: "default", ...on, byCapability, capability: "coach.brief" }),
    ).toEqual({ provider: "bedrock", source: "capability" });
    // Another capability falls through to the academy's choice.
    expect(
      resolveProvider({ stored: "anthropic", ...on, byCapability, capability: "assistant.chat" }),
    ).toEqual({ provider: "anthropic", source: "academy" });
  });

  it("an override to Bedrock never replaces an academy's explicit Claude API choice", () => {
    const byCapability = { "coach.brief": "bedrock" as const };
    expect(
      resolveProvider({ stored: "anthropic", ...on, byCapability, capability: "coach.brief" }),
    ).toEqual({ provider: "anthropic", source: "academy" });
  });

  it("lists the capabilities an override moves off the academy's provider (Settings → AI)", () => {
    const byCapability = {
      "assistant.web": "anthropic" as const,
      "coach.brief": "bedrock" as const,
      "video.summary": "bedrock" as const,
    };
    expect(capabilityExceptions({ stored: "default", ...on, byCapability })).toEqual([
      { capability: "coach.brief", provider: "bedrock" },
      { capability: "video.summary", provider: "bedrock" },
    ]);
    expect(capabilityExceptions({ stored: "bedrock", ...on, byCapability })).toEqual([
      { capability: "assistant.web", provider: "anthropic" },
    ]);
    expect(capabilityExceptions({ stored: "anthropic", ...on, byCapability })).toEqual([]);
    expect(capabilityExceptions({ stored: "default", ...off, byCapability })).toEqual([]);
  });

  it('reads the platform default strictly: only an exact "bedrock" is Bedrock', () => {
    expect(defaultProviderFrom("bedrock")).toBe("bedrock");
    expect(defaultProviderFrom(" bedrock ")).toBe("bedrock");
    for (const v of ["", "anthropic", "Bedrock", "aws", null, undefined])
      expect(defaultProviderFrom(v)).toBe("anthropic");
  });

  it("follows the environment while the platform default is unset: production Claude, staging Bedrock", () => {
    for (const env of ["production-gcp", "prod-aws", "production", "local", "test", "", "other"])
      expect(environmentDefaultProvider(env)).toBe("anthropic");
    for (const env of ["staging-gcp", "staging-aws", "staging", "dev", "pr123"])
      expect(environmentDefaultProvider(env)).toBe("bedrock");
    // Production is matched first: a name holding "prod" never defaults to Bedrock.
    expect(environmentDefaultProvider("staging-prod-copy")).toBe("anthropic");
    // Unset follows the environment; an explicit value is Ops' choice; a typo is the Claude API.
    expect(defaultProviderFrom("", "bedrock")).toBe("bedrock");
    expect(defaultProviderFrom(undefined, "bedrock")).toBe("bedrock");
    expect(defaultProviderFrom("anthropic", "bedrock")).toBe("anthropic");
    expect(defaultProviderFrom("bedrock", "anthropic")).toBe("bedrock");
    expect(defaultProviderFrom("aws", "bedrock")).toBe("anthropic");
  });

  it("reads per-capability overrides entry by entry; anything malformed is ignored", () => {
    expect(byCapabilityFrom("")).toEqual({});
    expect(byCapabilityFrom("not json")).toEqual({});
    expect(byCapabilityFrom('["bedrock"]')).toEqual({});
    expect(
      byCapabilityFrom(
        '{"assistant.web":"anthropic","coach.brief":"bedrock","x":"bedrock","video.summary":"openai","Bad Key":"bedrock"}',
      ),
    ).toEqual({ "assistant.web": "anthropic", "coach.brief": "bedrock" });
  });

  it("an academy's stored value as a choice, and what it may save", () => {
    expect(choiceOf("bedrock")).toBe("bedrock");
    expect(choiceOf("anthropic")).toBe("anthropic");
    expect(choiceOf("default")).toBe("default");
    expect(choiceOf(null)).toBe("default");
    expect(selectableChoices(false)).toEqual(["default", "anthropic"]);
    expect(selectableChoices(true)).toEqual(["default", "anthropic", "bedrock"]);
    expect(selectableProviders(AI_PROVIDERS, false)).toEqual(["anthropic"]);
    expect(selectableProviders(AI_PROVIDERS, true)).toEqual(["bedrock", "anthropic"]);
  });
});

describe("Bedrock waits for a notice that names it (ai-consent-texts.md A9, addendum D3)", () => {
  it("the US-only notices never allow Bedrock; the two-provider notice and later ones do", () => {
    expect(BEDROCK_NOTICE_FROM).toBe("2026-11-13.1");
    // Every notice that said only "Anthropic, in the United States".
    for (const v of ["2026-11-11.1", "2026-11-11.3", "2026-11-12.9", "2026-11-13.0"])
      expect(noticeNamesBedrock(v), v).toBe(false);
    for (const v of [
      "2026-11-13.1",
      "2026-11-13.2",
      "2026-11-13.10",
      "2026-12-01.1",
      "2027-01-01.1",
    ])
      expect(noticeNamesBedrock(v), v).toBe(true);
  });

  it("compares the date, then the number (not as text); anything malformed fails closed", () => {
    expect(noticeVersionAtLeast("2026-11-13.10", "2026-11-13.9")).toBe(true);
    expect(noticeVersionAtLeast("2026-11-13.9", "2026-11-13.10")).toBe(false);
    expect(noticeVersionAtLeast("2026-11-14.1", "2026-11-13.9")).toBe(true);
    for (const v of ["", null, undefined, "2026-11-13", "v2026-11-13.1", "2026-11-13.1x", "latest"])
      expect(noticeNamesBedrock(v), String(v)).toBe(false);
    expect(noticeVersionAtLeast("2026-11-13.1", "not a version")).toBe(false);
  });
});

describe("Bedrock runs its allow-list only (AI-D7; today GLM-5 in eu-north-1)", () => {
  it("allows GLM-5 only; empty means GLM-5; anything else is refused (null)", () => {
    expect(BEDROCK_MODEL).toBe("zai.glm-5");
    expect(bedrockModelFrom("")).toBe("zai.glm-5");
    expect(bedrockModelFrom(" zai.glm-5 ")).toBe("zai.glm-5");
    for (const v of [
      "eu.anthropic.claude-sonnet-5-5",
      "anthropic.claude-sonnet-5-5",
      "zai.glm-5.1",
      "zai.glm-4.7",
      "ZAI.GLM-5",
    ])
      expect(bedrockModelFrom(v), v).toBeNull();
  });

  it("defaults to eu-north-1; allows the offered Regions; anything else is refused (null)", () => {
    expect(BEDROCK_REGION).toBe("eu-north-1");
    expect(bedrockRegionFrom("")).toBe("eu-north-1");
    expect(bedrockRegionFrom("eu-north-1")).toBe("eu-north-1");
    for (const v of ["us-east-1", "us-east-2", "us-west-2"])
      expect(bedrockRegionFrom(v), v).toBe(v);
    for (const v of ["eu-west-1", "eu-central-1", "me-central-1", "eu-west-2", "eu-north-2"])
      expect(bedrockRegionFrom(v), v).toBeNull();
  });
});

describe("the Bedrock allow-list (AI-D7, ACA-1383)", () => {
  it("every offer is in an EU, US or UAE Region; the default is an offer", () => {
    for (const o of BEDROCK_OFFERS) {
      const area = bedrockAreaOf(o.region);
      expect(area, o.region).not.toBeNull();
      expect(BEDROCK_AREAS).toContain(area);
    }
    expect(bedrockOffered(BEDROCK_MODEL, BEDROCK_REGION)).toBe(true);
  });

  it("the Region setting accepts exactly the Regions holding an offer", () => {
    expect([...BEDROCK_REGIONS].sort()).toEqual(
      [...new Set(BEDROCK_OFFERS.map((o) => o.region))].sort(),
    );
    // A known Region with no offer is refused, not silently replaced.
    expect(bedrockAreaOf("me-central-1")).toBe("uae");
    expect(bedrockRegionFrom("me-central-1")).toBe(
      BEDROCK_REGIONS.includes("me-central-1") ? "me-central-1" : null,
    );
    expect(bedrockAreaOf("ap-south-1")).toBeNull();
  });

  it("a model runs only in a Region that offers it", () => {
    expect(bedrockOffered("zai.glm-5", "eu-north-1")).toBe(true);
    expect(bedrockOffered("zai.glm-5", "us-west-2")).toBe(true);
    expect(bedrockOffered("zai.glm-5", "eu-west-1")).toBe(false);
    expect(bedrockOffered("zai.glm-5.1", "eu-north-1")).toBe(false);
    expect(bedrockOfferRefused("zai.glm-5", "eu-west-1")).toContain("eu-north-1");
    expect(bedrockOfferRefused("nope", "us-east-1")).toContain("no Region");
  });

  it("the flags' formats are derived from the same list (one source)", () => {
    const region = FLAG_CATALOGUE["ai.bedrock.region"].format;
    expect(region?.kind === "enum" ? [...region.values].sort() : null).toEqual(
      [...BEDROCK_REGIONS].sort(),
    );
    const pattern = new RegExp(BEDROCK_MODEL_ID);
    for (const m of BEDROCK_MODELS) expect(pattern.test(m), m).toBe(true);
    for (const v of ["zai.glm-5.1", "xx.zai.glm-5", "zaixglm-5", "ZAI.GLM-5"])
      expect(pattern.test(v), v).toBe(false);
  });
});

describe("the capability matrix", () => {
  it("web search and prompt caching are the Claude API's only; vision is on both", () => {
    for (const f of ["webSearch", "promptCaching", "inferenceGeo"] as const) {
      expect(supports("anthropic", f), f).toBe(true);
      expect(supports("bedrock", f), f).toBe(false);
    }
    // Bedrock reads images on its vision tier only (Kimi K2.5, Idris r2).
    expect(supports("anthropic", "vision")).toBe(true);
    expect(supports("bedrock", "vision")).toBe(true);
  });

  it("text, tools and streaming work on both (so video Q&A and summaries do)", () => {
    for (const f of ["text", "tools", "streaming"] as const)
      for (const p of ["anthropic", "bedrock"] as const)
        expect(supports(p, f), `${p} ${f}`).toBe(true);
  });

  it("a required feature the provider lacks is named, with a clear message", () => {
    expect(missingFeature("bedrock", ["webSearch"])).toBe("webSearch");
    expect(missingFeature("bedrock", ["vision"])).toBeNull();
    expect(missingFeature("anthropic", ["webSearch", "vision"])).toBeNull();
    expect(missingFeature("bedrock", [])).toBeNull();
    expect(NOT_WITH_PROVIDER.webSearch).toBe("Web search is not available with this AI provider");
    expect(NOT_WITH_PROVIDER.vision).toMatch(/not available with this AI provider/);
  });

  it("parses a product's needs strictly", () => {
    expect(parseNeeds(undefined)).toEqual([]);
    expect(parseNeeds(["vision", "vision"])).toEqual(["vision"]);
    expect(() => parseNeeds(["promptCaching"])).toThrow();
    expect(() => parseNeeds("vision")).toThrow();
  });

  it("settings notes come from the matrix", () => {
    expect(featureNotes("bedrock")).toEqual({
      webSearch: false,
      vision: true,
      promptCaching: false,
      inferenceGeo: false,
    });
    expect(Object.keys(CAPABILITY_MATRIX).sort()).toEqual(["anthropic", "bedrock"]);
  });
});

describe("operator flags fail closed (review F2)", () => {
  it("is on only when the flag store answered on", () => {
    expect(flagOnFromStore({ on: true, source: "store" })).toBe(true);
    expect(flagOnFromStore({ on: false, source: "store" })).toBe(false);
    // The store could not be read: a catalogue default (on for ai.engine in development) is not trusted.
    expect(flagOnFromStore({ on: true, source: "defaults" })).toBe(false);
    expect(flagOnFromStore({ on: true })).toBe(false);
  });
});
