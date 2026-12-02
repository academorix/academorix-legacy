import { describe, expect, it } from "vitest";

import {
  AI_FALLBACK_TRIGGERS,
  AI_SWITCH_DEFAULT,
  aiModelChoices,
  aiModelSelectable,
  aiOwnKeyActions,
  aiOwnKeyReady,
  aiSwitchChanges,
  aiSwitchReasonOk,
  validateAiSwitch,
  type AiModelOption,
  type AiOwnKeyRow,
  type AiProviderSwitch,
} from "../ai-providers";

const model = (id: string, over: Partial<AiModelOption> = {}): AiModelOption => ({
  id,
  label: id,
  state: "available",
  reason: null,
  reasonText: null,
  regions: ["eu-north-1"],
  provider: "bedrock",
  region: "eu-north-1",
  otherRegions: [],
  price: { inputPer1k: "0.0012", outputPer1k: "0.00384", readAt: "2026-11-12" },
  notes: [],
  checkedAt: "2026-11-19T00:00:00Z",
  ...over,
});

const providers = [
  { id: "anthropic", models: [model("claude-a"), model("claude-b")], regionAllowed: true },
  { id: "bedrock", models: [model("zai.glm-5")], regionAllowed: true },
];
const base: AiProviderSwitch = {
  primary: { provider: "anthropic", model: "claude-a" },
  fallback: { provider: null, model: null, triggers: [...AI_FALLBACK_TRIGGERS] },
  allowed: ["anthropic", "bedrock"],
};
const withFallback = (over: Partial<AiProviderSwitch["fallback"]> = {}): AiProviderSwitch => ({
  ...base,
  fallback: { provider: "bedrock", model: "zai.glm-5", triggers: ["timeout"], ...over },
});

describe("the defaults", () => {
  it("are anthropic as primary, no fallback and only anthropic allowed", () => {
    expect(AI_SWITCH_DEFAULT.primary.provider).toBe("anthropic");
    expect(AI_SWITCH_DEFAULT.fallback.provider).toBeNull();
    expect(AI_SWITCH_DEFAULT.fallback.model).toBeNull();
    expect(AI_SWITCH_DEFAULT.allowed).toEqual(["anthropic"]);
  });

  it("offer no trigger that is a refusal or a safety block", () => {
    expect([...AI_FALLBACK_TRIGGERS]).toEqual(["timeout", "overload", "server_error"]);
  });
});

describe("the model rows carry what Ops needs to choose (lead, 19 Nov)", () => {
  it("a not-yet model names the allowed regions where it is offered", () => {
    const m = model("zai.glm-5", {
      state: "not_yet",
      reason: "not_offered_in_region",
      reasonText: "Not offered in eu-west-1; offered in us-east-1, us-west-2, eu-north-1.",
      otherRegions: ["us-east-1", "us-west-2", "eu-north-1"],
    });
    expect(aiModelSelectable(m)).toBe(false);
    expect(m.otherRegions).toEqual(["us-east-1", "us-west-2", "eu-north-1"]);
  });

  it("the price is decimal text from the catalogue with the date it was read, and may be absent", () => {
    expect(model("x").price).toEqual({
      inputPer1k: "0.0012",
      outputPer1k: "0.00384",
      readAt: "2026-11-12",
    });
    expect(model("x", { price: null }).price).toBeNull();
  });

  it("a provider not named in the addendum is a note, not a block", () => {
    const m = model("zai.glm-5", { notes: ["not_named_in_addendum"] });
    expect(aiModelSelectable(m)).toBe(true);
  });
});

describe("the model dropdown (owner, 19 Nov)", () => {
  const list = [
    model("old", { state: "retired" }),
    model("later", {
      state: "not_yet",
      reason: "access_not_granted",
      reasonText: "Access to this model is not granted yet.",
    }),
    model("now-a"),
    model("region", {
      state: "not_yet",
      reason: "not_offered_in_region",
      reasonText: "Offered only outside the allowed regions.",
    }),
    model("now-b"),
  ];

  it("only an available model is selectable", () => {
    expect(aiModelSelectable(model("x"))).toBe(true);
    expect(
      aiModelSelectable(
        model("x", {
          state: "not_yet",
          reason: "key_not_set",
          reasonText: "The addendum does not name this provider yet.",
        }),
      ),
    ).toBe(false);
    expect(aiModelSelectable(model("x", { state: "retired" }))).toBe(false);
  });

  it("hides retired models and lists available ones first, the not-yet ones after, in order", () => {
    expect(aiModelChoices(list).map((m) => m.id)).toEqual(["now-a", "now-b", "later", "region"]);
  });

  it("keeps the reason of a not-yet model for the greyed entry", () => {
    const greyed = aiModelChoices(list).filter((m) => !aiModelSelectable(m));
    expect(greyed.map((m) => m.reason)).toEqual(["access_not_granted", "not_offered_in_region"]);
  });
});

describe("validateAiSwitch", () => {
  it("accepts a good switch with or without a fallback", () => {
    expect(validateAiSwitch(base, providers)).toEqual([]);
    expect(validateAiSwitch(withFallback(), providers)).toEqual([]);
  });

  it("refuses an empty allowed list and a primary that is not allowed", () => {
    expect(validateAiSwitch({ ...base, allowed: [] }, providers)).toContain("none_allowed");
    expect(validateAiSwitch({ ...base, allowed: ["bedrock"] }, providers)).toContain(
      "primary_not_allowed",
    );
  });

  it("refuses a missing, unknown or unavailable primary model", () => {
    const set = (m: string) => ({ ...base, primary: { provider: "anthropic", model: m } });
    expect(validateAiSwitch(set(" "), providers)).toContain("primary_model_missing");
    expect(validateAiSwitch(set("gpt-x"), providers)).toContain("primary_model_unknown");
    const later = [
      {
        ...providers[0]!,
        models: [
          model("claude-a", {
            state: "not_yet",
            reason: "not_offered_in_region",
            reasonText: "Offered only outside the allowed regions.",
          }),
        ],
      },
      providers[1]!,
    ];
    expect(validateAiSwitch(base, later)).toContain("primary_model_unavailable");
  });

  it("refuses a fallback that is the primary, not allowed, or has no trigger", () => {
    expect(
      validateAiSwitch(withFallback({ provider: "anthropic", model: "claude-b" }), providers),
    ).toContain("fallback_is_primary");
    expect(validateAiSwitch({ ...withFallback(), allowed: ["anthropic"] }, providers)).toContain(
      "fallback_not_allowed",
    );
    expect(validateAiSwitch(withFallback({ triggers: [] }), providers)).toContain(
      "fallback_needs_trigger",
    );
  });

  it("refuses a fallback without a model, with an unknown one, or with one not available yet", () => {
    expect(validateAiSwitch(withFallback({ model: null }), providers)).toContain(
      "fallback_model_missing",
    );
    expect(validateAiSwitch(withFallback({ model: "nope" }), providers)).toContain(
      "fallback_model_unknown",
    );
    const later = [
      providers[0]!,
      {
        ...providers[1]!,
        models: [
          model("zai.glm-5", {
            state: "not_yet",
            reason: "access_not_granted",
            reasonText: "Access to this model is not granted yet.",
          }),
        ],
      },
    ];
    expect(validateAiSwitch(withFallback(), later)).toContain("fallback_model_unavailable");
  });

  it("refuses a provider whose region the exception does not allow, once", () => {
    const noRegion = [providers[0]!, { ...providers[1]!, regionAllowed: false }];
    const out = validateAiSwitch(
      {
        ...base,
        primary: { provider: "bedrock", model: "zai.glm-5" },
        fallback: { provider: "anthropic", model: "claude-a", triggers: ["timeout"] },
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
      fallback: { provider: "anthropic", model: "claude-b", triggers: ["timeout"] },
      allowed: ["anthropic"],
    };
    expect(aiSwitchChanges(base, after).map((c) => c.kind)).toEqual([
      "primary_provider",
      "primary_model",
      "fallback_provider",
      "fallback_model",
      "fallback_triggers",
      "allowed",
    ]);
  });

  it("notes a fallback model change on its own", () => {
    expect(aiSwitchChanges(withFallback(), withFallback({ model: "other" }))).toEqual([
      { kind: "fallback_model", from: "zai.glm-5", to: "other" },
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
    models: [model("claude-a")],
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
