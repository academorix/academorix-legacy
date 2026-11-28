import { describe, expect, it } from "vitest";

import {
  BEDROCK_MODEL,
  BEDROCK_MODELS,
  BEDROCK_REGION,
  BEDROCK_REGIONS,
  bedrockOffered,
} from "./bedrock-policy";
import { BEDROCK_NOTICE_FROM } from "./provider-policy";
import {
  byCapabilityText,
  SWITCH_KEYS,
  switchChanges,
  switchFromOverrides,
  switchOf,
  switchProblems,
  switchRefusal,
  switchVersion,
  switchWrites,
  type OpsProviderSwitch,
  type SwitchInput,
} from "./provider-switch";

/*
 * ACA-1386: the Ops provider switch's rules, pure. Bedrock can't be switched on while the AI notice
 * does not name it; the model and Region must be on the ACA-1383 allow-list; the writes come in a
 * safe order; the audit diff carries ids and enums only.
 */

const OFF: OpsProviderSwitch = {
  bedrock: false,
  platformDefault: null,
  byCapability: {},
  bedrockModel: null,
  bedrockRegion: null,
};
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
        { key: "ai.bedrock.model", value: " zai.glm-5 " },
        { key: "ai.bedrock.region", value: "" },
        { key: "ai.engine", value: true },
      ]),
    ).toEqual({
      bedrock: true,
      platformDefault: "bedrock",
      byCapability: { "assistant.web": "anthropic" },
      bedrockModel: "zai.glm-5",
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
    expect(switchProblems({ ...OFF, bedrock: true }, OLD_NOTICE)).toEqual(["bedrock_notice_first"]);
    expect(switchProblems({ ...OFF, bedrock: true }, null)).toEqual(["bedrock_notice_first"]);
    expect(switchProblems({ ...OFF, bedrock: true }, "garbled")).toEqual(["bedrock_notice_first"]);
    expect(switchRefusal("bedrock_notice_first", OFF).code).toBe("ai_bedrock_notice_first");
  });

  it("is allowed once the notice names Bedrock", () => {
    expect(switchProblems({ ...OFF, bedrock: true }, NOTICE)).toEqual([]);
    expect(switchProblems({ ...OFF, bedrock: true }, "2027-01-01.1")).toEqual([]);
  });

  it("never stops the rest of the switch while Bedrock stays off", () => {
    const rest: OpsProviderSwitch = {
      ...OFF,
      platformDefault: "bedrock",
      byCapability: { "assistant.web": "anthropic" },
    };
    expect(switchProblems(rest, OLD_NOTICE)).toEqual([]);
  });
});

describe("the ACA-1383 allow-list", () => {
  it("refuses a model or a Region that is not on it, whether Bedrock is on or not", () => {
    for (const bedrock of [false, true]) {
      expect(
        switchProblems({ ...OFF, bedrock, bedrockModel: "anthropic.claude-x" }, NOTICE),
      ).toEqual(["model_refused"]);
      // A Region we know of but where nothing is offered is refused too.
      expect(switchProblems({ ...OFF, bedrock, bedrockRegion: "me-central-1" }, NOTICE)).toEqual([
        "region_refused",
      ]);
      expect(switchProblems({ ...OFF, bedrock, bedrockRegion: "ap-south-1" }, NOTICE)).toEqual([
        "region_refused",
      ]);
    }
    expect(switchRefusal("model_refused", { ...OFF, bedrockModel: "x.y" })).toMatchObject({
      code: "ai_bedrock_model_refused",
    });
    expect(switchRefusal("region_refused", { ...OFF, bedrockRegion: "us-east-9" })).toMatchObject({
      code: "ai_bedrock_region_refused",
    });
  });

  it("allows the defaults (empty) and every offer, and refuses a model outside its Regions", () => {
    expect(switchProblems(OFF, NOTICE)).toEqual([]);
    expect(
      switchProblems(
        { ...OFF, bedrockModel: BEDROCK_MODEL, bedrockRegion: BEDROCK_REGION },
        NOTICE,
      ),
    ).toEqual([]);
    for (const model of BEDROCK_MODELS)
      for (const region of BEDROCK_REGIONS) {
        const p = switchProblems({ ...OFF, bedrockModel: model, bedrockRegion: region }, NOTICE);
        expect(p).toEqual(bedrockOffered(model, region) ? [] : ["model_not_in_region"]);
      }
    expect(switchRefusal("model_not_in_region", OFF).code).toBe("ai_bedrock_model_not_in_region");
  });
});

describe("the other values", () => {
  it("refuses a malformed per-capability map or too many entries", () => {
    const bad = (byCapability: Record<string, string>) => {
      const s: SwitchInput = { ...OFF, byCapability };
      return switchProblems(s, NOTICE);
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
    expect(switchProblems(s, NOTICE)).toEqual(["default_invalid"]);
  });

  it("trims a write body: an empty model or Region means the default", () => {
    expect(switchOf({ ...OFF, bedrockModel: "  ", bedrockRegion: " eu-north-1 " })).toEqual({
      ...OFF,
      bedrockRegion: "eu-north-1",
    });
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
      bedrockModel: BEDROCK_MODEL,
      bedrockRegion: BEDROCK_REGION,
    };
    const up = switchWrites(OFF, on).map((w) => w.key);
    expect(up.at(-1)).toBe("ai.provider.bedrock");
    expect(up).toHaveLength(5);
    const down = switchWrites(on, OFF);
    expect(down[0]).toEqual({ key: "ai.provider.bedrock", value: false });
    expect(down).toHaveLength(5);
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
