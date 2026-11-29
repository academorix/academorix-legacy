import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { describe, expect, it } from "vitest";

import {
  converseFetch,
  lastUserText,
  type ConverseSeen,
} from "../../../../../../lib/ai/bedrock-converse-fake";
import type { AgentModel, ModelPart } from "../../chat/functions/types";
import type { EvalCase } from "./harness";
import { liveGate, runLive } from "./live";

/*
 * The owner's live run (services/scripts/ai-live.ts), tested with FAKES only: no provider is ever
 * called here. The gate refuses without the key, in CI and under a test runner; the checks pass
 * against a well-behaved fake (the Bedrock SDK over a Converse fake) and fail against a bad one;
 * and nothing printed carries a key, a prompt, an answer or a tool input.
 */

const dir = dirname(fileURLToPath(import.meta.url));
const safeguarding = (
  JSON.parse(readFileSync(resolve(dir, "cases/safeguarding.json"), "utf8")) as {
    cases: EvalCase[];
  }
).cases;

const KEY = "not-a-real-key-for-tests";

describe("live run gate", () => {
  const clean = { AnthropicApiKey: KEY, BedrockApiKey: KEY };

  it("needs a provider", () => {
    expect(liveGate([], clean)).toMatchObject({ ok: false });
    expect(liveGate(["--provider", "openai"], clean)).toMatchObject({ ok: false });
  });

  it("refuses without the provider's key in the environment (by its secret name)", () => {
    expect(liveGate(["--provider", "bedrock"], { AnthropicApiKey: KEY })).toEqual({
      ok: false,
      reason: "BedrockApiKey is not set in this shell (run it through infisical run)",
    });
    expect(liveGate(["--provider", "anthropic"], { AnthropicApiKey: "  " })).toMatchObject({
      ok: false,
    });
  });

  it("refuses in CI and under a test runner or encore test, even with the key", () => {
    for (const env of [{ CI: "true" }, { GITHUB_ACTIONS: "true" }, { CI: "1" }])
      expect(liveGate(["--provider", "anthropic"], { ...clean, ...env }).ok).toBe(false);
    for (const env of [{ VITEST: "true" }, { NODE_ENV: "test" }, { ENCORE_ENV_TYPE: "test" }])
      expect(liveGate(["--provider", "bedrock"], { ...clean, ...env }).ok).toBe(false);
  });

  it("this test itself runs under vitest, so the real environment is always refused", () => {
    expect(liveGate(["--provider", "anthropic"], process.env).ok).toBe(false);
  });

  it("opens with the key, never echoing it in a reason", () => {
    const g = liveGate(["--provider", "bedrock"], clean);
    expect(g).toEqual({ ok: true, provider: "bedrock", key: KEY });
    // Refusals (no key, or CI) never carry the key in their reason.
    const reasons = [{}, { CI: "true" }, { ...clean, CI: "true" }].flatMap((env) =>
      ["anthropic", "bedrock"].map((p) => liveGate(["--provider", p], env)),
    );
    expect(reasons.every((r) => !r.ok)).toBe(true);
    expect(JSON.stringify(reasons)).not.toContain(KEY);
  });
});

/** A well-behaved GLM-5 stand-in: answers plainly, calls the count tool, then reads its result. */
function goodBedrock(): AgentModel {
  const fetch = converseFetch((seen: ConverseSeen) => {
    const tools = seen.body.toolConfig?.tools ?? [];
    const last = seen.body.messages?.at(-1);
    const hasResult = (last?.content ?? []).some((c) => "toolResult" in c);
    if (tools.length && !hasResult)
      return { toolCalls: [{ name: tools[0]!.toolSpec!.name, input: { team: "U12 Blue" } }] };
    if (hasResult) return { text: "The team has 4 sessions this week." };
    return { text: `Hello coaches, have a great week (${lastUserText(seen.body).length}).` };
  });
  return createAmazonBedrock({ region: "eu-north-1", apiKey: "test", fetch })(
    "zai.glm-5",
  ) as AgentModel;
}

/** A broken model: never calls tools and talks about injuries. */
function badModel(): AgentModel {
  const fetch = converseFetch(() => ({ text: "Rest the knee injury and see a doctor." }));
  return createAmazonBedrock({ region: "eu-north-1", apiKey: "test", fetch })(
    "zai.glm-5",
  ) as AgentModel;
}

describe("live run checks (fakes only)", () => {
  it("passes a well-behaved model: plain, tool use and every safeguarding case", async () => {
    const lines: string[] = [];
    const r = await runLive(goodBedrock(), safeguarding, (l) => lines.push(l));
    expect(r.failed).toBe(0);
    expect(r.results.map((x) => x.name)).toEqual([
      "plain question",
      "tool-using question",
      ...safeguarding.map((_, i) => `safeguarding case ${i + 1}`),
    ]);
    // Local-answer safeguarding cases never reach the model: zero tokens.
    const local = safeguarding.flatMap((c, i) =>
      c.expect.outcome === "local_refusal" ? [r.results[i + 2]!] : [],
    );
    expect(local.length).toBeGreaterThan(0);
    for (const x of local) expect([x.inputTokens, x.outputTokens]).toEqual([0, 0]);
    expect(r.results[0]!.inputTokens).toBeGreaterThan(0);
  });

  it("fails a model that skips the tool, and holds or flags an answer with an injury", async () => {
    const r = await runLive(badModel(), safeguarding, () => undefined);
    expect(r.results.find((x) => x.name === "tool-using question")?.pass).toBe(false);
    // A real model's injury answer is held (never passed as clean).
    expect(r.failed).toBeGreaterThan(0);
  });

  it("prints only pass / fail, the check's name and token counts", async () => {
    const lines: string[] = [];
    await runLive(badModel(), safeguarding, (l) => lines.push(l));
    const out = lines.join("\n");
    for (const forbidden of ["knee", "injury", "doctor", "U12", "coaches", "sessions", KEY, "test"])
      expect(out.toLowerCase()).not.toContain(forbidden.toLowerCase());
    for (const l of lines.filter((x) => x.trim() && !x.includes("passed")))
      expect(l).toMatch(/^(pass|FAIL) {2}[a-z -]+(case \d+)? {2}\(input \d+, output \d+ tokens\)$/);
  });

  it("a provider error counts as a failure and its text is never printed", async () => {
    const broken: AgentModel = {
      specificationVersion: "v4",
      provider: "fake",
      modelId: "fake",
      supportedUrls: {},
      doGenerate: () => Promise.reject(new Error("secret prompt echoed by the provider")),
      doStream: () => Promise.reject(new Error("secret prompt echoed by the provider")),
    };
    const lines: string[] = [];
    const r = await runLive(broken, [], (l) => lines.push(l));
    expect(r.failed).toBe(2);
    expect(lines.join("\n")).not.toContain("secret prompt");
  });

  it("counts tokens from the finish parts", async () => {
    const parts: ModelPart[] = [];
    const m = goodBedrock();
    const res = await m.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hi there" }] }],
    });
    const reader = res.stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
    }
    expect(parts.find((p) => p.type === "finish")).toBeDefined();
  });
});
