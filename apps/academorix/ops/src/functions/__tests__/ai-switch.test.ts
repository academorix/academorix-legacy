import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { AiModelOption, AiProviderSwitch, AiProviderSwitchView } from "@academorix/domain";

import {
  changesOf,
  confirmNotes,
  draftOf,
  firstSelectableModel,
  modelLabel,
  modelOptions,
  problemsOf,
  removedProviders,
  withAllowed,
  withFallbackProvider,
  withPrimaryProvider,
  writeBody,
} from "../ai-switch.function.ts";

const model = (id: string, over: Partial<AiModelOption> = {}): AiModelOption => ({
  id,
  label: `Model ${id}`,
  state: "available",
  reason: null,
  reasonText: null,
  provider: "p",
  region: "r1",
  regions: ["r1"],
  otherRegions: [],
  price: null,
  notes: [],
  checkedAt: null,
  ...over,
});
const row = (id: string, models: AiModelOption[]) => ({
  id,
  label: `Provider ${id}`,
  models,
  region: "r1",
  regionAllowed: true,
  health: { status: "ready" as const, checkedAt: null, message: null },
});
const view: AiProviderSwitchView = {
  version: "v1",
  canEdit: true,
  primary: { provider: "a", model: "a1" },
  fallback: { provider: null, model: null, triggers: ["timeout", "overload", "server_error"] },
  allowed: ["a", "b"],
  providers: [
    row("a", [model("a1"), model("a2")]),
    row("b", [
      model("b0", {
        state: "not_yet",
        reason: "access_not_granted",
        reasonText: "Access to this model is not granted yet.",
      }),
      model("b1"),
    ]),
  ],
  catalogueCheckedAt: null,
  dailyRecheck: true,
  history: [],
};

test("the draft is a copy: editing it never touches the view", () => {
  const d = draftOf(view);
  d.allowed.push("c");
  d.fallback.triggers.pop();
  assert.deepEqual(view.allowed, ["a", "b"]);
  assert.equal(view.fallback.triggers.length, 3);
});

test("a new primary provider takes that provider's first available model, never the old one", () => {
  const d = withPrimaryProvider(draftOf(view), "b", view);
  assert.deepEqual(d.primary, { provider: "b", model: "b1" });
  assert.equal(withPrimaryProvider(d, "b", view), d);
  assert.equal(firstSelectableModel(undefined), "");
});

test("a fallback provider gets its first available model; none clears it", () => {
  const d = withFallbackProvider(draftOf(view), "b", view);
  assert.deepEqual([d.fallback.provider, d.fallback.model], ["b", "b1"]);
  const none = withFallbackProvider(d, null, view);
  assert.deepEqual([none.fallback.provider, none.fallback.model], [null, null]);
});

test("the dropdown lists available models first and greys the rest with the server's reason", () => {
  const opts = modelOptions(view.providers[1]);
  assert.deepEqual(
    opts.map((o) => [o.id, o.disabled, o.note]),
    [
      ["b1", false, null],
      ["b0", true, "Access to this model is not granted yet."],
    ],
  );
});

test("allowing keeps the view's order and never drops an id this build does not list", () => {
  const d = { ...draftOf(view), allowed: ["b", "x"] };
  assert.deepEqual(withAllowed(d, "a", true, view).allowed, ["a", "b", "x"]);
  assert.deepEqual(withAllowed(d, "b", false, view).allowed, ["x"]);
});

test("a switch that names an unavailable model or an unallowed provider has problems", () => {
  const d: AiProviderSwitch = withPrimaryProvider(draftOf(view), "b", view);
  assert.deepEqual(problemsOf(d, view), []);
  const bad = { ...d, primary: { provider: "b", model: "b0" } };
  assert.ok(problemsOf(bad, view).includes("primary_model_unavailable"));
  assert.ok(problemsOf(withAllowed(d, "b", false, view), view).includes("primary_not_allowed"));
});

test("a change of primary provider asks for the new-conversation and academy sentences", () => {
  const d = withPrimaryProvider(draftOf(view), "b", view);
  const changes = changesOf(view, d);
  assert.deepEqual(confirmNotes(changes), [
    "primary_applies_to_new",
    "primary_provider_moves_defaults",
  ]);
  const onlyModel = changesOf(view, { ...draftOf(view), primary: { provider: "a", model: "a2" } });
  assert.deepEqual(confirmNotes(onlyModel), ["primary_applies_to_new"]);
});

test("shrinking the allowed list names what was removed", () => {
  const d = withAllowed(draftOf(view), "b", false, view);
  const changes = changesOf(view, d);
  assert.deepEqual(confirmNotes(changes), ["allowed_shrinks"]);
  assert.deepEqual(removedProviders(changes), ["b"]);
  assert.deepEqual(confirmNotes(changesOf(view, draftOf(view))), []);
  assert.deepEqual(removedProviders([]), []);
});

test("labels fall back to the id, and a model is found in any provider when none is named", () => {
  assert.equal(modelLabel(view, null, "b1"), "Model b1");
  assert.equal(modelLabel(view, "a", "b1"), "b1");
  assert.equal(modelLabel(view, null, ""), "");
});

test("the write carries the opaque version, the trimmed reason, and the draft", () => {
  const d = withPrimaryProvider(draftOf(view), "b", view);
  assert.deepEqual(writeBody(view, d, "  moving the default  "), {
    version: "v1",
    reason: "moving the default",
    primary: { provider: "b", model: "b1" },
    fallback: view.fallback,
    allowed: ["a", "b"],
  });
});

test("no screen file names Gemini or Google: the provider list is the server's", () => {
  for (const f of [
    "../ai-switch.function.ts",
    "../../constants/ai-switch-strings.constant.ts",
    "../../components/ai-provider-switch/ai-provider-switch.tsx",
  ]) {
    const source = readFileSync(new URL(f, import.meta.url), "utf8").toLowerCase();
    assert.ok(!source.includes("gemini") && !source.includes("google"), f);
  }
});
