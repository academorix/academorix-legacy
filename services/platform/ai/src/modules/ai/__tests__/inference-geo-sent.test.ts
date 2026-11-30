import { describe, expect, it } from "vitest";

import { providerEngine } from "../functions/engine.function";

/*
 * The US pin is actually sent (review tests): the Claude API request the SDK builds carries
 * `inference_geo: "us"` on generate and on stream. A fake fetch stands in for the network and
 * keeps the request body; nothing leaves the machine and no key is real.
 */

const okMessage = {
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-5",
  content: [{ type: "text", text: "ok" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
};

function recorder(response: () => Response) {
  const bodies: Record<string, unknown>[] = [];
  const urls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    urls.push(input instanceof Request ? input.url : String(input));
    bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return response();
  }) as typeof fetch;
  return { fetchImpl, bodies, urls };
}

const req = { system: "Be brief.", prompt: "hello", maxOutputTokens: 64 };

describe("inference_geo reaches the Claude API request", () => {
  it("generate sends inference_geo us to api.anthropic.com", async () => {
    const r = recorder(() => Response.json(okMessage));
    const e = providerEngine(
      "anthropic",
      "test-key-not-real",
      "claude-sonnet-5-5",
      "us",
      r.fetchImpl,
    );
    expect((await e.generate(req)).text).toBe("ok");
    expect(r.bodies[0]).toMatchObject({ inference_geo: "us", model: "claude-sonnet-5-5" });
    expect(r.urls[0]).toMatch(/^https:\/\/api\.anthropic\.com\//);
  });

  it("stream sends it too", async () => {
    const r = recorder(() => new Response("upstream down", { status: 500 }));
    const e = providerEngine(
      "anthropic",
      "test-key-not-real",
      "claude-sonnet-5-5",
      "us",
      r.fetchImpl,
    );
    const out = e.stream(req);
    await (async () => {
      for await (const _ of out.deltas) void _;
    })().catch(() => undefined);
    await out.done.catch(() => undefined);
    expect(r.bodies[0]).toMatchObject({ inference_geo: "us", stream: true });
  });

  it("global is sent only when asked for (the operator path behind its assessment flag)", async () => {
    const r = recorder(() => Response.json(okMessage));
    await providerEngine("anthropic", "k", "claude-sonnet-5-5", "global", r.fetchImpl).generate(
      req,
    );
    expect(r.bodies[0]).toMatchObject({ inference_geo: "global" });
  });
});
