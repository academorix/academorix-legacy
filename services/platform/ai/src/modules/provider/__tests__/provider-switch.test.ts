import { describe, expect, it } from "vitest";

import {
  BEDROCK_REGION,
  BEDROCK_REGIONS,
  MODEL_TIER_DEFAULT,
  bedrockOffered,
} from "../../ai/functions/bedrock-policy.function";
import { BEDROCK_NOTICE_FROM } from "../functions/provider-policy.function";
import {
  BEDROCK_PLATFORM_ONLY,
  bedrockLayerRefusal,
  byCapabilityText,
  SWITCH_KEYS,
  switchChanges,
  switchFromOverrides,
  switchOf,
  switchOnlyWrite,
  switchProblems,
  switchRefusal,
  switchVersion,
  switchWrites,
  tierOutOfRegion,
  tierWriteRefusal,
  type OpsProviderSwitch,
  type SwitchInput,
  type TierModels,
} from "../functions/provider-switch.function";

/*
 * ACA-1386: the Ops provider switch's rules, pure. Bedrock can't be switched on while the AI notice
 * does not name it; the Region must be on the ACA-1383 allow-list and offer every model tier's
 * model (ACA-2616); the writes come in a safe order; the audit diff carries ids and enums only.
 */

const OFF: OpsProviderSwitch = {
  bedrock: false,
  platformDefault: null,
  byCapability: {},
  bedrockRegion: null,
};
/** The tiers' defaults (Kimi K2.5, GLM-5, GLM-4.7 Flash), all offered in eu-north-1. */
const TIERS: TierModels = { ...MODEL_TIER_DEFAULT };
const OLD_NOTICE = "2026-11-11.1"; // names the Claude API (US) only
const NOTICE = BEDROCK_NOTICE_FROM; // the first that names Amazon Bedrock

describe("the stored switch", () => {
  it("reads as off with nothing overridden: Bedrock stays off by default", () => {
    expect(switchFromOverrides([])).toEqual(OFF);
  });

  it("reads the global overrides; anything that is not a clear value is no override", () => {
    expect(
      switchFromOverrides([
        { key: "ai.provider.bedrock", value: true },
        { key: "ai.provider.default", value: "bedrock" },
        { key: "ai.provider.byCapability", value: '{"assistant.web":"anthropic","x":"gpt"}' },
        { key: "ai.model.main", value: "zai.glm-5" },
        { key: "ai.bedrock.region", value: "" },
        { key: "ai.engine", value: true },
      ]),
    ).toEqual({
      bedrock: true,
      platformDefault: "bedrock",
      byCapability: { "assistant.web": "anthropic" },
      bedrockRegion: null,
    });
    // An override of "true" as text, or a typo in the default, is not on.
    expect(
      switchFromOverrides([
        { key: "ai.provider.bedrock", value: "true" },
        { key: "ai.provider.default", value: "Bedrock" },
      ]),
    ).toEqual(OFF);
  });

  it("reads Bedrock from the environment's default when it has no boolean override (always on in staging and production)", () => {
    expect(switchFromOverrides([], true)).toEqual({ ...OFF, bedrock: true });
    expect(switchFromOverrides([{ key: "ai.provider.bedrock", value: "true" }], true).bedrock).toBe(
      true,
    );
    expect(switchFromOverrides([{ key: "ai.provider.bedrock", value: false }], true).bedrock).toBe(
      false,
    );
  });

  it("an academy or user override of Bedrock is refused in plain words; the global one is not", () => {
    expect(bedrockLayerRefusal("ai.provider.bedrock", "tenant")).toBe(BEDROCK_PLATFORM_ONLY);
    expect(bedrockLayerRefusal("ai.provider.bedrock", "user")).toBe(BEDROCK_PLATFORM_ONLY);
    expect(bedrockLayerRefusal("ai.provider.bedrock", "global")).toBeNull();
    expect(bedrockLayerRefusal("ai.engine", "tenant")).toBeNull();
    expect(BEDROCK_PLATFORM_ONLY).toMatch(/always on in staging and production/);
  });

  it("the generic flag door switches Bedrock off (explicit false) only; removing the override is the switch's", () => {
    expect(switchOnlyWrite("ai.provider.bedrock", false)).toBe(false);
    expect(switchOnlyWrite("ai.provider.bedrock", null)).toBe(true);
    expect(switchOnlyWrite("ai.provider.bedrock", true)).toBe(true);
  });

  it("has a version that changes with any value and not with key order", () => {
    const a: OpsProviderSwitch = { ...OFF, byCapability: { "a.b": "anthropic", "c.d": "bedrock" } };
    const b: OpsProviderSwitch = { ...OFF, byCapability: { "c.d": "bedrock", "a.b": "anthropic" } };
    expect(switchVersion(a)).toBe(switchVersion(b));
    expect(switchVersion(a)).not.toBe(switchVersion(OFF));
    expect(switchVersion({ ...OFF, bedrock: true })).not.toBe(switchVersion(OFF));
    expect(switchVersion(OFF)).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("switching Bedrock on needs the AI notice to name it", () => {
  it("is refused while the notice names the Claude API only", () => {
    expect(switchProblems({ ...OFF, bedrock: true }, OLD_NOTICE, TIERS)).toEqual([
      "bedrock_notice_first",
    ]);
    expect(switchProblems({ ...OFF, bedrock: true }, null, TIERS)).toEqual([
      "bedrock_notice_first",
    ]);
    expect(switchProblems({ ...OFF, bedrock: true }, "garbled", TIERS)).toEqual([
      "bedrock_notice_first",
    ]);
    expect(switchRefusal("bedrock_notice_first", OFF, TIERS).code).toBe("ai_bedrock_notice_first");
  });

  it("is allowed once the notice names Bedrock", () => {
    expect(switchProblems({ ...OFF, bedrock: true }, NOTICE, TIERS)).toEqual([]);
    expect(switchProblems({ ...OFF, bedrock: true }, "2027-01-01.1", TIERS)).toEqual([]);
  });

  it("never stops the rest of the switch while Bedrock stays off", () => {
    const rest: OpsProviderSwitch = {
      ...OFF,
      platformDefault: "bedrock",
      byCapability: { "assistant.web": "anthropic" },
    };
    expect(switchProblems(rest, OLD_NOTICE, TIERS)).toEqual([]);
  });
});

describe("the ACA-1383 allow-list and the model tiers (ACA-2616)", () => {
  it("refuses a Region that is not on it, whether Bedrock is on or not", () => {
    for (const bedrock of [false, true]) {
      // A Region we know of but where nothing is offered is refused too.
      expect(
        switchProblems({ ...OFF, bedrock, bedrockRegion: "me-central-1" }, NOTICE, TIERS),
      ).toEqual(["region_refused"]);
      expect(
        switchProblems({ ...OFF, bedrock, bedrockRegion: "ap-south-1" }, NOTICE, TIERS),
      ).toEqual(["region_refused"]);
    }
    expect(
      switchRefusal("region_refused", { ...OFF, bedrockRegion: "us-east-9" }, TIERS),
    ).toMatchObject({ code: "ai_bedrock_region_refused" });
  });

  it("allows the default Region, and refuses one that does not offer every tier's model", () => {
    expect(switchProblems(OFF, NOTICE, TIERS)).toEqual([]);
    expect(switchProblems({ ...OFF, bedrockRegion: BEDROCK_REGION }, NOTICE, TIERS)).toEqual([]);
    for (const region of BEDROCK_REGIONS) {
      const all = Object.values(TIERS).every((m) => m !== null && bedrockOffered(m, region));
      const p = switchProblems({ ...OFF, bedrockRegion: region }, NOTICE, TIERS);
      expect(p, region).toEqual(all ? [] : ["tier_not_in_region"]);
    }
    // The US Regions offer GLM-5 only: Kimi (deep) and GLM-4.7 Flash (fast) are not there.
    expect(tierOutOfRegion(TIERS, "us-east-1")).toBe("deep");
    expect(
      tierOutOfRegion(
        {
          deep: "zai.glm-5",
          main: "zai.glm-5",
          fast: "zai.glm-4.7-flash",
          vision: "moonshotai.kimi-k2.5",
        },
        "us-east-1",
      ),
    ).toBe("fast");
    expect(tierOutOfRegion(TIERS, "eu-north-1")).toBeNull();
    // A tier whose stored value is refused (null) holds every Region change.
    expect(tierOutOfRegion({ ...TIERS, main: null }, "eu-north-1")).toBe("main");
    const r = switchRefusal("tier_not_in_region", { ...OFF, bedrockRegion: "us-east-1" }, TIERS);
    expect(r.code).toBe("ai_bedrock_model_not_in_region");
    expect(r.message).toMatch(
      /^the deep tier: Bedrock model moonshotai\.kimi-k2\.5 is not offered in us-east-1/,
    );
  });
});

describe("a tier flag through the Ops flag door (Ops → Flags → AI model tiers)", () => {
  it("allows a tier's own models offered in the Region, and its default (removing the override)", () => {
    expect(tierWriteRefusal("ai.model.main", "minimax.minimax-m2.5", "eu-north-1")).toBeNull();
    expect(tierWriteRefusal("ai.model.deep", "zai.glm-5", "")).toBeNull();
    expect(tierWriteRefusal("ai.model.fast", null, "eu-north-1")).toBeNull();
    // GLM-5 is offered in the US: the main tier may stay on it there.
    expect(tierWriteRefusal("ai.model.main", "zai.glm-5", "us-east-1")).toBeNull();
  });

  it("refuses a model off the tier's list, or one not offered (so not priced) in the Region", () => {
    expect(tierWriteRefusal("ai.model.fast", "zai.glm-5", "eu-north-1")).toMatchObject({
      code: "ai_bedrock_model_refused",
    });
    // gpt-oss-20b is on the fast list but has no offer anywhere until it is priced.
    expect(tierWriteRefusal("ai.model.fast", "openai.gpt-oss-20b", "eu-north-1")).toEqual({
      code: "ai_bedrock_model_not_in_region",
      message:
        "the fast tier: Bedrock model openai.gpt-oss-20b is not offered in eu-north-1: it runs in no Region only",
    });
    expect(tierWriteRefusal("ai.model.deep", "moonshotai.kimi-k2.5", "us-west-2")).toMatchObject({
      code: "ai_bedrock_model_not_in_region",
    });
  });

  it("leaves every other key, and a non-text value, to config's own checks", () => {
    expect(tierWriteRefusal("ai.engine", false, "eu-north-1")).toBeNull();
    expect(tierWriteRefusal("ai.anthropic.model", "x", "eu-north-1")).toBeNull();
    expect(tierWriteRefusal("ai.model.main", 5, "eu-north-1")).toBeNull();
  });
});

describe("the other values", () => {
  it("refuses a malformed per-capability map or too many entries", () => {
    const bad = (byCapability: Record<string, string>) => {
      const s: SwitchInput = { ...OFF, byCapability };
      return switchProblems(s, NOTICE, TIERS);
    };
    expect(bad({ "Assistant.Web": "anthropic" })).toEqual(["capability_invalid"]);
    expect(bad({ "assistant.web": "gpt" })).toEqual(["capability_invalid"]);
    const many = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [`cap.n${i}`, "anthropic"]),
    );
    expect(bad(many)).toEqual(["capability_invalid"]);
    expect(bad({ "assistant.web": "bedrock", "coach.brief": "anthropic" })).toEqual([]);
  });

  it("refuses a platform default that is not a provider", () => {
    const s: SwitchInput = { ...OFF, platformDefault: "openai" };
    expect(switchProblems(s, NOTICE, TIERS)).toEqual(["default_invalid"]);
  });

  it("trims a write body: an empty Region means the default", () => {
    expect(switchOf({ ...OFF, bedrockRegion: " eu-north-1 " })).toEqual({
      ...OFF,
      bedrockRegion: "eu-north-1",
    });
    expect(switchOf({ ...OFF, bedrockRegion: "  " })).toEqual(OFF);
  });
});

describe("the writes and the audit diff", () => {
  it("writes only what changes", () => {
    expect(switchWrites(OFF, OFF)).toEqual([]);
    expect(switchWrites(OFF, { ...OFF, platformDefault: "anthropic" })).toEqual([
      { key: "ai.provider.default", value: "anthropic" },
    ]);
    // Back to "no override".
    expect(switchWrites({ ...OFF, bedrockRegion: "eu-north-1" }, OFF)).toEqual([
      { key: "ai.bedrock.region", value: null },
    ]);
    expect(
      switchWrites(OFF, { ...OFF, byCapability: { "z.z": "anthropic", "a.a": "bedrock" } }),
    ).toEqual([{ key: "ai.provider.byCapability", value: '{"a.a":"bedrock","z.z":"anthropic"}' }]);
  });

  it("switches Bedrock on LAST and off FIRST", () => {
    const on: OpsProviderSwitch = {
      bedrock: true,
      platformDefault: "bedrock",
      byCapability: { "assistant.web": "anthropic" },
      bedrockRegion: BEDROCK_REGION,
    };
    const up = switchWrites(OFF, on).map((w) => w.key);
    expect(up.at(-1)).toBe("ai.provider.bedrock");
    expect(up).toHaveLength(4);
    const down = switchWrites(on, OFF);
    expect(down[0]).toEqual({ key: "ai.provider.bedrock", value: false });
    expect(down).toHaveLength(4);
    // The tier flags are never the switch's (they are set on Ops → Flags).
    expect(SWITCH_KEYS.some((k) => k.startsWith("ai.model."))).toBe(false);
  });

  it("audits ids and enums only, one line per changed flag", () => {
    const next: OpsProviderSwitch = {
      ...OFF,
      platformDefault: "bedrock",
      byCapability: { "assistant.web": "anthropic" },
    };
    const changes = switchChanges(OFF, next);
    expect(changes).toEqual([
      { field: "ai.provider.default", before: null, after: "bedrock" },
      {
        field: "ai.provider.byCapability",
        before: null,
        after: '{"assistant.web":"anthropic"}',
      },
    ]);
    for (const c of changes) expect(SWITCH_KEYS).toContain(c.field);
    expect(byCapabilityText({})).toBe("");
  });
});
