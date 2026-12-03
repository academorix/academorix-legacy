import { describe, expect, it } from "vitest";

import {
  CHAT_BUSY,
  dispatchChat,
  type ChatInFrame,
  type ChatOutFrame,
  type ChatSession,
} from "../functions/chat-dispatch.function";

/*
 * `/assistant/chat` routing (chat-dispatch.ts). With `ai.agent` off the endpoint answers exactly
 * as before the agent existed: a v2 ask is answered by the v1 path, every other v2 frame is
 * ignored, and no agent turn (so no model step) starts. With it on, v1 clients are unchanged.
 */

async function* frames(list: ChatInFrame[], gate?: Promise<void>) {
  for (const f of list) {
    if (gate && f.t === "cancel") await gate;
    yield f;
  }
}

function session(agent: boolean, o: Partial<ChatSession> = {}) {
  const calls: string[] = [];
  const s: ChatSession = {
    agentOn: async () => agent,
    v1: async (f) => {
      calls.push(`v1:${f.question}`);
      return [
        { t: "delta", text: "answer" },
        { t: "done", id: "aic_1", model: "m" },
      ];
    },
    startTurn: async (f) => {
      calls.push(`turn:${f.question}`);
    },
    resume: async (f) => {
      calls.push(`resume:${f.t}`);
    },
    cancel: async (id) => {
      calls.push(`cancel:${id}`);
    },
    ...o,
  };
  return { s, calls };
}

const v2 = (question: string): ChatInFrame => ({ t: "ask", v: 2, question, locale: "en" });

describe("dispatchChat", () => {
  it("flag off: a v2 ask is answered by v1; answers, approvals, cancels and regenerates do nothing", async () => {
    const { s, calls } = session(false);
    const out: ChatOutFrame[] = [];
    await dispatchChat(
      frames([
        v2("hi"),
        { t: "answer", turnId: "t", askId: "ask1", values: ["yes"] },
        { t: "approve", turnId: "t", token: "tok" },
        { t: "deny", turnId: "t", token: "tok" },
        { t: "cancel", turnId: "t" },
        { t: "regenerate", v: 2, question: "again" },
      ]),
      async (f) => {
        out.push(f);
      },
      s,
    );
    expect(calls).toEqual(["v1:hi"]);
    expect(out).toEqual([
      { t: "delta", text: "answer" },
      { t: "done", id: "aic_1", model: "m" },
    ]);
  });

  it("flag on: v1 clients keep the v1 path; v2 frames reach the agent", async () => {
    const { s, calls } = session(true);
    await dispatchChat(
      frames([
        { t: "ask", question: "old client" },
        v2("new client"),
        { t: "answer", turnId: "t", askId: "ask1", values: ["yes"] },
        { t: "cancel", turnId: "t" },
      ]),
      async () => undefined,
      s,
    );
    expect(calls[0]).toBe("v1:old client");
    expect(calls).toContain("turn:new client");
    expect(calls).toContain("cancel:t");
  });

  it("one turn at a time; cancel aborts the running step", async () => {
    let signal: AbortSignal | undefined;
    let release!: () => void;
    const started = new Promise<void>((r) => (release = r));
    const { s } = session(true, {
      startTurn: (_f, sig) => {
        signal = sig;
        release();
        return new Promise<void>((done) => sig.addEventListener("abort", () => done()));
      },
    });
    const out: ChatOutFrame[] = [];
    await dispatchChat(
      frames([v2("first"), v2("second"), { t: "cancel", turnId: "t" }], started),
      async (f) => {
        out.push(f);
      },
      s,
    );
    expect(out).toEqual([{ t: "error", code: "failed_precondition", message: CHAT_BUSY }]);
    expect(signal?.aborted).toBe(true);
  });

  it("the frames ending (the client went away) stops the running turn", async () => {
    // ACA-3128: a socket that closes while a question runs stops its step.
    let signal: AbortSignal | undefined;
    const { s } = session(true, {
      startTurn: (_f, sig) => {
        signal = sig;
        return new Promise<void>((done) => sig.addEventListener("abort", () => done()));
      },
    });
    await dispatchChat(frames([v2("first")]), async () => undefined, s);
    expect(signal?.aborted).toBe(true);
  });

  it("a turn that ends while the socket is still open is never stopped", async () => {
    let signal: AbortSignal | undefined;
    let finished!: () => void;
    const ended = new Promise<void>((r) => (finished = r));
    const { s } = session(true, {
      startTurn: async (_f, sig) => {
        signal = sig;
        finished();
      },
    });
    // The client closes only after the turn has ended (a later task, as a real socket would).
    async function* open() {
      yield v2("first");
      await ended;
      await new Promise((r) => setTimeout(r, 0));
    }
    await dispatchChat(open(), async () => undefined, s);
    expect(signal?.aborted).toBe(false);
  });

  it("flag off: a uiResult does nothing (no turn, no resume)", async () => {
    const { s, calls } = session(false);
    await dispatchChat(
      frames([{ t: "uiResult", turnId: "t", uiId: "ui1", status: "done" }]),
      async () => undefined,
      s,
    );
    expect(calls).toEqual([]);
  });

  it("a uiResult that arrives while its turn is still pausing resumes it right after", async () => {
    let release!: () => void;
    const pausing = new Promise<void>((r) => (release = r));
    const { s, calls } = session(true, {
      startTurn: async (f) => {
        calls.push(`turn:${f.question}`);
        await pausing;
      },
    });
    const out: ChatOutFrame[] = [];
    async function* fast() {
      yield v2("open invoices");
      yield { t: "uiResult", turnId: "t", uiId: "ui1", status: "done" } as ChatInFrame;
      release();
    }
    await dispatchChat(fast(), async (f) => void out.push(f), s);
    expect(calls).toEqual(["turn:open invoices", "resume:uiResult"]);
    expect(out).toEqual([]);
  });
});
