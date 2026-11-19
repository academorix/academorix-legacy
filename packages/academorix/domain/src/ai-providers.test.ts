import { describe, expect, it } from "vitest";

import {
  AI_FALLBACK_TRIGGERS,
  AI_SWITCH_DEFAULT,
  aiOwnKeyActions,
  aiOwnKeyReady,
  aiSwitchChanges,
  aiSwitchReasonOk,
  validateAiSwitch,
  type AiOwnKeyRow,
  type AiProviderSwitch,
} from "./ai-providers";

const providers = [
  {
    id: "anthropic" as const,
    models: [
      { id: "claude-a", label: "A" },
      { id: "claude-b", label: "B" },
    ],
    regionAllowed: true,
  },
  { id: "bedrock" as const, models: [{ id: "zai.glm-5", label: "GLM-5" }], regionAllowed: true },
];
const base: AiProviderSwitch = {
  primary: { provider: "anthropic", model: "claude-a" },
  fallback: { provider: null, triggers: [...AI_FALLBACK_TRIGGERS] },
  allowed: ["anthropic", "bedrock"],
};

describe("the defaults", () => {
  it("are anthropic as primary, no fallback and only anthropic allowed", () => {
    expect(AI_SWITCH_DEFAULT.primary.provider).toBe("anthropic");
    expect(AI_SWITCH_DEFAULT.fallback.provider).toBeNull();
    expect(AI_SWITCH_DEFAULT.allowed).toEqual(["anthropic"]);
  });

  it("offer no trigger that is a refusal or a safety block", () => {
    expect([...AI_FALLBACK_TRIGGERS]).toEqual(["timeout", "overload", "server_error"]);
  });
});

describe("validateAiSwitch", () => {
  it("accepts a good switch with or without a fallback", () => {
    expect(validateAiSwitch(base, providers)).toEqual([]);
    expect(
      validateAiSwitch(
        { ...base, fallback: { provider: "bedrock", triggers: ["timeout"] } },
        providers,
      ),
    ).toEqual([]);
  });

  it("refuses an empty allowed list and a primary that is not allowed", () => {
    expect(validateAiSwitch({ ...base, allowed: [] }, providers)).toContain("none_allowed");
    expect(validateAiSwitch({ ...base, allowed: ["bedrock"] }, providers)).toContain(
      "primary_not_allowed",
    );
  });

  it("refuses a missing or unknown primary model", () => {
    expect(
      validateAiSwitch({ ...base, primary: { provider: "anthropic", model: " " } }, providers),
    ).toContain("primary_model_missing");
    expect(
      validateAiSwitch({ ...base, primary: { provider: "anthropic", model: "gpt-x" } }, providers),
    ).toContain("primary_model_unknown");
  });

  it("refuses a fallback that is the primary, not allowed, or has no trigger", () => {
    expect(
      validateAiSwitch(
        { ...base, fallback: { provider: "anthropic", triggers: ["timeout"] } },
        providers,
      ),
    ).toContain("fallback_is_primary");
    expect(
      validateAiSwitch(
        {
          ...base,
          allowed: ["anthropic"],
          fallback: { provider: "bedrock", triggers: ["timeout"] },
        },
        providers,
      ),
    ).toContain("fallback_not_allowed");
    expect(
      validateAiSwitch({ ...base, fallback: { provider: "bedrock", triggers: [] } }, providers),
    ).toContain("fallback_needs_trigger");
  });

  it("refuses a provider whose region the exception does not allow, once", () => {
    const noRegion = [providers[0]!, { ...providers[1]!, regionAllowed: false }];
    const out = validateAiSwitch(
      {
        ...base,
        primary: { provider: "bedrock", model: "zai.glm-5" },
        fallback: { provider: "anthropic", triggers: ["timeout"] },
      },
      noRegion,
    );
    expect(out.filter((p) => p === "region_not_allowed")).toHaveLength(1);
  });
});

describe("aiSwitchChanges", () => {
  it("lists nothing when nothing changed, whatever the order of a set", () => {
    expect(aiSwitchChanges(base, { ...base, allowed: ["bedrock", "anthropic"] })).toEqual([]);
  });

  it("lists every change with from and to, in the audit order", () => {
    const after: AiProviderSwitch = {
      primary: { provider: "bedrock", model: "zai.glm-5" },
      fallback: { provider: "anthropic", triggers: ["timeout"] },
      allowed: ["anthropic"],
    };
    expect(aiSwitchChanges(base, after).map((c) => c.kind)).toEqual([
      "primary_provider",
      "primary_model",
      "fallback_provider",
      "fallback_triggers",
      "allowed",
    ]);
  });
});

describe("aiOwnKeyActions", () => {
  const row = (over: Partial<AiOwnKeyRow>): AiOwnKeyRow => ({
    id: "anthropic",
    label: "Anthropic",
    allowedByOps: true,
    ownKey: { set: false, setAt: null, setByName: null },
    status: "not_configured",
    ...over,
  });

  it("offers set when no key is set, and test, replace, remove when one is", () => {
    expect(aiOwnKeyActions(row({}), true)).toEqual(["set"]);
    expect(
      aiOwnKeyActions(
        row({ ownKey: { set: true, setAt: "2026-11-19T00:00:00Z", setByName: "Reem" } }),
        true,
      ),
    ).toEqual(["test", "replace", "remove"]);
  });

  it("offers nothing to a read-only caller or for a provider Ops has not allowed", () => {
    expect(aiOwnKeyActions(row({}), false)).toEqual([]);
    expect(aiOwnKeyActions(row({ allowedByOps: false }), true)).toEqual([]);
  });

  it("never offers to show the key (it is write-only)", () => {
    const all = [true, false].flatMap((set) =>
      aiOwnKeyActions(row({ ownKey: { set, setAt: null, setByName: null } }), true),
    );
    expect(all).not.toContain("show" as never);
  });
});

describe("aiOwnKeyReady", () => {
  it("needs a trimmed key of at least eight characters", () => {
    expect(aiOwnKeyReady("")).toBe(false);
    expect(aiOwnKeyReady("  abc  ")).toBe(false);
    expect(aiOwnKeyReady("sk-1234567")).toBe(true);
  });
});

describe("aiSwitchReasonOk", () => {
  it("needs a trimmed reason of at least ten characters, like every Ops write", () => {
    expect(aiSwitchReasonOk("short")).toBe(false);
    expect(aiSwitchReasonOk("          ")).toBe(false);
    expect(aiSwitchReasonOk("moving the default after the review")).toBe(true);
  });
});
