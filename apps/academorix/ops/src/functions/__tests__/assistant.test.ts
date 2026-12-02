import assert from "node:assert/strict";
import { test } from "node:test";

import {
  callFor,
  cardProblems,
  initialEdits,
  isDanger,
  lastTurn,
  QUESTION_MAX,
  REPLY_MAX,
  visibleCards,
  type AssistCard,
} from "../assistant.function.ts";

const card = (over: Partial<AssistCard>): AssistCard => ({
  kind: "trial",
  academyId: "ten_1",
  days: 14,
  plan: null,
  note: null,
  reason: "Owner is waiting on a bank transfer",
  ...over,
});

test("a card starts from the AI's drafts", () => {
  assert.deepEqual(initialEdits(card({})), {
    reason: "Owner is waiting on a bank transfer",
    days: "14",
    note: "",
  });
  assert.deepEqual(initialEdits(card({ kind: "note", days: null, note: "Called the owner" })), {
    reason: "Owner is waiting on a bank transfer",
    days: "",
    note: "Called the owner",
  });
});

test("nothing is called until the edits are valid", () => {
  const c = card({});
  assert.deepEqual(cardProblems(c, { reason: "short", days: "14", note: "" }), ["reason"]);
  assert.equal(callFor(c, { reason: "short", days: "14", note: "" }), null);
  assert.deepEqual(cardProblems(c, { reason: "a long enough reason", days: "91", note: "" }), [
    "days",
  ]);
  assert.deepEqual(cardProblems(c, { reason: "a long enough reason", days: "2.5", note: "" }), [
    "days",
  ]);
  const note = card({ kind: "note", days: null, note: "x" });
  assert.deepEqual(cardProblems(note, { reason: "", days: "", note: "  " }), ["note"]);
  // A note needs no reason: its endpoint takes none.
  assert.deepEqual(cardProblems(note, { reason: "", days: "", note: "Called" }), []);
});

test("a confirmed card calls the action's own hook, for the chosen academy, marked as AI suggested", () => {
  const e = (over: Partial<{ reason: string; days: string; note: string }> = {}) => ({
    reason: "  The owner asked for this  ",
    days: "7",
    note: "",
    ...over,
  });
  assert.deepEqual(callFor(card({}), e()), {
    hook: "tenant",
    input: {
      kind: "trial",
      id: "ten_1",
      reason: "The owner asked for this",
      days: 7,
      origin: "assistant",
    },
  });
  assert.deepEqual(callFor(card({ kind: "plan", days: null, plan: "pro" }), e()), {
    hook: "tenant",
    input: {
      kind: "plan",
      id: "ten_1",
      reason: "The owner asked for this",
      plan: "pro",
      origin: "assistant",
    },
  });
  assert.deepEqual(callFor(card({ kind: "note", days: null }), e({ note: " Called " })), {
    hook: "tenant",
    input: { kind: "note", id: "ten_1", body: "Called", origin: "assistant" },
  });
  assert.deepEqual(callFor(card({ kind: "suspend", days: null }), e()), {
    hook: "suspend",
    input: { id: "ten_1", suspend: true, reason: "The owner asked for this", origin: "assistant" },
  });
  assert.deepEqual(callFor(card({ kind: "reinstate", days: null }), e()), {
    hook: "suspend",
    input: { id: "ten_1", suspend: false, reason: "The owner asked for this", origin: "assistant" },
  });
  assert.deepEqual(callFor(card({ kind: "live", days: null }), e()), {
    hook: "live",
    input: { id: "ten_1", reason: "The owner asked for this", origin: "assistant" },
  });
  // A plan card with no plan never calls.
  assert.equal(callFor(card({ kind: "plan", days: null, plan: null }), e()), null);
});

test("a card the operator may no longer use is hidden", () => {
  const cards = [card({}), card({ kind: "suspend", days: null })];
  assert.deepEqual(
    visibleCards(cards, ["support"]).map((c) => c.kind),
    ["suspend"],
  );
  assert.deepEqual(visibleCards(cards, []), []);
  assert.equal(isDanger("suspend"), true);
  assert.equal(isDanger("trial"), false);
});

test("a follow-up keeps the last question and the reply, within the server's bounds", () => {
  assert.deepEqual(lastTurn("  Extend the trial?  ", " Yes, two weeks. "), {
    question: "Extend the trial?",
    reply: "Yes, two weeks.",
  });
  const long = lastTurn("q".repeat(QUESTION_MAX + 10), "r".repeat(REPLY_MAX + 10));
  assert.ok(long);
  assert.equal(long.question.length, QUESTION_MAX);
  assert.equal(long.reply.length, REPLY_MAX);
  // Nothing to follow up: no question asked, or an answer with no words.
  assert.equal(lastTurn(null, "Yes"), null);
  assert.equal(lastTurn("Extend?", ""), null);
  assert.equal(lastTurn("Extend?", undefined), null);
});
