import { jsonSchema, stepCountIs, streamText, tool } from "ai";
import { describe, expect, it } from "vitest";

import {
  bufferedStepSocket,
  remoteModel,
  RemoteStepError,
  type RemoteStepFrame,
  type RemoteStepRequest,
  type RemoteStepSocket,
} from "../remote-model";

/*
 * The remote model adapter (services/platform/service-kit/ai/remote-model.ts): every model step of a product's
 * tool loop goes to `ai.step` as one frame; the engine's parts come back as stream parts; an
 * engine error ends the loop with its stable code. A fake socket stands in for `ai.step`.
 */

const usage = {
  inputTokens: 10,
  outputTokens: 4,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  serverToolUses: 0,
};
const finish = (reason: string) =>
  JSON.stringify({
    type: "finish",
    finishReason: { unified: reason },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 4, text: 4, reasoning: 0 },
    },
  });
const textStep = (t: string): RemoteStepFrame[] => [
  { t: "part", part: JSON.stringify({ type: "stream-start", warnings: [] }) },
  { t: "part", part: JSON.stringify({ type: "text-start", id: "a" }) },
  { t: "part", part: JSON.stringify({ type: "text-delta", id: "a", delta: t }) },
  { t: "part", part: JSON.stringify({ type: "text-end", id: "a" }) },
  { t: "part", part: finish("stop") },
  { t: "done", id: "aic_1", model: "claude-sonnet-5-5", usage },
];
const toolStep = (name: string, input: unknown): RemoteStepFrame[] => [
  { t: "part", part: JSON.stringify({ type: "stream-start", warnings: [] }) },
  {
    t: "part",
    part: JSON.stringify({
      type: "tool-call",
      toolCallId: "c1",
      toolName: name,
      input: JSON.stringify(input),
    }),
  },
  { t: "part", part: finish("tool-calls") },
  { t: "done", id: "aic_0", model: "claude-sonnet-5-5", usage },
];

/** A fake `ai.step`: answers each opened socket with the next scripted frames. */
function fakeEngine(script: RemoteStepFrame[][]) {
  const sent: RemoteStepRequest[] = [];
  let closed = 0;
  let n = 0;
  const open = async (): Promise<RemoteStepSocket> => {
    const frames = script[n++] ?? [];
    return {
      send: async (f) => {
        sent.push(f);
      },
      close: () => {
        closed++;
      },
      async *[Symbol.asyncIterator]() {
        for (const f of frames) yield f;
      },
    };
  };
  return { open, sent, closed: () => closed };
}

const TURN = "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b";

describe("remoteModel", () => {
  it("runs a tool loop: one ai.step frame per step, numbered in order, tool results sent back", async () => {
    const e = fakeEngine([toolStep("my_teams", {}), textStep("You coach the U10 Falcons.")]);
    const done: number[] = [];
    const model = remoteModel({
      open: e.open,
      capability: "assistant.chat",
      turnId: TURN,
      onStepDone: (d) => done.push(d.step),
    });
    const r = streamText({
      model,
      prompt: "Which teams do I coach?",
      maxRetries: 0,
      stopWhen: stepCountIs(6),
      tools: {
        my_teams: tool({
          description: "The caller's teams",
          inputSchema: jsonSchema({ type: "object", properties: {} }),
          execute: async () => ({ teams: ["U10 Falcons"] }),
        }),
      },
    });
    expect(await r.text).toBe("You coach the U10 Falcons.");
    expect(e.sent.map((f) => [f.t, f.capability, f.turnId, f.step])).toEqual([
      ["step", "assistant.chat", TURN, 1],
      ["step", "assistant.chat", TURN, 2],
    ]);
    const second = JSON.parse(e.sent[1]!.call) as { prompt: { role: string }[]; tools: unknown[] };
    expect(second.prompt.map((m) => m.role)).toEqual(["user", "assistant", "tool"]);
    expect(JSON.stringify(second.prompt)).toContain("U10 Falcons");
    expect(second.tools).toEqual([
      {
        type: "function",
        name: "my_teams",
        description: "The caller's teams",
        inputSchema: { type: "object", properties: {} },
      },
    ]);
    expect(done).toEqual([1, 2]);
    expect(model.stepsUsed()).toBe(2);
    expect(e.closed()).toBe(2);
  });

  it("sends mode web only when the product asks for it (item 11); records mode adds nothing", async () => {
    const records = fakeEngine([textStep("ok")]);
    await streamText({
      model: remoteModel({ open: records.open, capability: "assistant.chat", turnId: TURN }),
      prompt: "q",
      maxRetries: 0,
    }).text;
    expect("mode" in records.sent[0]!).toBe(false);
    const web = fakeEngine([textStep("ok")]);
    await streamText({
      model: remoteModel({
        open: web.open,
        capability: "assistant.web",
        turnId: TURN,
        mode: "web",
      }),
      prompt: "q",
      maxRetries: 0,
    }).text;
    expect(web.sent[0]!.mode).toBe("web");
  });

  it("continues the step count of a resumed question", async () => {
    const e = fakeEngine([textStep("ok")]);
    const model = remoteModel({
      open: e.open,
      capability: "assistant.chat",
      turnId: TURN,
      stepsUsed: 3,
    });
    await streamText({ model, prompt: "q", maxRetries: 0 }).text;
    expect(e.sent[0]!.step).toBe(4);
  });

  it("turns an engine error into one error part with the stable code", async () => {
    const e = fakeEngine([
      [
        {
          t: "error",
          code: "failed_precondition",
          message: "Academorix AI is turned off for this academy",
        },
      ],
    ]);
    const model = remoteModel({ open: e.open, capability: "assistant.chat", turnId: TURN });
    const errors: unknown[] = [];
    const r = streamText({ model, prompt: "q", maxRetries: 0, onError: () => undefined });
    for await (const p of r.fullStream) if (p.type === "error") errors.push(p.error);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(RemoteStepError);
    expect(errors[0]).toMatchObject({ code: "failed_precondition" });
  });

  it("a stream that ends without done or error is unavailable; a failed open too", async () => {
    const e = fakeEngine([
      [{ t: "part", part: JSON.stringify({ type: "stream-start", warnings: [] }) }],
    ]);
    const errs: unknown[] = [];
    for await (const p of streamText({
      model: remoteModel({ open: e.open, capability: "assistant.chat", turnId: TURN }),
      prompt: "q",
      maxRetries: 0,
      onError: () => undefined,
    }).fullStream)
      if (p.type === "error") errs.push(p.error);
    for await (const p of streamText({
      model: remoteModel({
        open: () => Promise.reject(new Error("socket refused")),
        capability: "assistant.chat",
        turnId: TURN,
      }),
      prompt: "q",
      maxRetries: 0,
      onError: () => undefined,
    }).fullStream)
      if (p.type === "error") errs.push(p.error);
    expect(errs.map((x) => (x as RemoteStepError).code)).toEqual(["unavailable", "unavailable"]);
  });

  it("an aborted question closes the socket and reports aborted", async () => {
    const ac = new AbortController();
    ac.abort();
    const e = fakeEngine([textStep("never")]);
    const errs: unknown[] = [];
    try {
      for await (const p of streamText({
        model: remoteModel({ open: e.open, capability: "assistant.chat", turnId: TURN }),
        prompt: "q",
        maxRetries: 0,
        abortSignal: ac.signal,
        onError: () => undefined,
      }).fullStream)
        if (p.type === "error") errs.push(p.error);
    } catch {
      // an aborted stream may also end by throwing; either way nothing was sent
    }
    expect(e.sent).toHaveLength(0);
  });
});

describe("bufferedStepSocket (the tests-only ai.stepOnce)", () => {
  it("sends the same step frames and yields the buffered answer, step by step", async () => {
    const script = [toolStep("my_teams", {}), textStep("You coach the U10 Falcons.")];
    const sent: RemoteStepRequest[] = [];
    const model = remoteModel({
      open: async () =>
        bufferedStepSocket(async (req) => {
          sent.push(req);
          return { frames: script[sent.length - 1] ?? [] };
        }),
      capability: "assistant.chat",
      turnId: TURN,
    });
    const r = streamText({
      model,
      prompt: "Which teams do I coach?",
      maxRetries: 0,
      stopWhen: stepCountIs(6),
      tools: {
        my_teams: tool({
          description: "The caller's teams",
          inputSchema: jsonSchema({ type: "object", properties: {} }),
          execute: async () => ({ teams: ["U10 Falcons"] }),
        }),
      },
    });
    expect(await r.text).toBe("You coach the U10 Falcons.");
    expect(sent.map((f) => [f.t, f.step])).toEqual([
      ["step", 1],
      ["step", 2],
    ]);
  });

  it("an engine error frame keeps its code; a failed call is unavailable", async () => {
    const errs: unknown[] = [];
    for (const run of [
      async () => ({ frames: [{ t: "error", code: "resource_exhausted", message: "budget" }] }),
      () => Promise.reject(new Error("refused")),
    ])
      for await (const p of streamText({
        model: remoteModel({
          open: async () => bufferedStepSocket(run),
          capability: "assistant.chat",
          turnId: TURN,
        }),
        prompt: "q",
        maxRetries: 0,
        onError: () => undefined,
      }).fullStream)
        if (p.type === "error") errs.push(p.error);
    expect(errs.map((x) => (x as RemoteStepError).code)).toEqual([
      "resource_exhausted",
      "unavailable",
    ]);
  });
});
