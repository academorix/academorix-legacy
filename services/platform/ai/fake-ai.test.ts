import { afterEach, describe, expect, it } from "vitest";

import { restoreAllFakes } from "../../lib/fakes";
import { engineFor, FAKE_PREFIX } from "./engine";
import { fakeAi } from "./fake-ai";

const request = {
  system: "You draft messages.",
  prompt: "Training moved to 17:00",
  maxOutputTokens: 200,
};

describe("fakeAi", () => {
  afterEach(restoreAllFakes);

  it("records exactly what would have reached the provider and echoes by default", async () => {
    const ai = fakeAi();
    const out = await engineFor("bedrock").generate(request);
    expect(out.text).toBe(`${FAKE_PREFIX}${request.prompt}`);
    ai.assertSent({ method: "generate", arg: { prompt: request.prompt } });
    ai.assertNotSent({ method: "generate", arg: { prompt: "other" } });
    ai.assertSentCount(1);
  });

  it("streams through the fake and records the call", async () => {
    const ai = fakeAi();
    const { deltas } = engineFor("anthropic").stream(request);
    let text = "";
    for await (const d of deltas) text += d;
    expect(text).toBe(`${FAKE_PREFIX}${request.prompt}`);
    ai.assertSent({ method: "stream" });
  });

  it("failNext fails one generation, respondWith scripts the answer", async () => {
    const ai = fakeAi();
    ai.failNext("rate_limited", { method: "generate" });
    await expect(engineFor("bedrock").generate(request)).rejects.toThrow(/rate_limited/);
    ai.respondWith("generate", async () => ({
      text: "scripted",
      usage: { inputTokens: 1, outputTokens: 1 },
    }));
    expect((await engineFor("bedrock").generate(request)).text).toBe("scripted");
  });

  it("restore puts the built-in test engine back", async () => {
    const ai = fakeAi();
    ai.restore();
    expect((await engineFor("bedrock").generate(request)).text).toBe(
      `${FAKE_PREFIX}${request.prompt}`,
    );
    ai.assertNothingSent();
  });
});
