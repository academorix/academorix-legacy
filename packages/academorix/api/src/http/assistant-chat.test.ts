import type { SocketHandlers } from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { createAssistantChat } from "./assistant-chat";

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
