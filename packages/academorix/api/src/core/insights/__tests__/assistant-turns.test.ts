import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { AssistantThreadMessage } from "../assistant";

import {
  answering,
  applyError,
  applyFrame,
  historyOf,
  newTurn,
  partialAnswer,
  pressing,
  turnsFromThread,
  answerInline,
  answerTextBlocks,
  type Turn,
} from "../assistant-turns";

/** `actual` holds every field of `expected` with the same value (deep). */
function partial(actual: unknown, expected: Record<string, unknown>) {
  const a = (actual ?? {}) as Record<string, unknown>;
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map((k) => [k, a[k]])), expected);
}

const base = () =>
  newTurn(1, "Who is missing?", {
    about: { kind: null, label: null },
    capability: null,
    subjectId: null,
  });

describe("assistant turns", () => {
  it("streams steps, then the checked text and blocks, and ends with the draft and time", () => {
    let t: Turn = base();
    t = applyFrame(t, { t: "step", turnId: "t1", step: 1, phase: "start", tools: [] }, 1000);
    assert.deepEqual(t.steps, [{ step: 1, tools: [], ms: null, running: true }]);
    t = applyFrame(
      t,
      { t: "step", turnId: "t1", step: 1, phase: "end", tools: ["my_teams"], ms: 800 },
      1800,
    );
    t = applyFrame(t, { t: "delta", turnId: "t1", text: " Two players. " }, 4000);
    t = applyFrame(t, { t: "blocks", turnId: "t1", blocks: [{ kind: "source", items: [] }] }, 4000);
    t = applyFrame(t, { t: "done", turnId: "t1", id: "aic", model: "m", draftId: "aid_1" }, 4200);
    partial(t, {
      status: "done",
      text: "Two players.",
      agent: true,
      draftId: "aid_1",
      workedMs: 3200,
      blocks: [{ kind: "source", items: [] }],
    });
    assert.equal(
      t.steps?.every((s) => !s.running),
      true,
    );
  });

  it("a v1 answer (no turn id) is not an agent turn", () => {
    let t = applyFrame(base(), { t: "delta", text: "Hi" }, 0);
    t = applyFrame(t, { t: "done", id: "aic", model: "m" }, 0);
    assert.ok(!t.agent);
    assert.equal(t.draftId, null);
  });

  it("keeps the ledger's credits from done; without them (token pricing off) none are set", () => {
    let t = applyFrame(base(), { t: "delta", turnId: "t1", text: "Hi" }, 0);
    t = applyFrame(
      t,
      {
        t: "done",
        turnId: "t1",
        id: "aic",
        model: "m",
        credits: 3,
        remaining: 120,
        allowance: 150,
      },
      0,
    );
    partial(t, { credits: 3, remaining: 120, allowance: 150, nearCap: false });
    const off = applyFrame(base(), { t: "done", turnId: "t1", id: "aic", model: "m" }, 0);
    assert.equal("credits" in off, false);
  });

  it("pauses on a question; a refused answer keeps it open; the next step moves it to the trail", () => {
    let t = applyFrame(
      base(),
      {
        t: "ask",
        turnId: "t1",
        askId: "ask1",
        question: "Which team?",
        mode: "single",
        options: [
          { id: "r1", label: "U10" },
          { id: "r2", label: "U12" },
        ],
      },
      0,
    );
    assert.equal(t.status, "paused");
    t = answering(t, "U10");
    t = applyError(t, { code: "invalid_argument", message: "Pick an option", open: true }, 0);
    partial(t.ask, { pending: null, error: "Pick an option" });
    t = answering(t, "U12");
    t = applyFrame(t, { t: "step", turnId: "t1", step: 2, phase: "start", tools: [] }, 0);
    assert.equal(t.ask, null);
    assert.equal(t.status, "streaming");
    assert.deepEqual(t.trail, [{ kind: "ask", question: "Which team?", answer: "U12" }]);
  });

  it("records an approval press once the turn moves on", () => {
    let t = applyFrame(
      base(),
      {
        t: "approval",
        turnId: "t1",
        token: "tok",
        tool: "book_session",
        preview: { title: "Book Saturday", lines: ["10:00"] },
        expiresAt: "2026-11-12T10:15:00Z",
      },
      0,
    );
    t = pressing(t, "deny");
    t = applyFrame(t, { t: "delta", turnId: "t1", text: "OK, not booked." }, 0);
    assert.deepEqual(t.trail, [{ kind: "approval", title: "Book Saturday", approved: false }]);
    assert.equal(t.approval, null);
  });

  it("Stop ends the turn as cancelled; a server error as a failure with its catalog id", () => {
    const stopped = applyError(base(), { code: "cancelled", message: "", open: false }, 0);
    assert.equal(stopped.status, "cancelled");
    assert.equal(stopped.failure, null);
    const off = applyError(
      base(),
      {
        code: "failed_precondition",
        message: "Academorix AI is turned off for this academy",
        open: false,
      },
      0,
    );
    assert.equal(off.status, "failed");
    assert.equal(off.failure, "off");
  });

  it("ACA-2616: a stream that rejects after some text keeps that text as the partial answer", () => {
    let t = applyFrame(base(), { t: "delta", turnId: "t1", text: "Two players missed " }, 0);
    t = applyFrame(t, { t: "delta", turnId: "t1", text: "Saturday:" }, 0);
    t = applyError(t, { code: "unavailable", message: "", open: false }, 0);
    partial(t, { status: "failed", failure: "generic", text: "Two players missed Saturday:" });
    assert.equal(partialAnswer(t), "Two players missed Saturday:");
  });

  it("ACA-2616: no partial answer without text, before a failure, when not kept or files refused", () => {
    const empty = applyError(base(), { code: "unavailable", message: "", open: false }, 0);
    assert.equal(partialAnswer(empty), "");
    const blank = applyError(
      applyFrame(base(), { t: "delta", turnId: "t1", text: "  \n " }, 0),
      { code: "unavailable", message: "", open: false },
      0,
    );
    assert.equal(partialAnswer(blank), "");
    const running = applyFrame(base(), { t: "delta", turnId: "t1", text: "Two" }, 0);
    assert.equal(partialAnswer(running), "");
    const done = applyFrame(running, { t: "done", turnId: "t1", id: "aic", model: "m" }, 0);
    assert.equal(partialAnswer(done), "");
    const cancelled = applyError(running, { code: "cancelled", message: "", open: false }, 0);
    assert.equal(partialAnswer(cancelled), "");
    const notKept: Turn = { ...running, status: "failed", failure: "generic", notKept: true };
    assert.equal(partialAnswer(notKept), "");
    const refused: Turn = {
      ...running,
      status: "failed",
      failure: "generic",
      attachmentRefusal: "type",
    };
    assert.equal(partialAnswer(refused), "");
  });

  it("history holds answered chat turns only", () => {
    const done = { ...base(), status: "done" as const, text: "Two." };
    const failed = { ...base(), id: 2, status: "failed" as const };
    const draft = { ...done, id: 3, capability: "coach.brief" as const };
    assert.deepEqual(historyOf([done, failed, draft]), [
      { role: "user", text: "Who is missing?" },
      { role: "assistant", text: "Two." },
    ]);
  });

  it("history never carries a web answer (item 11)", () => {
    const done = { ...base(), status: "done" as const, text: "Two." };
    const web = { ...done, id: 2, prompt: "What is offside?", text: "Offside is …", web: true };
    assert.deepEqual(historyOf([done, web]), [
      { role: "user", text: "Who is missing?" },
      { role: "assistant", text: "Two." },
    ]);
  });

  it("turns a saved conversation into turns with trail, blocks and feedback", () => {
    const m = (p: Partial<AssistantThreadMessage>): AssistantThreadMessage =>
      ({
        id: "aim_x",
        role: "user",
        kind: "message",
        text: "",
        blocks: null,
        status: "done",
        toolNames: [],
        draftId: null,
        feedback: null,
        createdAt: "2026-11-12T00:00:00Z",
        ...p,
      }) as AssistantThreadMessage;
    const turns = turnsFromThread([
      m({ text: "Book Saturday" }),
      m({ role: "assistant", kind: "ask", text: "Which child?" }),
      m({ role: "user", kind: "answer", text: "Omar" }),
      m({
        role: "assistant",
        text: "Booked.",
        toolNames: ["children", "book_session"],
        draftId: "aid_1",
        feedback: "useful",
        blocks: [{ kind: "source", items: [] }],
      }),
      m({ text: "", status: "refused" }),
      m({ role: "assistant", status: "refused" }),
      m({ text: "And next week?" }),
      m({ role: "assistant", status: "held" }),
      m({ text: "Lost?" }),
    ]);
    assert.equal(turns.length, 4);
    partial(turns[0], {
      prompt: "Book Saturday",
      status: "done",
      text: "Booked.",
      draftId: "aid_1",
      feedback: "useful",
      trail: [{ kind: "ask", question: "Which child?", answer: "Omar" }],
    });
    partial(turns[1], { promptRefused: true, status: "done", text: "" });
    partial(turns[2], { status: "failed", notKept: true, text: "" });
    partial(turns[3], { status: "failed", notKept: true });
  });
});

describe("answer text", () => {
  it("paragraphs, lists and headings; nothing else is markup", () => {
    assert.deepEqual(
      answerTextBlocks(
        "# This week\nTwo players missed.\nBoth in U10.\n\n- Omar\n- Adam\n1. Call\n2) Book\n<b>x</b>",
      ),
      [
        { kind: "h", text: "This week" },
        { kind: "p", lines: ["Two players missed.", "Both in U10."] },
        { kind: "ul", items: ["Omar", "Adam"] },
        { kind: "ol", items: ["Call", "Book"] },
        { kind: "p", lines: ["<b>x</b>"] },
      ],
    );
  });

  it("blank text has no blocks", () => {
    assert.deepEqual(answerTextBlocks("\n\n  \n"), []);
  });

  it("bold runs only; markup stays text", () => {
    assert.deepEqual(answerInline("Pay **AED 300** by <b>Friday</b>"), [
      { text: "Pay ", bold: false },
      { text: "AED 300", bold: true },
      { text: " by <b>Friday</b>", bold: false },
    ]);
  });
});
