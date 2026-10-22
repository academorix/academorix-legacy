import { afterEach, describe, expect, it } from "vitest";

import { engineFor, FAKE_PREFIX } from "./engine";
import { fakeAi } from "./fake-ai";

/* Row 14.25 (provider-fakes brief, step 2): the AI fake behind `engineFor()`. */

const req = (prompt: string) => ({ system: "Be brief.", prompt, maxOutputTokens: 100 });

describe("fakeAi", () => {
  let llm: ReturnType<typeof fakeAi>;
  afterEach(() => llm.restore());

  it("records requests and scripts a provider failure once", async () => {
    llm = fakeAi();
    llm.failNext(503, { prompt: "week" });
    const engine = engineFor("bedrock");
    await expect(engine.generate(req("Summarise the week"))).rejects.toMatchObject({
      statusCode: 503,
    });
    const ok = await engine.generate(req("Summarise the week"));
    expect(ok.text).toBe(`${FAKE_PREFIX}Summarise the week`);
    llm.assertSent({ prompt: "week", system: "brief" });
    llm.assertNotSent({ tool: "plan_session" });
    llm.assertSentCount(1);
  });

  it("fails a stream from its deltas, like the real SDK", async () => {
    llm = fakeAi();
    llm.failNext(429);
    const out = engineFor("anthropic").stream(req("hello"));
    await expect(
      (async () => {
        for await (const _ of out.deltas) void _;
      })(),
    ).rejects.toMatchObject({ statusCode: 429 });
    llm.assertNothingSent();
  });

  it("restores the default engine", async () => {
    llm = fakeAi();
    llm.restore();
    expect((await engineFor("bedrock").generate(req("x"))).text).toBe(`${FAKE_PREFIX}x`);
    llm.assertNothingSent();
  });
});
