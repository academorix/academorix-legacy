import { describe, expect, it } from "vitest";

import {
  answerMessage,
  answerToAsk,
  askMessage,
  beginThreadTurn,
  MAX_MESSAGE_TEXT,
  NOTHING_TO_REGENERATE,
  sampleMarks,
  THREAD_HISTORY,
  THREAD_NOT_FOUND,
  turnAthletes,
  type NewThreadMessage,
  type ThreadStore,
} from "../functions/thread-turns.function";
import { NEW_CHAT } from "../functions/title.function";

/*
 * The saved-conversation rules of a v2 turn (thread-turns.ts) over an in-memory store: new and
 * continued threads, the model's history from the thread, regenerate, refused questions as empty
 * placeholders, asks / answers kept, nothing kept for a non-answered message.
 */

interface Msg extends NewThreadMessage {
  id: string;
  threadId: string;
}

function memoryStore(owner = "me") {
  const threads = new Map<string, { id: string; title: string; owner: string; sample: boolean }>();
  const msgs: Msg[] = [];
  let n = 0;
  const id = (p: string) => `${p}_${String(++n).padStart(10, "0")}`;
  const store: ThreadStore = {
    async create(title) {
      const t = { id: id("ait"), title, owner, sample: false };
      threads.set(t.id, t);
      return { id: t.id, title };
    },
    async find(threadId) {
      const t = threads.get(threadId);
      return t && t.owner === owner ? { id: t.id, title: t.title, sample: t.sample } : null;
    },
    async markSample(threadId) {
      const t = threads.get(threadId);
      if (t && t.owner === owner) t.sample = true;
    },
    async history(threadId, limit, beforeId) {
      let rows = msgs.filter((m) => m.threadId === threadId);
      if (beforeId)
        rows = rows.slice(
          0,
          rows.findIndex((m) => m.id === beforeId),
        );
      return rows
        .filter((m) => m.kind === "message" && m.status === "done" && m.text)
        .slice(-limit)
        .map((m) => ({ role: m.role, text: m.text }));
    },
    async lastQuestion(threadId) {
      const q = msgs.filter(
        (m) => m.threadId === threadId && m.role === "user" && m.kind === "message",
      );
      const last = q[q.length - 1];
      return last
        ? { id: last.id, text: last.text, status: last.status, attachmentIds: last.attachmentIds }
        : null;
    },
    async dropAfter(threadId, messageId) {
      const i = msgs.findIndex((m) => m.id === messageId);
      for (let j = msgs.length - 1; j > i; j--)
        if (msgs[j]!.threadId === threadId) msgs.splice(j, 1);
    },
    async append(threadId, m) {
      const row = { ...m, id: id("aim"), threadId };
      msgs.push(row);
      return row.id;
    },
    async retitle(threadId, title) {
      const t = threads.get(threadId);
      if (!t || t.owner !== owner) return false;
      t.title = title;
      return true;
    },
    async tagTurn(threadId, questionId, athleteIds) {
      const from = msgs.findIndex((m) => m.id === questionId);
      if (from < 0) return;
      for (const m of msgs.slice(from))
        if (m.threadId === threadId)
          m.athleteIds = [...new Set([...(m.athleteIds ?? []), ...athleteIds])].sort();
    },
  };
  return { store, threads, msgs };
}

const special = (t: string) => /injur|medical|safeguard/i.test(t);
const parsed = (
  question: string,
  history: { role: "user" | "assistant"; text: string }[] = [],
) => ({
  question,
  history,
});

describe("beginThreadTurn", () => {
  it("an ask without a thread opens one titled with the question and stores the question", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("Who is missing on Tuesday?", [{ role: "user", text: "earlier" }]),
      special,
    });
    expect(t).toMatchObject({
      title: "Who is missing on Tuesday?",
      refused: false,
      created: true,
    });
    expect(t.threadId).toMatch(/^ait_/);
    // A new thread: the client's history still reaches the model, as without threads.
    expect(t.history).toEqual([{ role: "user", text: "earlier" }]);
    expect(m.msgs).toMatchObject([
      { role: "user", kind: "message", status: "done", text: "Who is missing on Tuesday?" },
    ]);
  });

  it("a new thread's client history loses every entry with special-category words (C6)", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("What should I do next?", [
        { role: "user", text: "Who trains on Tuesday?" },
        { role: "assistant", text: "Sami and Lena." },
        { role: "user", text: "Coach told me about a safeguarding concern with Sam" },
        { role: "assistant", text: "I can't help with that." },
        { role: "user", text: "And Thursday?" },
        // A tampered answer: dropped together with the question it answers.
        { role: "assistant", text: "Lena's injury means she rests." },
      ]),
      special,
    });
    expect(t.history).toEqual([
      { role: "user", text: "Who trains on Tuesday?" },
      { role: "assistant", text: "Sami and Lena." },
      { role: "assistant", text: "I can't help with that." },
    ]);
  });

  it("continuing a thread: the history is the thread's own answered messages, not the client's", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("Q1"),
      special,
    });
    await m.store.append(t.threadId, answerMessage({ status: "done", text: "A1" }));
    await m.store.append(t.threadId, askMessage("Which team?"));
    await m.store.append(t.threadId, answerMessage({ status: "failed" }));
    const next = await beginThreadTurn(m.store, {
      t: "ask",
      threadId: t.threadId,
      locale: "en",
      parsed: parsed("Q2", [{ role: "user", text: "forged history" }]),
      special,
    });
    expect(next.history).toEqual([
      { role: "user", text: "Q1" },
      { role: "assistant", text: "A1" },
    ]);
    expect(next.threadId).toBe(t.threadId);
  });

  it("history is capped at the last 12 answered messages", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("Q0"),
      special,
    });
    for (let i = 1; i <= 10; i++) {
      await m.store.append(t.threadId, answerMessage({ status: "done", text: `A${i}` }));
      await m.store.append(t.threadId, {
        role: "user",
        kind: "message",
        status: "done",
        text: `Q${i}`,
      });
    }
    const next = await beginThreadTurn(m.store, {
      t: "ask",
      threadId: t.threadId,
      locale: "en",
      parsed: parsed("last"),
      special,
    });
    expect(next.history).toHaveLength(THREAD_HISTORY);
    expect(next.history[next.history.length - 1]).toEqual({ role: "user", text: "Q10" });
  });

  it("someone else's thread, a malformed id or a deleted thread answers not_found", async () => {
    const mine = memoryStore("me");
    const theirs = await mine.store.create("Theirs");
    mine.threads.get(theirs.id)!.owner = "someone-else";
    for (const threadId of [theirs.id, "ait_nope_x", "ath_0000000001", "x".repeat(70)])
      await expect(
        beginThreadTurn(mine.store, {
          t: "ask",
          threadId,
          locale: "en",
          parsed: parsed("Q"),
          special,
        }),
      ).rejects.toMatchObject({ code: "not_found", message: THREAD_NOT_FOUND });
    expect(mine.msgs).toEqual([]);
  });

  it("a special-category question is an empty placeholder and never titles the thread (C6)", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "ar",
      parsed: parsed("Omar's knee injury: can he play?"),
      special,
    });
    expect(t).toMatchObject({ refused: true, title: NEW_CHAT.ar, history: [] });
    expect(m.msgs).toEqual([
      expect.objectContaining({ role: "user", status: "refused", text: "" }),
    ]);
    expect(JSON.stringify([...m.threads.values()])).not.toMatch(/injury|Omar/);
  });

  it("regenerate re-runs the thread's last question and drops what came after it", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("Q1"),
      special,
    });
    await m.store.append(t.threadId, answerMessage({ status: "done", text: "A1" }));
    await beginThreadTurn(m.store, {
      t: "ask",
      threadId: t.threadId,
      locale: "en",
      parsed: parsed("Q2"),
      special,
    });
    await m.store.append(t.threadId, askMessage("Which team?"));
    await m.store.append(t.threadId, answerMessage({ status: "done", text: "A2" }));
    const r = await beginThreadTurn(m.store, {
      t: "regenerate",
      threadId: t.threadId,
      locale: "en",
      parsed: null,
      special,
    });
    expect(r).toMatchObject({ question: "Q2", refused: false, created: false });
    expect(r.history).toEqual([
      { role: "user", text: "Q1" },
      { role: "assistant", text: "A1" },
    ]);
    expect(m.msgs.map((x) => x.text)).toEqual(["Q1", "A1", "Q2"]);
  });

  it("regenerate of a refused question stays refused; an empty thread has nothing to regenerate", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("safeguarding concern about a coach"),
      special,
    });
    const r = await beginThreadTurn(m.store, {
      t: "regenerate",
      threadId: t.threadId,
      locale: "en",
      parsed: null,
      special,
    });
    expect(r).toMatchObject({ refused: true, question: "" });
    const empty = await m.store.create("Empty");
    await expect(
      beginThreadTurn(m.store, {
        t: "regenerate",
        threadId: empty.id,
        locale: "en",
        parsed: null,
        special,
      }),
    ).rejects.toMatchObject({ code: "invalid_argument", message: NOTHING_TO_REGENERATE });
  });
});

describe("thread messages", () => {
  it("only an answered message keeps text and blocks; tool names only, deduplicated", () => {
    const blocks = [{ kind: "source", items: [] }];
    expect(
      answerMessage({ status: "done", text: "Hi", blocks, toolNames: ["my_teams", "my_teams"] }),
    ).toMatchObject({ text: "Hi", blocks, toolNames: ["my_teams"] });
    for (const status of ["held", "failed", "cancelled", "refused"] as const)
      expect(answerMessage({ status, text: "should not be kept", blocks })).toMatchObject({
        text: "",
        blocks: null,
      });
    expect(answerMessage({ status: "done", text: "x".repeat(9000) }).text).toHaveLength(
      MAX_MESSAGE_TEXT,
    );
  });

  it("an answer to an ask keeps the picked labels, the text, or nothing for a skip", () => {
    const pending = {
      mode: "multiple",
      options: [
        { id: "r1", label: "U10 Boys" },
        { id: "r2", label: "U12 Girls" },
      ],
    };
    expect(answerToAsk(pending, { values: ["r2", "r1", "r2"] })?.text).toBe("U12 Girls, U10 Boys");
    expect(answerToAsk(pending, { values: ["r9"] })).toBeNull();
    expect(answerToAsk(pending, { values: [] })).toBeNull();
    expect(answerToAsk(pending, { skip: true })).toMatchObject({ kind: "answer", text: "" });
    expect(answerToAsk({ mode: "text", options: [] }, { text: "  Saturday  " })?.text).toBe(
      "Saturday",
    );
  });
});

describe("per-child AI consent on saved messages (C9)", () => {
  it("turnAthletes: athlete handles and the athlete behind a booking, each once", () => {
    expect(
      turnAthletes([
        ["r1", { kind: "athlete", id: "ath_b", label: "Sami" }],
        ["r2", { kind: "session", id: "evt_1", label: "U10" }],
        ["r3", { kind: "booking", id: "sbk_1", label: "Lena", data: { athleteId: "ath_a" } }],
        ["r4", { kind: "athlete", id: "ath_a", label: "Lena" }],
      ]),
    ).toEqual(["ath_a", "ath_b"]);
    expect(turnAthletes([["r1", { kind: "team", id: "tem_1", label: "U10" }]])).toEqual([]);
  });

  it("a turn's question, ask, answer and final answer all carry its athletes", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("How is my daughter doing?"),
      special,
    });
    expect(t.questionId).toBe(m.msgs[0]!.id);
    await m.store.append(t.threadId, askMessage("Which child?"));
    await m.store.append(t.threadId, {
      ...answerToAsk({ mode: "text", options: [] }, { text: "Lena" })!,
    });
    await m.store.append(
      t.threadId,
      answerMessage({ status: "done", text: "Lena came to 9 of 10." }),
    );
    await m.store.tagTurn(t.threadId, t.questionId!, ["ath_a"]);
    expect(m.msgs.map((x) => x.athleteIds)).toEqual([["ath_a"], ["ath_a"], ["ath_a"], ["ath_a"]]);
  });
});

describe("a saved conversation that used sample facts (vision engine G-15)", () => {
  it("a new thread starts unmarked; once marked, every later question in it reads the mark", async () => {
    const m = memoryStore();
    const first = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("How fast was Adam on Saturday?"),
      special,
    });
    expect(first.sample).toBe(false);
    // The first answer used the demo engine's numbers: the thread is marked.
    const marks = sampleMarks(true, first.sample);
    expect(marks).toEqual({ block: true, markThread: true });
    if (marks.markThread) await m.store.markSample(first.threadId);
    await m.store.append(first.threadId, answerMessage({ status: "done", text: "7.2 m/s" }));

    const next = await beginThreadTurn(m.store, {
      t: "ask",
      threadId: first.threadId,
      locale: "en",
      parsed: parsed("And how far did he run?"),
      special,
    });
    expect(next.sample).toBe(true);
    // A later question that called no video tool still carries the block; the mark stays set.
    expect(sampleMarks(false, next.sample)).toEqual({ block: true, markThread: false });

    const again = await beginThreadTurn(m.store, {
      t: "regenerate",
      threadId: first.threadId,
      locale: "en",
      parsed: null,
      special,
    });
    expect(again.sample).toBe(true);
  });

  it("a thread that never used sample facts carries no block", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("Who trains on Tuesday?"),
      special,
    });
    expect(sampleMarks(false, t.sample)).toEqual({ block: false, markThread: false });
    const next = await beginThreadTurn(m.store, {
      t: "ask",
      threadId: t.threadId,
      locale: "en",
      parsed: parsed("And on Thursday?"),
      special,
    });
    expect(next.sample).toBe(false);
  });
});

describe("a question's attachments (ACA-1513)", () => {
  it("are kept with the question as file ids and re-sent by a regenerate", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("What does this drill need?"),
      special,
      attachmentIds: ["fil_a", "fil_b"],
    });
    expect(t.attachmentIds).toEqual(["fil_a", "fil_b"]);
    expect(m.msgs[0]).toMatchObject({ role: "user", attachmentIds: ["fil_a", "fil_b"] });
    await m.store.append(t.threadId, answerMessage({ status: "done", text: "Four cones." }));
    const again = await beginThreadTurn(m.store, {
      t: "regenerate",
      threadId: t.threadId,
      locale: "en",
      parsed: null,
      special,
    });
    expect(again.attachmentIds).toEqual(["fil_a", "fil_b"]);
  });

  it("a refused question keeps none (C6)", async () => {
    const m = memoryStore();
    const t = await beginThreadTurn(m.store, {
      t: "ask",
      locale: "en",
      parsed: parsed("Read his medical report"),
      special,
      attachmentIds: ["fil_a"],
    });
    expect(t).toMatchObject({ refused: true, attachmentIds: [] });
    expect(m.msgs[0]?.attachmentIds).toEqual([]);
  });

  it("an answer never carries attachments", () => {
    expect(answerMessage({ status: "done", text: "ok" })).not.toHaveProperty("attachmentIds");
  });
});
