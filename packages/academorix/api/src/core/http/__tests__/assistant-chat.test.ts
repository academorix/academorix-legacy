import type { SocketHandlers } from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { createAssistantChat } from "../assistant-chat";

function fakeOpener() {
  const sent: object[] = [];
  let h: SocketHandlers | null = null;
  const close = vi.fn();
  const open = (_path: string, handlers: SocketHandlers) => {
    h = handlers;
    return { send: (m: object) => void sent.push(m), close };
  };
  return { open, sent, close, server: () => h! };
}

const ask = {
  question: "Who is missing?",
  history: [],
  context: { route: "/teams", kind: null, recordId: null },
  locale: "en" as const,
};

describe("assistant chat socket", () => {
  it("sends one ask, streams deltas, settles once on done and closes", () => {
    const o = fakeOpener();
    const deltas: string[] = [];
    const done = vi.fn();
    const error = vi.fn();
    createAssistantChat(o.open).ask(ask, { delta: (t) => deltas.push(t), done, error });
    expect(o.sent).toEqual([{ t: "ask", ...ask }]);
    o.server().onMessage({ t: "delta", text: "Two " });
    o.server().onMessage({ t: "delta", text: "players." });
    o.server().onMessage({ t: "done", id: "aic_1", model: "m" });
    o.server().onMessage({ t: "delta", text: "late" });
    o.server().onClose({ final: false });
    expect(deltas).toEqual(["Two ", "players."]);
    expect(done).toHaveBeenCalledWith({ id: "aic_1", model: "m" });
    expect(error).not.toHaveBeenCalled();
    expect(o.close).toHaveBeenCalled();
  });

  it("reports a server error and a dropped socket", () => {
    const o = fakeOpener();
    const error = vi.fn();
    createAssistantChat(o.open).ask(ask, { delta: vi.fn(), done: vi.fn(), error });
    o.server().onMessage({ t: "error", code: "failed_precondition", message: "off" });
    expect(error).toHaveBeenCalledWith({ code: "failed_precondition", message: "off" });

    const o2 = fakeOpener();
    const error2 = vi.fn();
    createAssistantChat(o2.open).ask(ask, { delta: vi.fn(), done: vi.fn(), error: error2 });
    o2.server().onClose({ final: true });
    expect(error2).toHaveBeenCalledWith({ code: "unauthenticated", message: "" });
  });
});

/** An opener that records every socket it opens (a paused turn may reconnect). */
function multiOpener() {
  const sockets: { h: SocketHandlers; sent: object[]; close: ReturnType<typeof vi.fn> }[] = [];
  const open = (_path: string, handlers: SocketHandlers) => {
    const s = { h: handlers, sent: [] as object[], close: vi.fn() };
    sockets.push(s);
    return { send: (m: object) => void s.sent.push(m), close: s.close };
  };
  return { open, sockets, last: () => sockets.at(-1)! };
}

function turnHandlers() {
  return {
    thread: vi.fn(),
    step: vi.fn(),
    ask: vi.fn(),
    approval: vi.fn(),
    delta: vi.fn(),
    blocks: vi.fn(),
    done: vi.fn(),
    error: vi.fn(),
  };
}

describe("assistant chat turn (v2)", () => {
  it("starts with a v2 ask and the thread to continue", () => {
    const o = multiOpener();
    createAssistantChat(o.open).turn({ ...ask, threadId: "ait_1" }, turnHandlers());
    expect(o.last().sent).toEqual([{ t: "ask", v: 2, ...ask, threadId: "ait_1" }]);
  });

  it("sends regenerate only when asked to", () => {
    const o = multiOpener();
    createAssistantChat(o.open).turn({ ...ask, regenerate: true }, turnHandlers());
    expect(o.last().sent[0]).toMatchObject({ t: "regenerate", v: 2 });
    expect(o.last().sent[0]).not.toHaveProperty("threadId");
  });

  it("routes agent frames and settles on done with the turn id", () => {
    const o = multiOpener();
    const h = turnHandlers();
    const turn = createAssistantChat(o.open).turn(ask, h);
    const s = o.last().h;
    s.onMessage({ t: "thread", turnId: "t1", threadId: "ait_1", title: "Who is missing?" });
    s.onMessage({ t: "step", turnId: "t1", step: 1, phase: "start", tools: [] });
    s.onMessage({ t: "step", turnId: "t1", step: 1, phase: "end", tools: ["my_teams"], ms: 900 });
    s.onMessage({ t: "delta", turnId: "t1", text: "Two players." });
    s.onMessage({ t: "blocks", turnId: "t1", blocks: [{ kind: "source", items: [] }] });
    s.onMessage({ t: "done", turnId: "t1", id: "aic_1", model: "m", draftId: "aid_1" });
    s.onMessage({ t: "delta", text: "late" });
    expect(turn.turnId).toBe("t1");
    expect(h.thread).toHaveBeenCalledWith(expect.objectContaining({ threadId: "ait_1" }));
    expect(h.step).toHaveBeenCalledTimes(2);
    expect(h.delta.mock.calls).toEqual([["Two players."]]);
    expect(h.blocks).toHaveBeenCalledWith([{ kind: "source", items: [] }]);
    expect(h.done).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: "t1", id: "aic_1", draftId: "aid_1" }),
    );
    expect(h.error).not.toHaveBeenCalled();
    expect(o.last().close).toHaveBeenCalled();
  });

  it("works against the v1 answer (ai.agent off): delta + done without a turn id", () => {
    const o = multiOpener();
    const h = turnHandlers();
    const turn = createAssistantChat(o.open).turn(ask, h);
    o.last().h.onMessage({ t: "delta", text: "Two players." });
    o.last().h.onMessage({ t: "done", id: "aic_1", model: "m" });
    expect(turn.turnId).toBeNull();
    expect(h.done).toHaveBeenCalledWith(expect.objectContaining({ id: "aic_1" }));
  });

  it("answers an ask on the same socket; a refused answer keeps it open", () => {
    const o = multiOpener();
    const h = turnHandlers();
    const turn = createAssistantChat(o.open).turn(ask, h);
    const s = o.last();
    s.h.onMessage({
      t: "ask",
      turnId: "t1",
      askId: "q1",
      question: "Which team?",
      mode: "text",
      options: [],
    });
    expect(h.ask).toHaveBeenCalled();
    turn.answer({ askId: "q1", text: "knee injury" });
    s.h.onMessage({
      t: "error",
      turnId: "t1",
      code: "invalid_argument",
      message: "Leave out health or safeguarding details",
    });
    expect(h.error).toHaveBeenCalledWith({
      code: "invalid_argument",
      message: "Leave out health or safeguarding details",
      open: true,
    });
    expect(s.close).not.toHaveBeenCalled();
    turn.answer({ askId: "q1", text: "U10" });
    expect(s.sent.slice(1)).toEqual([
      { t: "answer", turnId: "t1", askId: "q1", text: "knee injury" },
      { t: "answer", turnId: "t1", askId: "q1", text: "U10" },
    ]);
  });

  it("sends approve / deny only for a paused turn, with the card's token", () => {
    const o = multiOpener();
    const h = turnHandlers();
    const turn = createAssistantChat(o.open).turn(ask, h);
    const s = o.last();
    turn.approve("tok"); // nothing is waiting: not sent
    s.h.onMessage({
      t: "approval",
      turnId: "t1",
      token: "tok",
      tool: "book_session",
      preview: { title: "Book", lines: [] },
      expiresAt: "2026-11-12T10:15:00Z",
    });
    turn.approve("tok");
    expect(s.sent.slice(1)).toEqual([{ t: "approve", turnId: "t1", token: "tok" }]);
  });

  it("reconnects to answer when the socket dropped while paused", () => {
    const o = multiOpener();
    const h = turnHandlers();
    const turn = createAssistantChat(o.open).turn(ask, h);
    o.last().h.onMessage({
      t: "ask",
      turnId: "t1",
      askId: "q1",
      question: "Yes?",
      mode: "yes_no",
      options: [],
    });
    o.last().h.onClose({ final: false });
    expect(h.error).not.toHaveBeenCalled();
    turn.answer({ askId: "q1", values: ["yes"] });
    expect(o.sockets).toHaveLength(2);
    expect(o.last().sent).toEqual([{ t: "answer", turnId: "t1", askId: "q1", values: ["yes"] }]);
  });

  it("Stop reports cancelled at once, tells the server, then closes", () => {
    vi.useFakeTimers();
    try {
      const o = multiOpener();
      const h = turnHandlers();
      const turn = createAssistantChat(o.open).turn(ask, h);
      const s = o.last();
      s.h.onMessage({ t: "step", turnId: "t1", step: 1, phase: "start", tools: [] });
      turn.cancel();
      expect(h.error).toHaveBeenCalledWith({ code: "cancelled", message: "", open: false });
      expect(s.sent.at(-1)).toEqual({ t: "cancel", turnId: "t1" });
      s.h.onMessage({ t: "delta", turnId: "t1", text: "late" });
      expect(h.delta).not.toHaveBeenCalled();
      s.h.onMessage({ t: "error", turnId: "t1", code: "cancelled", message: "Stopped" });
      expect(s.close).toHaveBeenCalled();
      expect(h.error).toHaveBeenCalledTimes(1);

      // Before any frame: no turn id, so the socket just closes (the server aborts the step).
      const o2 = multiOpener();
      createAssistantChat(o2.open).turn(ask, turnHandlers()).cancel();
      expect(o2.last().sent).toHaveLength(1);
      expect(o2.last().close).toHaveBeenCalled();

      // The server never answers: closed after the grace.
      const o3 = multiOpener();
      const t3 = createAssistantChat(o3.open).turn(ask, turnHandlers());
      o3.last().h.onMessage({ t: "step", turnId: "t3", step: 1, phase: "start", tools: [] });
      t3.cancel();
      expect(o3.last().close).not.toHaveBeenCalled();
      vi.advanceTimersByTime(3000);
      expect(o3.last().close).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a dropped socket mid-step is an error; a server error settles the turn", () => {
    const o = multiOpener();
    const h = turnHandlers();
    createAssistantChat(o.open).turn(ask, h);
    o.last().h.onMessage({ t: "step", turnId: "t1", step: 1, phase: "start", tools: [] });
    o.last().h.onClose({ final: false });
    expect(h.error).toHaveBeenCalledWith({ code: "unavailable", message: "", open: false });

    const o2 = multiOpener();
    const h2 = turnHandlers();
    createAssistantChat(o2.open).turn(ask, h2);
    o2.last().h.onMessage({ t: "error", code: "failed_precondition", message: "off" });
    expect(h2.error).toHaveBeenCalledWith({
      code: "failed_precondition",
      message: "off",
      open: false,
    });
    expect(o2.last().close).toHaveBeenCalled();
  });
});
