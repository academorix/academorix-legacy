import assert from "node:assert/strict";
import { test } from "node:test";

import {
  enqueueDraft,
  markFailed,
  withoutWords,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";

/*
 * What the server refused for its words (a person named, or text where none is taken) is final, so the phone must
 * not keep those words until somebody discards the item.
 */

const subject = { academy: "Elite", inspector: "i1" } as unknown as OutboxDraft["subject"];

function itemOf(payload: OutboxPayload): OutboxItem[] {
  const draft: OutboxDraft = {
    id: "x1",
    ownerId: "o1",
    inspectionId: "v1",
    key: "k1",
    subject,
    payload,
  };
  return enqueueDraft([], draft, 1, 1_700_000_000_000).items;
}

test("an incident's note is taken out, and the structured fields stay", () => {
  const payload: OutboxPayload = {
    kind: "incident",
    incident: {
      kind: "injury",
      at: "2026-11-17T09:15:00.000Z",
      actionTaken: ["first_aid_given"],
      involved: ["athlete"],
      where: "pitch",
      note: "Call the father.",
    },
  };
  const out = withoutWords(payload);
  assert.equal(out.kind, "incident");
  if (out.kind !== "incident") return;
  assert.equal("note" in out.incident, false);
  assert.deepEqual(out.incident.actionTaken, ["first_aid_given"]);
  assert.equal(out.incident.where, "pitch");
});

test("what was seen, a note and an answer's words are blanked, and the rest of the item is kept", () => {
  const finding = withoutWords({
    kind: "finding",
    itemId: "exit",
    severity: "major",
    what: "Ahmed's father was shouting",
  } as unknown as OutboxPayload);
  assert.equal((finding as { what: string }).what, "");
  assert.equal((finding as { severity: string }).severity, "major");

  assert.equal((withoutWords({ kind: "note", text: "words" }) as { text: string }).text, "");

  const answer = withoutWords({ kind: "answer", itemId: "exit", answer: "met", note: "words" });
  assert.equal("note" in answer, false);
  assert.equal((answer as { answer: string }).answer, "met");

  const close = withoutWords({
    kind: "close",
    signature: "signed",
    representativeNote: "words",
  } as unknown as OutboxPayload);
  assert.equal("representativeNote" in close, false);
});

test("a typed answer loses the words of its text, note and reasons, and keeps its other values", () => {
  const typed = (value: unknown) =>
    withoutWords({
      kind: "typed",
      itemKey: "exit",
      packVersionId: "pv1",
      value,
      outcome: null,
      note: "words",
    } as unknown as OutboxPayload) as unknown as { value: Record<string, unknown>; note?: string };

  assert.equal("note" in typed({ kind: "yes_no", yes: true }), false);
  assert.equal(typed({ kind: "text", text: "words" }).value.text, "");
  assert.equal(typed({ kind: "note", text: "words" }).value.text, "");
  assert.equal(
    "reason" in typed({ kind: "outcome", answer: "not_met", reason: "words" }).value,
    false,
  );
  assert.equal(
    "reason" in typed({ kind: "on_file", state: "disputed", reason: "words" }).value,
    false,
  );
  assert.equal(
    typed({ kind: "outcome", answer: "not_met", reason: "words" }).value.answer,
    "not_met",
  );
  assert.deepEqual(typed({ kind: "number", n: 4, unit: "m" }).value, {
    kind: "number",
    n: 4,
    unit: "m",
  });
});

test("a payload with no words is returned as it is", () => {
  const pause: OutboxPayload = { kind: "pause", reason: "break" };
  assert.equal(withoutWords(pause), pause);
  const start: OutboxPayload = { kind: "start" };
  assert.equal(withoutWords(start), start);
});

test("markFailed forgets the words of a refusal about words, and only of those", () => {
  const base = itemOf({ kind: "note", text: "Ahmed's phone number" });
  const person = markFailed(base, "x1", { reason: "person_in_text" });
  assert.equal(person[0]!.state, "failed");
  assert.equal(person[0]!.reason, "person_in_text");
  assert.equal((person[0]!.payload as { text: string }).text, "");

  const noText = markFailed(base, "x1", { reason: "text_not_accepted" });
  assert.equal((noText[0]!.payload as { text: string }).text, "");

  // A failure that may pass keeps the words: the person will press Retry and they must still be there.
  const transient = markFailed(base, "x1", { reason: "unavailable" });
  assert.equal((transient[0]!.payload as { text: string }).text, "Ahmed's phone number");
});
