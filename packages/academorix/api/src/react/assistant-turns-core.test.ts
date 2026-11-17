import { describe, expect, it, vi } from "vitest";

import type {
  AssistantChat,
  AssistantTurn,
  AssistantTurnHandlers,
  AssistantTurnStart,
} from "../http/assistant-chat";
import { newTurn, type Turn } from "../assistant-turns";
import {
  createTurnsCore,
  turnsFailure,
  turnsFailureOf,
  type TurnsEvents,
} from "./assistant-turns-core";
import { ApiError } from "../errors";

/** A fake chat: every `turn()` records what it was started with and hands back spies. */
function fakeChat() {
  const started: { q: AssistantTurnStart; h: AssistantTurnHandlers; turn: AssistantTurn }[] = [];
  const chat: AssistantChat = {
    ask: () => () => undefined,
    turn(q, h) {
      const turn: AssistantTurn = {
        turnId: null,
        answer: vi.fn(),
        approve: vi.fn(),
        deny: vi.fn(),
        uiResult: vi.fn(),
        // Like the real socket: Stop reports `cancelled` at once.
        cancel: vi.fn(() => h.error({ code: "cancelled", message: "", open: false })),
      };
      started.push({ q, h, turn });
      return turn;
    },
  };
  return { chat, started, last: () => started[started.length - 1]! };
}

const setup = (
  over: { events?: TurnsEvents; initialTurns?: readonly Turn[]; chat?: boolean } = {},
) => {
  const f = fakeChat();
  const core = createTurnsCore({
    chat: () => (over.chat === false ? null : f.chat),
    surface: "console",
    events: () => over.events ?? {},
    ...(over.initialTurns ? { initialTurns: over.initialTurns } : {}),
  });
  return { core, ...f };
};

const approvalFrame = {
  t: "approval" as const,
  turnId: "t1",
  token: "tok_1",
  tool: "book_session",
  preview: { title: "Book Saturday", lines: ["10:00"] },
  expiresAt: "2026-11-12T10:15:00Z",
};

describe("startTurn", () => {
  it("adds a streaming turn, sends the screen context and the surface, and ends with the answer", () => {
    const { core, last } = setup();
    expect(
      core.startTurn("  Who is missing?  ", {
        context: { route: "/teams", kind: "team", recordId: "t_1" },
        about: { kind: "team", label: "U12" },
        locale: "ar-AE",
        uiActions: ["open_page"],
      }),
    ).toBe(true);
    const s = core.getState();
    expect(s.pending).toBe(true);
    expect(s.turns).toHaveLength(1);
    expect(s.turns[0]).toMatchObject({
      prompt: "Who is missing?",
      status: "streaming",
      about: { kind: "team", label: "U12" },
    });
    expect(last().q).toMatchObject({
      question: "Who is missing?",
      locale: "ar",
      threadId: null,
      regenerate: false,
      context: {
        route: "/teams",
        kind: "team",
        recordId: "t_1",
        app: "console",
        uiActions: ["open_page"],
      },
    });
    last().h.delta("Three ");
    last().h.delta("players.");
    last().h.done({ t: "done", id: "aic_1", model: "m" });
    expect(core.getState().pending).toBe(false);
    expect(core.getState().turns[0]).toMatchObject({ status: "done", text: "Three players." });
  });

  it("refuses an empty question and a second one while an answer runs", () => {
    const { core, started } = setup();
    expect(core.startTurn("   ")).toBe(false);
    expect(core.startTurn("one")).toBe(true);
    expect(core.startTurn("two")).toBe(false);
    expect(started).toHaveLength(1);
  });

  it("a web question carries no record, no UI actions and is flagged", () => {
    const { core, last } = setup();
    core.startTurn("latest rules?", {
      web: true,
      about: { kind: "team", label: "U12" },
      context: { kind: "team", recordId: "t_1" },
      uiActions: ["open_page"],
    });
    expect(core.getState().turns[0]).toMatchObject({
      web: true,
      about: { kind: null, label: null },
    });
    expect(last().q.web).toBe(true);
    expect(last().q.context).not.toHaveProperty("uiActions");
  });

  it("keeps the server's conversation, continues it, and tells the caller", () => {
    const thread = vi.fn();
    const settled = vi.fn();
    const { core, last } = setup({ events: { thread, settled } });
    core.startTurn("one");
    last().h.thread!({ t: "thread", turnId: "t1", threadId: "ait_1", title: "Attendance" });
    last().h.done({ t: "done", turnId: "t1", id: "a", model: "m", threadId: "ait_1" });
    expect(thread).toHaveBeenCalledWith("ait_1", "Attendance");
    expect(settled).toHaveBeenCalledWith("ait_1");
    expect(core.getState()).toMatchObject({ threadId: "ait_1", threadTitle: "Attendance" });
    core.startTurn("two");
    expect(last().q.threadId).toBe("ait_1");
    expect(last().q.history).toHaveLength(2);
  });

  it("without a realtime connection the turn fails as generic", () => {
    const { core } = setup({ chat: false });
    core.startTurn("one");
    expect(core.getState()).toMatchObject({ pending: false, failure: "generic" });
    expect(core.getState().turns[0]).toMatchObject({ status: "failed", failure: "generic" });
  });

  it("a ui frame runs through onUi and reports back; without onUi it answers unavailable", () => {
    const { core, last } = setup();
    const onUi = vi.fn((_f, reply) => reply("done", ["next"]));
    core.startTurn("go to teams", { onUi, uiActions: ["a"] });
    const frame = {
      t: "ui" as const,
      turnId: "t1",
      uiId: "u1",
      action: "open_page",
      tier: "safe" as const,
    };
    last().h.ui!(frame as never);
    expect(onUi).toHaveBeenCalledTimes(1);
    expect(last().turn.uiResult).toHaveBeenCalledWith("u1", "done", ["next"]);
    core.cancel();
    const second = setup();
    second.core.startTurn("again");
    second.last().h.ui!(frame as never);
    expect(second.last().turn.uiResult).toHaveBeenCalledWith("u1", "unavailable", undefined);
  });
});

describe("cancel", () => {
  it("Stop ends the turn as cancelled with no failure, and a new question may follow", () => {
    const failed = vi.fn();
    const { core, last } = setup({ events: { failed } });
    core.startTurn("one");
    core.cancel();
    expect(last().turn.cancel).toHaveBeenCalledTimes(1);
    expect(core.getState()).toMatchObject({ pending: false, failure: null });
    expect(core.getState().turns[0]!.status).toBe("cancelled");
    expect(failed).not.toHaveBeenCalled();
    expect(core.startTurn("two")).toBe(true);
  });

  it("cancel with nothing running does nothing", () => {
    const { core } = setup();
    core.cancel();
    expect(core.getState().turns).toEqual([]);
  });

  it("dispose (the hook's unmount) cancels the running turn once", () => {
    const { core, last } = setup();
    core.startTurn("one");
    core.dispose();
    core.dispose();
    expect(last().turn.cancel).toHaveBeenCalledTimes(1);
    expect(core.getState().turns[0]!.status).toBe("cancelled");
  });

  it("Stop never reaches a turn that already ended", () => {
    const { core, last } = setup();
    core.startTurn("one");
    last().h.done({ t: "done", id: "a", model: "m" });
    const first = last().turn;
    core.cancel();
    expect(first.cancel).not.toHaveBeenCalled();
  });
});

describe("respond", () => {
  it("approve routes to the turn's approve with the server-built card's token", () => {
    const { core, last } = setup();
    core.startTurn("book Saturday");
    last().h.approval!(approvalFrame);
    core.respond("tok_1", "approve");
    expect(last().turn.approve).toHaveBeenCalledWith("tok_1");
    expect(last().turn.deny).not.toHaveBeenCalled();
    expect(core.getState().turns[0]!.approval).toMatchObject({ pending: "approve" });
  });

  it("deny routes to the turn's deny, and the turn id works as the id too", () => {
    const { core, last } = setup();
    core.startTurn("book Saturday");
    last().h.approval!(approvalFrame);
    core.respond(core.getState().turns[0]!.id, "deny");
    expect(last().turn.deny).toHaveBeenCalledWith("tok_1");
    expect(last().turn.approve).not.toHaveBeenCalled();
    expect(core.getState().turns[0]!.approval).toMatchObject({ pending: "deny" });
  });

  it("ignores a press for another token, and one with no card", () => {
    const { core, last } = setup();
    core.startTurn("book Saturday");
    core.respond("tok_1", "approve");
    last().h.approval!(approvalFrame);
    core.respond("tok_other", "approve");
    core.respond(999, "deny");
    expect(last().turn.approve).not.toHaveBeenCalled();
    expect(last().turn.deny).not.toHaveBeenCalled();
  });

  it("a refused press keeps the card open and tells the caller, without a failure", () => {
    const refused = vi.fn();
    const { core, last } = setup({ events: { refused } });
    core.startTurn("book Saturday");
    last().h.approval!(approvalFrame);
    core.respond("tok_1", "approve");
    last().h.error({ code: "invalid_argument", message: "That card expired.", open: true });
    expect(refused).toHaveBeenCalledWith("That card expired.");
    expect(core.getState().failure).toBeNull();
    expect(core.getState().turns[0]!.approval).toMatchObject({
      pending: null,
      error: "That card expired.",
    });
  });

  it("answers an open question only on the running turn", () => {
    const { core, last } = setup();
    core.startTurn("plan");
    last().h.ask!({
      t: "ask",
      turnId: "t1",
      askId: "a1",
      question: "Which team?",
      mode: "single",
      options: [{ id: "u12", label: "U12" }],
    } as never);
    const id = core.getState().turns[0]!.id;
    core.answer(id, { askId: "a1", values: ["u12"] }, "U12");
    expect(last().turn.answer).toHaveBeenCalledWith({ askId: "a1", values: ["u12"] });
    expect(core.getState().turns[0]!.ask).toMatchObject({ pending: "U12" });
  });
});

describe("regenerate", () => {
  it("re-runs the last question on the server after an agent answer, as asked the first time", () => {
    const { core, last, started } = setup();
    core.startTurn("Who is missing?", { context: { route: "/teams" }, locale: "ru" });
    last().h.done({ t: "done", turnId: "t1", id: "a", model: "m" });
    expect(core.getState().turns[0]!.agent).toBe(true);
    expect(core.regenerate()).toBe(true);
    expect(started).toHaveLength(2);
    expect(last().q).toMatchObject({
      question: "Who is missing?",
      regenerate: true,
      locale: "ru",
      context: { route: "/teams" },
    });
    // The old answer is replaced, not stacked.
    expect(core.getState().turns).toHaveLength(1);
    expect(core.getState().turns[0]!.prompt).toBe("Who is missing?");
  });

  it("asks again (no server regenerate) after a v1 answer, a failure or a web answer", () => {
    const { core, last } = setup();
    core.startTurn("one");
    last().h.done({ t: "done", id: "a", model: "m" });
    core.regenerate();
    expect(last().q.regenerate).toBe(false);
    last().h.error({ code: "unavailable", message: "", open: false });
    core.regenerate();
    expect(last().q.regenerate).toBe(false);
    last().h.done({ t: "done", turnId: "t1", id: "a", model: "m" });
    core.regenerate();
    expect(last().q.regenerate).toBe(true);
    const web = setup();
    web.core.startTurn("rules?", { web: true });
    web.last().h.done({ t: "done", turnId: "t1", id: "a", model: "m" });
    web.core.regenerate();
    expect(web.last().q).toMatchObject({ web: true, regenerate: false });
  });

  it("does nothing while running, with no turns, or on a quick draft", () => {
    const { core, started } = setup();
    expect(core.regenerate()).toBe(false);
    core.startTurn("one");
    expect(core.regenerate()).toBe(false);
    expect(started).toHaveLength(1);
    const draft = newTurn(1, "Draft a note", {
      about: { kind: null, label: null },
      capability: "summarize_notes" as never,
      subjectId: "x",
    });
    const d = setup({ initialTurns: [{ ...draft, status: "done" }] });
    expect(d.core.regenerate()).toBe(false);
    expect(d.started).toHaveLength(0);
  });
});

describe("failure mapping", () => {
  it("maps the server's codes to the assistant's reasons, and an aborted request to reload", () => {
    expect(turnsFailure("aborted", "")).toBe("reload");
    expect(turnsFailure("resource_exhausted", "")).toBe("rate");
    expect(turnsFailure("not_found", "")).toBe("notFound");
    expect(turnsFailure("internal", "")).toBe("generic");
    expect(turnsFailureOf(new ApiError("aborted", "Changed elsewhere."))).toBe("reload");
    expect(turnsFailureOf(new ApiError("not_found", "x"))).toBe("notFound");
    expect(turnsFailureOf(new Error("boom"))).toBe("generic");
  });

  it("sets failure on the state and the turn, tells the caller, and the next question clears it", () => {
    const failed = vi.fn();
    const { core, last } = setup({ events: { failed } });
    core.startTurn("one");
    last().h.error({ code: "aborted", message: "Changed elsewhere.", open: false });
    expect(core.getState().failure).toBe("reload");
    expect(failed).toHaveBeenCalledWith("reload", "Changed elsewhere.");
    expect(core.getState().turns[0]).toMatchObject({
      status: "failed",
      message: "Changed elsewhere.",
    });
    core.startTurn("two");
    expect(core.getState().failure).toBeNull();
    last().h.error({ code: "resource_exhausted", message: "", open: false });
    expect(core.getState().failure).toBe("rate");
  });

  it("a conversation that would not load sets a failure from outside the socket", () => {
    const { core } = setup();
    core.fail("notFound", "ait_3");
    expect(core.getState()).toMatchObject({ failure: "notFound", unreadable: "ait_3" });
    core.load([], "ait_4", null);
    expect(core.getState()).toMatchObject({ failure: null, unreadable: null });
  });
});

describe("conversation", () => {
  it("load replaces the turns and names the thread; reset forgets both and stops the answer", () => {
    const { core, last } = setup();
    core.startTurn("one");
    const t = core.getState().turns[0]!;
    core.load([{ ...t, id: 7, status: "done" }], "ait_9", "Old chat");
    expect(last().turn.cancel).toHaveBeenCalled();
    expect(core.getState()).toMatchObject({
      threadId: "ait_9",
      threadTitle: "Old chat",
      pending: false,
    });
    core.startTurn("next");
    expect(core.getState().turns.map((x) => x.id)).toEqual([7, 8]);
    expect(last().q.threadId).toBe("ait_9");
    core.reset();
    expect(core.getState()).toMatchObject({ turns: [], threadId: null, pending: false });
  });

  it("notifies subscribers on every change", () => {
    const { core, last } = setup();
    const seen = vi.fn();
    const off = core.subscribe(seen);
    core.startTurn("one");
    const afterStart = seen.mock.calls.length;
    last().h.delta("hi");
    expect(seen.mock.calls.length).toBeGreaterThan(afterStart);
    off();
    seen.mockClear();
    last().h.delta("!");
    expect(seen).not.toHaveBeenCalled();
  });
});

describe("append", () => {
  it("adds a turn built outside the socket with the next id, and the ids stay unique", () => {
    const { core } = setup();
    expect(core.startTurn("Who is training today?")).toBe(true);
    const askedId = core.getState().turns[0]!.id;
    core.cancel();
    const id = core.append((next) => ({
      ...newTurn(next, "Draft a note", {
        about: { kind: null, label: null },
        capability: "summarize_notes" as never,
        subjectId: "x",
      }),
      status: "done",
    }));
    const turns = core.getState().turns;
    expect(turns.map((t) => t.id)).toEqual([askedId, id]);
    expect(id).toBeGreaterThan(askedId);
    expect(turns[1]!.capability).toBe("summarize_notes");
    // a question asked after it gets a later id still
    expect(core.startTurn("And tomorrow?")).toBe(true);
    expect(core.getState().turns.at(-1)!.id).toBeGreaterThan(id);
  });
});
