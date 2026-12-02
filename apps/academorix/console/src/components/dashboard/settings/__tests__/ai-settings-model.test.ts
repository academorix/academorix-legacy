import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readAiSettings } from "../ai-settings-model";

const full = {
  enabled: true,
  noticeOutdated: false,
  canManage: true,
  videoOutsideUs: { on: true, wordingVersion: "2026-11-27.1", wordingOutdated: false },
  provider: "anthropic",
  providerChoice: "default",
  capabilityProviders: [{ capability: "video.match-summary", provider: "bedrock" }],
  defaultProvider: "anthropic",
  canChooseProvider: true,
  choices: ["default", "anthropic", "bedrock"],
  monthlyCap: 500,
  providers: [
    {
      id: "anthropic",
      configured: true,
      secretName: "AnthropicApiKey",
      model: "claude-sonnet-5-5",
      region: null,
      features: { webSearch: true, vision: true, promptCaching: true, inferenceGeo: true },
      modelStatus: "callable",
    },
  ],
  usage: {
    since: "2026-11-01T00:00:00Z",
    calls: 12,
    inputTokens: 1000,
    outputTokens: 400,
    byCapability: [{ capability: "assistant.ask", calls: 12 }],
  },
};

const ok = (raw: unknown) => {
  const r = readAiSettings(raw);
  assert.equal(r.kind, "ok");
  return r.kind === "ok" ? r.settings : assert.fail("not readable");
};

describe("readAiSettings", () => {
  it("keeps a complete answer as it is", () => {
    assert.deepEqual(ok(full), full);
  });

  it("calls an answer without the switch unreadable, never a crash", () => {
    for (const raw of [undefined, null, "oops", 7, [], {}, { enabled: "yes" }, { providers: [] }])
      assert.deepEqual(readAiSettings(raw), { kind: "unreadable" });
  });

  it("reads an older answer that only has the switch, with the most cautious values", () => {
    assert.deepEqual(ok({ enabled: false }), {
      enabled: false,
      noticeOutdated: false,
      canManage: false,
      videoOutsideUs: { on: false, wordingVersion: "", wordingOutdated: false },
      provider: null,
      providerChoice: null,
      capabilityProviders: [],
      defaultProvider: null,
      canChooseProvider: false,
      choices: [],
      monthlyCap: null,
      providers: [],
      usage: null,
    });
  });

  it("never grants canManage unless the server said true", () => {
    for (const canManage of [undefined, null, "true", 1, "yes"])
      assert.equal(ok({ ...full, canManage }).canManage, false);
  });

  it("fills a provider that lacks the newer fields and drops one without an id", () => {
    const s = ok({
      ...full,
      providers: [
        { id: "bedrock", configured: true },
        { configured: true, model: "x" },
        "junk",
        null,
        { id: "anthropic", features: null, modelStatus: "something_new" },
      ],
    });
    assert.deepEqual(s.providers, [
      {
        id: "bedrock",
        configured: true,
        secretName: "",
        model: "",
        region: null,
        features: { webSearch: false, vision: false, promptCaching: false, inferenceGeo: false },
        modelStatus: "unknown",
      },
      {
        id: "anthropic",
        configured: false,
        secretName: "",
        model: "",
        region: null,
        features: { webSearch: false, vision: false, promptCaching: false, inferenceGeo: false },
        modelStatus: "unknown",
      },
    ]);
  });

  it("turns lists of the wrong type into empty lists and bad entries into nothing", () => {
    const s = ok({
      ...full,
      capabilityProviders: "none",
      choices: { a: 1 },
      providers: undefined,
    });
    assert.deepEqual(s.capabilityProviders, []);
    assert.deepEqual(s.choices, []);
    assert.deepEqual(s.providers, []);
    const t = ok({
      ...full,
      capabilityProviders: [{ capability: "a" }, { capability: "b", provider: "bedrock" }],
      choices: ["default", 3, null, "bedrock"],
    });
    assert.deepEqual(t.capabilityProviders, [{ capability: "b", provider: "bedrock" }]);
    assert.deepEqual(t.choices, ["default", "bedrock"]);
  });

  it("reads usage only when it has a call count, and a missing breakdown as empty", () => {
    assert.equal(ok({ ...full, usage: {} }).usage, null);
    assert.equal(ok({ ...full, usage: "x" }).usage, null);
    assert.deepEqual(ok({ ...full, usage: { calls: 3 } }).usage, {
      since: "",
      calls: 3,
      inputTokens: 0,
      outputTokens: 0,
      byCapability: [],
    });
  });

  it("reads match video AI outside the US as off unless the server said on (ACA-2499)", () => {
    for (const videoOutsideUs of [undefined, null, "on", [], { on: "true" }, { on: 1 }])
      assert.deepEqual(ok({ ...full, videoOutsideUs }).videoOutsideUs, {
        on: false,
        wordingVersion: "",
        wordingOutdated: false,
      });
    assert.deepEqual(
      ok({ ...full, videoOutsideUs: { on: false, wordingVersion: "v2", wordingOutdated: true } })
        .videoOutsideUs,
      { on: false, wordingVersion: "v2", wordingOutdated: true },
    );
    assert.equal(
      ok({ ...full, videoOutsideUs: { on: true, wordingVersion: 7 } }).videoOutsideUs
        .wordingVersion,
      "",
    );
  });

  it("treats a monthly limit that is not a number as no limit", () => {
    assert.equal(ok({ ...full, monthlyCap: "500" }).monthlyCap, null);
    assert.equal(ok({ ...full, monthlyCap: 0 }).monthlyCap, 0);
  });
});
