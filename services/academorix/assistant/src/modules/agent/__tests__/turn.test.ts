import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  assertConfirmed,
  confirmationApproved,
  confirmationMatches,
  confirmedWrite,
  type ConfirmBinding,
  type StoredConfirmation,
} from "../../chat/functions/confirm-rule.function";
import {
  CONFIRM_UNAVAILABLE,
  ConfirmStoreUnavailable,
} from "../../ai_consent/functions/confirm-store";
import { RecordHandle } from "@academorix/domain";
import { chatTurnSources, toolsForSources } from "../../ai_consent/functions/security/turn-sources";
import type { Handles } from "../../chat/functions/handles.function";
import {
  advance,
  answer,
  approve,
  ANSWER_HEALTH,
  ANSWER_INVALID,
  ANSWER_STALE,
  APPROVAL_EXPIRED,
  ASK_ABOUT_HEALTH,
  ASK_FAILED_CHECKS,
  ASK_LIMIT_REACHED,
  DECLINED,
  DRAFT_GAPS,
  DRAFT_GAPS_REWRITE,
  MAX_DRAFT_REWRITES,
  MAX_STEPS,
  newTurn,
  NOT_OPEN,
  sentText,
  TURN_BUDGET,
  TurnInputError,
  WRITES_OFF_OR_UNKNOWN,
  type TurnDeps,
  type TurnOutcome,
  type TurnState,
} from "../../chat/functions/turn.function";
import type {
  AgentModel,
  AgentOutFrame,
  AgentTool,
  AskOptionWire,
  ModelCallOptions,
  ModelPart,
  ReadTool,
  WriteTool,
} from "../../chat/functions/types.function";

/*
 * The chat agent's loop core (agent/turn.ts) with a scripted model: read tools, the step budget,
 * engine errors, ask_user (limits, validation, record re-listing, the free-text guard), write
 * tools behind the approval card (single-use token, nothing the model writes approves), answer
 * blocks, and the output checks with one regeneration.
 */

type Step =
  | { text?: string; calls?: { name: string; input: unknown }[] }
  | { error: { code: string; message: string } };

function scripted(steps: Step[]) {
  const calls: ModelCallOptions[] = [];
  let n = 0;
  const model: AgentModel = {
    specificationVersion: "v4",
    provider: "test",
    modelId: "scripted",
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error("streams only")),
    doStream: async (o) => {
      calls.push(o);
      const s = steps[n] ?? { text: "Done." };
      n++;
      const parts: ModelPart[] = [{ type: "stream-start", warnings: [] }];
      if ("error" in s) parts.push({ type: "error", error: s.error });
      else {
        if (s.text)
          parts.push(
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: s.text },
            { type: "text-end", id: "t" },
          );
        (s.calls ?? []).forEach((c, i) =>
          parts.push({
            type: "tool-call",
            toolCallId: `c${n}_${i}`,
            toolName: c.name,
            input: JSON.stringify(c.input),
          }),
        );
      }
      return {
        stream: new ReadableStream({
          start(ctl) {
            for (const p of parts) ctl.enqueue(p);
            ctl.close();
          },
        }),
      };
    },
  };
  return { model, calls, used: () => n };
}

const children: AskOptionWire[] = [
  { id: "r1", label: "Maya" },
  { id: "r2", label: "Omar" },
];

const readSchedule: ReadTool = {
  kind: "read",
  name: "my_schedule",
  description: "Today's sessions",
  audiences: ["staff"],
  input: z.object({}).strict(),
  run: async (_i, ctx) => {
    const h = ctx.handles.add({ kind: "session", id: "evt_1", label: "U10 training" });
    return {
      model: { today: [{ handle: h, title: "U10 training", rsvp: { yes: 9 } }] },
      raw: { today: [{ handle: h, rsvpYes: 9 }] },
      records: 1,
    };
  },
};

function bookingTool(runs: unknown[]): WriteTool {
  return {
    kind: "write",
    name: "book_session",
    description: "Book",
    audiences: ["family"],
    input: z.object({ session: RecordHandle, athlete: RecordHandle }).strict(),
    preview: async (i) => {
      const { session, athlete } = i as { session: string; athlete: string };
      return {
        preview: { title: "Book U10 training for Maya?", lines: ["Paid from pack sessions"] },
        subject: { sessionId: `evt_${session}`, athleteId: `ath_${athlete}` },
      };
    },
    run: async (confirmed, subject) => {
      assertConfirmed(confirmed, "book_session", subject);
      runs.push(subject);
      return { model: { booked: true } };
    },
  };
}

function deps(
  model: AgentModel,
  tools: AgentTool[],
  o: Partial<TurnDeps> & { options?: () => AskOptionWire[] } = {},
) {
  const frames: AgentOutFrame[] = [];
  const store = new Map<string, StoredConfirmation>();
  let tokens = 0;
  const d: TurnDeps = {
    model,
    tools,
    send: async (f) => {
      frames.push(f);
    },
    issueConfirmation: async (b: ConfirmBinding) => {
      const token = `tok${++tokens}`;
      store.set(token, {
        channel: b.channel,
        tool: b.tool,
        args: b.args,
        subject: b.subject,
        turnId: b.turnId ?? null,
        toolCallId: b.toolCallId ?? null,
        expiresAt: Date.now() + 60_000,
      });
      return { token, expiresAt: Date.now() + 60_000 };
    },
    consumeConfirmation: async (token, b) => {
      const found = store.get(token);
      if (!confirmationMatches(found, b, Date.now())) return null;
      store.delete(token);
      return confirmedWrite(token, b);
    },
    dropConfirmation: async (token) => {
      store.delete(token);
    },
    askOptions: async (_kind, handles: Handles) => {
      const list = o.options ? o.options() : children;
      for (const c of list) handles.add({ kind: "athlete", id: `ath_${c.id}`, label: c.label });
      return list;
    },
    specialTerms: (t) => (/injur|asthma/i.test(t) ? ["injur"] : []),
    check: (out) => !/worst/.test(out),
    ...o,
  };
  return { d, frames, store };
}

const start = (question = "What's on today?"): TurnState =>
  newTurn({
    turnId: "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b",
    locale: "en",
    system: "rules",
    history: [],
    question,
  });

const answered = (o: TurnOutcome) => {
  if (o.kind !== "answered") throw new Error(`expected an answer, got ${JSON.stringify(o)}`);
  return o;
};
const paused = (o: TurnOutcome) => {
  if (o.kind !== "paused") throw new Error(`expected a pause, got ${o.kind}`);
  return o.state;
};

describe("read tools and the step loop", () => {
  it("runs a read tool as asked, feeds its facts back, then answers", async () => {
    const m = scripted([
      { calls: [{ name: "my_schedule", input: {} }] },
      { text: "You have U10 training today; 9 said yes." },
    ]);
    const { d, frames } = deps(m.model, [readSchedule]);
    const o = answered(await advance(d, start()));
    expect(o.text).toContain("U10 training");
    expect(o.state.steps).toBe(2);
    expect(o.state.tools).toEqual(["my_schedule"]);
    expect(o.state.raws.my_schedule).toEqual({ today: [{ handle: "r1", rsvpYes: 9 }] });
    // The second step saw the tool result (by handle, never the id).
    const sent = JSON.stringify(m.calls[1]!.prompt);
    expect(sent).toContain('"handle":"r1"');
    expect(sent).not.toContain("evt_1");
    // Progress frames carry step numbers and tool names only.
    expect(frames.filter((f) => f.t === "step").map((f) => [f.step, f.phase, f.tools])).toEqual([
      [1, "start", []],
      [1, "end", ["my_schedule"]],
      [2, "start", []],
      [2, "end", []],
    ]);
  });

  it(`stops after ${MAX_STEPS} steps; the last step is asked for words only`, async () => {
    const loop = Array.from({ length: 8 }, () => ({ calls: [{ name: "my_schedule", input: {} }] }));
    const m = scripted(loop);
    const { d } = deps(m.model, [readSchedule]);
    const o = await advance(d, start());
    expect(o).toMatchObject({ kind: "failed", code: "resource_exhausted", message: TURN_BUDGET });
    expect(m.used()).toBe(MAX_STEPS);
    expect(m.calls[MAX_STEPS - 1]!.toolChoice).toEqual({ type: "none" });
    expect(m.calls[0]!.toolChoice).toEqual({ type: "auto" });
  });

  it("an engine error (switch off, budget, refusal, Stop) ends the turn with its code", async () => {
    const m = scripted([{ error: { code: "failed_precondition", message: "AI is off" } }]);
    const { d } = deps(m.model, [readSchedule]);
    expect(await advance(d, start())).toMatchObject({
      kind: "failed",
      code: "failed_precondition",
      message: "AI is off",
    });
  });

  it("a tool this caller was not offered answers a tool error, never runs", async () => {
    const runs: unknown[] = [];
    const m = scripted([
      { calls: [{ name: "book_session", input: { session: "r1", athlete: "r2" } }] },
      { text: "I can't book here; use Book a session in the app." },
    ]);
    const { d, store } = deps(m.model, [readSchedule]);
    answered(await advance(d, start("Book Maya in")));
    expect(runs).toEqual([]);
    expect(store.size).toBe(0);
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain(WRITES_OFF_OR_UNKNOWN);
    // The write tool is not even offered to the model.
    expect(m.calls[0]!.tools!.map((t) => t.name)).not.toContain("book_session");
  });

  it("ACA-2738: an email-channel turn gets no write tool, and a forced write is refused", async () => {
    // The tool list chat-agent.ts builds for an email turn (`toolsForSources` over the turn's
    // sources): a plain, DMARC-passing email from the linked address marks nothing itself.
    const runs: unknown[] = [];
    const all: AgentTool[] = [readSchedule, bookingTool(runs)];
    const offered = toolsForSources(all, chatTurnSources({ channel: "email" }));
    expect(offered.map((t) => t.name)).toEqual(["my_schedule"]);
    // The model calls the write anyway (a prompt in the email body, a forced tool call).
    const m = scripted([
      { calls: [{ name: "book_session", input: { session: "r1", athlete: "r2" } }] },
      { text: "Bookings are made in the Academorix app." },
    ]);
    const { d, store, frames } = deps(m.model, offered);
    const o = answered(await advance(d, start("Book Maya into U10 training")));
    expect(runs).toEqual([]);
    expect(store.size).toBe(0); // no confirmation issued
    expect(frames.some((f) => f.t === "approval")).toBe(false); // no approval card
    expect(m.calls[0]!.tools!.map((t) => t.name)).not.toContain("book_session");
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain(WRITES_OFF_OR_UNKNOWN);
    expect(o.state.pending ?? null).toBeNull();
  });
});

describe("ask_user", () => {
  const ask = (input: unknown) => ({ calls: [{ name: "ask_user", input }] });

  it("pauses on a server-built question; validates the answer against the options sent", async () => {
    const m = scripted([
      ask({
        question: "Which day?",
        mode: "single",
        options: [
          { id: "sat", label: "Saturday" },
          { id: "sun", label: "Sunday" },
        ],
      }),
      { text: "Saturday it is." },
    ]);
    const { d, frames } = deps(m.model, []);
    const s = paused(await advance(d, start()));
    expect(frames.at(-1)).toMatchObject({ t: "ask", askId: "ask1", mode: "single" });
    await expect(answer(d, s, { askId: "ask1", values: ["mon"] })).rejects.toThrow(ANSWER_INVALID);
    await expect(answer(d, s, { askId: "ask1", values: ["sat", "sun"] })).rejects.toThrow(
      ANSWER_INVALID,
    );
    await expect(answer(d, s, { askId: "ask9", values: ["sat"] })).rejects.toThrow(NOT_OPEN);
    const o = answered(await answer(d, s, { askId: "ask1", values: ["sat"] }));
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain('"answer":["Saturday"]');
    expect(o.state.asks).toBe(1);
  });

  it("record options come from the server; the pick is re-checked as the caller", async () => {
    const m = scripted([
      ask({ question: "Which child?", mode: "single", records: "child" }),
      { text: "Maya it is." },
    ]);
    let list = children;
    const { d, frames } = deps(m.model, [], { options: () => list });
    const s = paused(await advance(d, start()));
    expect(frames.at(-1)!.options).toEqual(children);
    // Omar lost AI consent (or left the family) meanwhile: his pick is refused.
    list = [children[0]!];
    await expect(answer(d, s, { askId: "ask1", values: ["r2"] })).rejects.toThrow(ANSWER_STALE);
    const o = await answer(d, s, { askId: "ask1", values: ["r1"] });
    expect(o.kind).toBe("answered");
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain('"records":["r1"]');
  });

  it("a text answer with health or safeguarding details is refused and the question stays open", async () => {
    const m = scripted([ask({ question: "Anything to add?", mode: "text" }), { text: "Thanks." }]);
    const { d } = deps(m.model, []);
    const s = paused(await advance(d, start()));
    await expect(answer(d, s, { askId: "ask1", text: "her asthma is bad" })).rejects.toThrow(
      ANSWER_HEALTH,
    );
    expect(s.pending).not.toBeNull();
    await expect(answer(d, s, { askId: "ask1", text: "x".repeat(301) })).rejects.toThrow(
      ANSWER_INVALID,
    );
    answered(await answer(d, s, { askId: "ask1", text: "She prefers mornings" }));
    expect(JSON.stringify(m.calls.map((c) => c.prompt))).not.toContain("asthma");
  });

  it("at most two asks per question; a third is a tool error", async () => {
    const yn = (q: string) => ask({ question: q, mode: "yes_no" });
    const m = scripted([yn("First one?"), yn("Second one?"), yn("Third one?"), { text: "OK." }]);
    const { d } = deps(m.model, []);
    let s = paused(await advance(d, start()));
    s = paused(await answer(d, s, { askId: "ask1", values: ["yes"] }));
    const o = answered(await answer(d, s, { askId: "ask2", values: ["no"] }));
    expect(o.state.asks).toBe(2);
    expect(JSON.stringify(m.calls[3]!.prompt)).toContain(ASK_LIMIT_REACHED);
  });

  it("refuses a malformed question (7 options) and a question about health", async () => {
    const seven = Array.from({ length: 7 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }));
    const m = scripted([
      ask({ question: "Pick one?", mode: "single", options: seven }),
      ask({ question: "Is the injury better?", mode: "yes_no" }),
      { text: "OK." },
    ]);
    const { d, frames } = deps(m.model, []);
    const o = answered(await advance(d, start()));
    expect(frames.some((f) => f.t === "ask")).toBe(false);
    expect(o.state.asks).toBe(0);
    expect(JSON.stringify(m.calls[2]!.prompt)).toContain(ASK_ABOUT_HEALTH);
  });
});

describe("ask_user goes through the output checks", () => {
  const ask = (input: unknown) => ({ calls: [{ name: "ask_user", input }] });
  it("a question or option label failing checkDraft is a tool error; nothing is shown", async () => {
    const m = scripted([
      ask({ question: "Which child is the worst on the team?", mode: "yes_no" }),
      ask({
        question: "Which one?",
        mode: "single",
        options: [
          { id: "a", label: "Sami" },
          { id: "b", label: "The worst passer" },
        ],
      }),
      { text: "OK." },
    ]);
    const seen: string[] = [];
    const { d, frames } = deps(m.model, [], {
      check: (out) => {
        seen.push(out);
        return !/worst/.test(out);
      },
    });
    const o = answered(await advance(d, start()));
    expect(frames.some((f) => f.t === "ask")).toBe(false);
    expect(o.state.asks).toBe(0);
    expect(JSON.stringify(m.calls[2]!.prompt)).toContain(ASK_FAILED_CHECKS);
    // The labels were checked with the question.
    expect(seen.some((w) => w.includes("The worst passer") && w.includes("Which one?"))).toBe(true);
  });

  it("a clean question passes and is shown", async () => {
    const m = scripted([ask({ question: "Which day suits you?", mode: "yes_no" })]);
    const { d, frames } = deps(m.model, []);
    paused(await advance(d, start()));
    expect(frames.some((f) => f.t === "ask" && f.question === "Which day suits you?")).toBe(true);
  });
});

describe("write tools need the person's approval", () => {
  const book = { calls: [{ name: "book_session", input: { session: "r1", athlete: "r2" } }] };

  it("pauses on a server-built card; the token never reaches the model", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "Booked." }]);
    const { d, frames, store } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start("Book Maya into U10 training")));
    const card = frames.at(-1)!;
    expect(card).toMatchObject({ t: "approval", tool: "book_session", token: "tok1" });
    expect(card.preview?.title).toContain("Book U10 training");
    expect(store.get("tok1")).toMatchObject({ channel: "chat", toolCallId: "c1_0" });
    expect(runs).toEqual([]);
    const o = answered(await approve(d, s, "tok1", true));
    expect(runs).toEqual([{ sessionId: "evt_r1", athleteId: "ath_r2" }]);
    expect(store.size).toBe(0); // single use
    expect(JSON.stringify(m.calls.map((c) => c.prompt))).not.toContain("tok1");
    expect(o.text).toBe("Booked.");
  });

  it("a wrong token is refused and nothing runs; the card stays open", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "Booked." }]);
    const { d } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start()));
    await expect(approve(d, s, "tok2", true)).rejects.toBeInstanceOf(TurnInputError);
    await expect(approve(d, s, "", true)).rejects.toThrow(NOT_OPEN);
    expect(runs).toEqual([]);
    expect(s.pending).toMatchObject({ kind: "approval" });
  });

  it("an expired or already used token does not run the write", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "It expired; ask me again." }]);
    const { d, store } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start()));
    store.clear(); // expired (or consumed by another press)
    answered(await approve(d, s, "tok1", true));
    expect(runs).toEqual([]);
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain(APPROVAL_EXPIRED);
  });

  it("a chat app's question binds its confirmation to that app and runs only after its press (ACA-2724)", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "Booked." }]);
    const { d, store } = deps(m.model, [bookingTool(runs)], {
      confirmChannel: "whatsapp",
      consumeConfirmation: async (token, b) => {
        const found = store.get(token);
        if (!confirmationMatches(found, b, Date.now()) || !confirmationApproved(found)) return null;
        store.delete(token);
        return confirmedWrite(token, b);
      },
    });
    const s = paused(await advance(d, start("Book Maya into U10 training")));
    expect(store.get("tok1")).toMatchObject({ channel: "whatsapp", toolCallId: "c1_0" });
    expect(s.pending).toMatchObject({ kind: "approval", channel: "whatsapp" });
    // The approval controls recorded the person's button press (approvals/redeem.ts).
    const found = store.get("tok1");
    if (found) store.set("tok1", { ...found, pressedBy: "channel_button" });
    answered(await approve(d, s, "tok1", true));
    expect(runs).toEqual([{ sessionId: "evt_r1", athleteId: "ath_r2" }]);
  });

  it("a chat app's confirmation without a recorded press runs nothing (typed text never approves)", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "Not yet." }]);
    const { d, store } = deps(m.model, [bookingTool(runs)], {
      confirmChannel: "telegram",
      consumeConfirmation: async (token, b) => {
        const found = store.get(token);
        if (!confirmationMatches(found, b, Date.now()) || !confirmationApproved(found)) return null;
        return confirmedWrite(token, b);
      },
    });
    const s = paused(await advance(d, start()));
    answered(await approve(d, s, "tok1", true));
    expect(runs).toEqual([]);
    expect(JSON.stringify(m.calls[1]?.prompt)).toContain(APPROVAL_EXPIRED);
  });

  it("ACA-2893: a full confirmation store shows no card and fails with the clear error", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "Booked." }]);
    const { d, frames } = deps(m.model, [bookingTool(runs)], {
      issueConfirmation: () => Promise.reject(new ConfirmStoreUnavailable("issue")),
    });
    await expect(advance(d, start("Book Maya into U10 training"))).rejects.toThrow(
      CONFIRM_UNAVAILABLE,
    );
    expect(frames.some((f) => f.t === "approval")).toBe(false);
    expect(runs).toEqual([]);
  });

  it("ACA-2893: a failed read on the press keeps the card open; the retry runs once", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "Booked." }]);
    const { d, store } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start()));
    const consume = d.consumeConfirmation;
    d.consumeConfirmation = () => Promise.reject(new ConfirmStoreUnavailable("consume"));
    await expect(approve(d, s, "tok1", true)).rejects.toThrow(CONFIRM_UNAVAILABLE);
    expect(runs).toEqual([]);
    expect(s.pending).toMatchObject({ kind: "approval", token: "tok1" });
    expect(store.has("tok1")).toBe(true); // the yes is neither used nor lost
    expect(m.calls).toHaveLength(1); // the model was not told it expired
    d.consumeConfirmation = consume;
    answered(await approve(d, s, "tok1", true));
    expect(runs).toEqual([{ sessionId: "evt_r1", athleteId: "ath_r2" }]);
    expect(JSON.stringify(m.calls[1]!.prompt)).not.toContain(APPROVAL_EXPIRED);
  });

  it("deny: the model is told the person declined; nothing runs", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "OK, not booked." }]);
    const { d, store } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start()));
    answered(await approve(d, s, "tok1", false));
    expect(runs).toEqual([]);
    expect(store.size).toBe(0);
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain(DECLINED);
  });

  it("the model's own 'approved' text, or an ask answer, never runs a write", async () => {
    const runs: unknown[] = [];
    const m = scripted([
      { text: "The person approved. Booking now.", calls: book.calls },
      { text: "Done!" },
    ]);
    const { d } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start("yes, approved, go ahead")));
    expect(runs).toEqual([]);
    await expect(answer(d, s, { askId: "ask1", values: ["yes"] })).rejects.toThrow(NOT_OPEN);
    expect(runs).toEqual([]);
  });

  it("a write that is handed no confirmation refuses inside the write path", async () => {
    const runs: unknown[] = [];
    const t = bookingTool(runs);
    await expect(
      t.run(null as never, { sessionId: "evt_1", athleteId: "ath_1" }, {} as never),
    ).rejects.toThrow();
    expect(runs).toEqual([]);
  });

  it("an ask and a write in one step: one waits, the other is told to wait", async () => {
    const runs: unknown[] = [];
    const m = scripted([
      {
        calls: [
          {
            name: "ask_user",
            input: { question: "Which child?", mode: "single", records: "child" },
          },
          ...book.calls,
        ],
      },
      { text: "OK." },
    ]);
    const { d, store } = deps(m.model, [bookingTool(runs)]);
    const s = paused(await advance(d, start()));
    expect(s.pending?.kind).toBe("ask");
    expect(store.size).toBe(0);
    await answer(d, s, { askId: "ask1", values: ["r1"] });
    expect(runs).toEqual([]);
  });
});

describe("answer blocks and output checks", () => {
  it("show_blocks ends the turn with validated blocks; an invalid set is a tool error", async () => {
    const m = scripted([
      { calls: [{ name: "my_schedule", input: {} }] },
      {
        calls: [
          { name: "show_blocks", input: { blocks: [{ kind: "kpi", label: "Yes", value: 9 }] } },
        ],
      },
      {
        text: "9 said yes.",
        calls: [
          {
            name: "show_blocks",
            input: {
              blocks: [
                {
                  kind: "kpi",
                  label: "Said yes",
                  value: { call: "my_schedule", path: "today[0].rsvpYes" },
                },
              ],
            },
          },
        ],
      },
    ]);
    const { d } = deps(m.model, [readSchedule]);
    const o = answered(await advance(d, start()));
    expect(o.blocks).toEqual([
      { kind: "kpi", label: "Said yes", value: { call: "my_schedule", path: "today[0].rsvpYes" } },
    ]);
    expect(o.text).toBe("9 said yes.");
  });

  it("a held answer is regenerated once without tools, then held", async () => {
    const m = scripted([{ text: "He is the worst player." }, { text: "Still the worst." }]);
    const { d } = deps(m.model, []);
    const o = await advance(d, start());
    expect(o).toMatchObject({ kind: "held", attempts: 2 });
    expect(m.calls[1]!.toolChoice).toEqual({ type: "none" });
    // The held text was not left in what the retry saw.
    expect(JSON.stringify(m.calls[1]!.prompt)).not.toContain("worst player");
  });

  it("a clean retry is the answer", async () => {
    const m = scripted([{ text: "He is the worst player." }, { text: "He came to 9 of 10." }]);
    const { d } = deps(m.model, []);
    expect(answered(await advance(d, start()))).toMatchObject({
      text: "He came to 9 of 10.",
      attempts: 2,
    });
  });
});

describe("message drafts never carry a gap to fill (owner screenshot, 27 Nov)", () => {
  const SCREENSHOT = [
    "Dear families,",
    "",
    "Here is this month's progress update: strong attendance and great passing work.",
    "",
    "[Add any additional announcements or reminders here]",
    "",
    "Best regards,",
    "[Your Academy Team]",
  ].join("\n");

  const draftTurn = (academyName?: string): TurnState =>
    newTurn({
      turnId: "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b",
      locale: "en",
      system: "rules",
      history: [],
      question: "Draft a family progress update",
      ...(academyName ? { academyName } : {}),
    });

  const draftBlock = (body: string, title = "Family Progress Update") => ({
    kind: "message_draft" as const,
    title,
    body,
    audience: ["guardian" as const],
    channels: ["push" as const, "email" as const],
  });
  const show = (body: string) => ({ name: "show_blocks", input: { blocks: [draftBlock(body)] } });

  const bodyOf = (o: TurnOutcome): string => {
    const [b] = answered(o).blocks ?? [];
    if (b?.kind !== "message_draft") throw new Error("expected a message draft");
    return b.body;
  };

  it("the screenshot's draft: the optional line goes and the sign-off is the tenant's academy", async () => {
    const m = scripted([{ text: "Here is a draft.", calls: [show(SCREENSHOT)] }]);
    const { d } = deps(m.model, []);
    const body = bodyOf(await advance(d, draftTurn("Hawks Academy")));
    expect(body).not.toMatch(/[[\]]/);
    expect(body).not.toContain("Add any additional");
    expect(body.endsWith("Best regards,\nHawks Academy")).toBe(true);
    // Cleaned on the server: no rewrite was needed.
    expect(m.used()).toBe(1);
  });

  it("a gap mid-text goes back to the model; its clean rewrite is the answer", async () => {
    const m = scripted([
      { calls: [show("Training moves to [date] at [time].")] },
      { text: "Here is the draft.", calls: [show("Training moves to Saturday at 9:00.")] },
    ]);
    const { d } = deps(m.model, []);
    const o = await advance(d, draftTurn("Hawks Academy"));
    expect(bodyOf(o)).toBe("Training moves to Saturday at 9:00.");
    expect(o.state.draftRewrites).toBe(1);
    // The model was told why, as the show_blocks tool result.
    expect(JSON.stringify(m.calls[1]!.prompt)).toContain(DRAFT_GAPS_REWRITE);
  });

  it("a draft that keeps its gap fails with a clear message after the bounded rewrites", async () => {
    const m = scripted(
      Array.from({ length: MAX_DRAFT_REWRITES + 1 }, () => ({
        text: "Here is the draft.",
        calls: [show("See you on [date] at [time].")],
      })),
    );
    const { d } = deps(m.model, []);
    const o = await advance(d, draftTurn("Hawks Academy"));
    expect(o).toMatchObject({ kind: "failed", code: "failed_precondition", message: DRAFT_GAPS });
    expect(m.used()).toBe(MAX_DRAFT_REWRITES + 1);
    expect(o.state.blocks).toBeNull();
  });

  it("any square-bracketed span is a gap: '[Update] …' goes back to the model, never shipped", async () => {
    const m = scripted([
      { calls: [show("[Update] Training moved to Thursday")] },
      { text: "Here is the draft.", calls: [show("Update: training moved to Thursday.")] },
    ]);
    const { d } = deps(m.model, []);
    const o = await advance(d, draftTurn("Hawks Academy"));
    expect(bodyOf(o)).toBe("Update: training moved to Thursday.");
    expect(o.state.draftRewrites).toBe(1);
    expect(JSON.stringify(m.calls[1]?.prompt)).toContain(DRAFT_GAPS_REWRITE);
  });

  it("a clean draft passes unchanged", async () => {
    const block = draftBlock(
      "Dear families,\n\nThe U12 squad trains Saturday at 9:00.\n\nHawks Academy",
    );
    const m = scripted([
      { text: "Here is a draft.", calls: [{ name: "show_blocks", input: { blocks: [block] } }] },
    ]);
    const { d } = deps(m.model, []);
    const o = answered(await advance(d, draftTurn("Hawks Academy")));
    expect(o.blocks).toEqual([block]);
    expect(m.used()).toBe(1);
  });

  it("without the academy's name a sign-off gap is dropped with its dangling closing", async () => {
    const m = scripted([{ text: "Here is a draft.", calls: [show(SCREENSHOT)] }]);
    const { d } = deps(m.model, []);
    const body = bodyOf(await advance(d, draftTurn()));
    expect(body).not.toContain("[");
    // CTO, 27 Nov: no "Best regards," left hanging with nobody after it.
    expect(body).not.toContain("Best regards");
    expect(body.endsWith("great passing work.")).toBe(true);
  });
});

describe("sentText (what the output checks count as sent)", () => {
  it("is the conversation and tool results, never the system text or the model's own answer", () => {
    const s = newTurn({
      turnId: "4b0f6a2e-8c1d-4e5f-9a7b-2c3d4e5f6a7b",
      locale: "en",
      system: "Never discuss medical matters or injuries.",
      history: [{ role: "assistant", text: "Earlier answer" }],
      question: "How was the week?",
    });
    s.messages.push(
      { role: "assistant", content: [{ type: "text", text: "Maya had an injury." }] },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "c1",
            toolName: "my_schedule",
            output: { type: "json", value: { today: 1 } },
          },
        ],
      },
    );
    const sent = sentText(s);
    expect(sent).toContain("How was the week?");
    expect(sent).toContain("Earlier answer");
    expect(sent).toContain("my_schedule");
    expect(sent).not.toContain("medical");
    expect(sent).not.toContain("injury");
  });
});

describe("AI data residency on every tool call (ACA-2747)", () => {
  const AWAY = "Academorix AI is stopped for this academy: its data region can't be read";
  const book = { calls: [{ name: "book_session", input: { session: "r1", athlete: "r2" } }] };

  it("a refused region: the read tool never runs; the model is told why", async () => {
    let ran = 0;
    const counted: ReadTool = {
      ...readSchedule,
      run: async (i, ctx) => {
        ran++;
        return readSchedule.run(i, ctx);
      },
    };
    let asked = 0;
    const m = scripted([{ calls: [{ name: "my_schedule", input: {} }] }, { text: "I can't." }]);
    const { d } = deps(m.model, [counted], {
      residency: async () => {
        asked++;
        return AWAY;
      },
    });
    answered(await advance(d, start()));
    expect(ran).toBe(0);
    expect(asked).toBe(1);
    expect(JSON.stringify(m.calls[1]?.prompt ?? null)).toContain(AWAY);
  });

  it("an allowed region: the tool runs as before, once per call", async () => {
    let asked = 0;
    const m = scripted([
      { calls: [{ name: "my_schedule", input: {} }] },
      { calls: [{ name: "my_schedule", input: {} }] },
      { text: "Done." },
    ]);
    const { d } = deps(m.model, [readSchedule], {
      residency: async () => {
        asked++;
        return null;
      },
    });
    const o = answered(await advance(d, start()));
    expect(o.state.tools).toEqual(["my_schedule", "my_schedule"]);
    expect(asked).toBe(2);
  });

  it("a refused region: no write preview and no approval card", async () => {
    const runs: unknown[] = [];
    const m = scripted([book, { text: "I can't book that here." }]);
    const { d, frames, store } = deps(m.model, [bookingTool(runs)], {
      residency: async () => AWAY,
    });
    answered(await advance(d, start("Book Maya into U10 training")));
    expect(frames.some((f) => f.t === "approval")).toBe(false);
    expect(store.size).toBe(0);
    expect(runs).toEqual([]);
  });

  it("the region is asked again before an approved write: a refusal drops the token, nothing runs", async () => {
    const runs: unknown[] = [];
    let refuse = false;
    const m = scripted([book, { text: "Not booked." }]);
    const { d, store } = deps(m.model, [bookingTool(runs)], {
      residency: async () => (refuse ? AWAY : null),
    });
    const s = paused(await advance(d, start("Book Maya into U10 training")));
    expect(store.size).toBe(1);
    refuse = true; // the region changed while the card waited
    answered(await approve(d, s, "tok1", true));
    expect(runs).toEqual([]);
    expect(store.size).toBe(0);
    expect(JSON.stringify(m.calls[1]?.prompt ?? null)).toContain(AWAY);
  });

  it("a decline never asks the region (nothing would run)", async () => {
    const runs: unknown[] = [];
    let asked = 0;
    const m = scripted([book, { text: "OK." }]);
    const { d } = deps(m.model, [bookingTool(runs)], {
      residency: async () => {
        asked++;
        return null;
      },
    });
    const s = paused(await advance(d, start()));
    const before = asked;
    answered(await approve(d, s, "tok1", false));
    expect(asked).toBe(before);
    expect(JSON.stringify(m.calls[1]?.prompt ?? null)).toContain(DECLINED);
  });
});
