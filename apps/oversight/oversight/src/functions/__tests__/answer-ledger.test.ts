import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addEntry,
  changesOf,
  emptyLedger,
  evidenceCountOf,
  historyOf,
  readLedger,
  removeEntry,
  standingOf,
  stateOf,
  type LedgerEntry,
} from "../answer-ledger.function.ts";
import type { OutboxItem } from "../outbox.function.ts";

const entry = (key: string, o: Partial<LedgerEntry> = {}): LedgerEntry => ({
  key,
  itemKey: "a",
  kind: "answer",
  seq: 1,
  at: "2026-11-17T10:00:00.000Z",
  value: { kind: "outcome", answer: "met" },
  outcome: "met",
  files: 0,
  by: { id: "o1", name: { en: "Inspector" } },
  ...o,
});
const box = (key: string, state: OutboxItem["state"]) =>
  ({ key, state, parentId: undefined }) as unknown as OutboxItem;

test("an entry with the same key is one change, not two", () => {
  let l = addEntry(emptyLedger("v1"), entry("k1"));
  l = addEntry(l, entry("k1", { outcome: "not_met" }));
  assert.equal(l.entries.length, 1);
  assert.equal(l.entries[0]!.outcome, "not_met");
  assert.equal(removeEntry(l, "k1").entries.length, 0);
  assert.equal(removeEntry(l, "none"), l);
});

test("an entry is waiting, failed or sent by what the outbox says; one the outbox forgot is sent", () => {
  const e = entry("k1");
  assert.equal(stateOf(e, [box("k1", "queued")]), "waiting");
  assert.equal(stateOf(e, [box("k1", "sending")]), "waiting");
  assert.equal(stateOf(e, [box("k1", "blocked")]), "waiting");
  assert.equal(stateOf(e, [box("k1", "failed")]), "failed");
  assert.equal(stateOf(e, [box("k1", "sent")]), "sent");
  assert.equal(stateOf(e, []), "sent");
});

test("the history says first, outcome changed, or value changed, oldest first", () => {
  let l = emptyLedger("v1");
  l = addEntry(l, entry("k1", { seq: 1, at: "2026-11-17T10:00:00.000Z" }));
  l = addEntry(
    l,
    entry("k2", {
      seq: 2,
      at: "2026-11-17T10:05:00.000Z",
      outcome: "not_met",
      value: { kind: "outcome", answer: "not_met" },
    }),
  );
  l = addEntry(
    l,
    entry("k3", {
      seq: 3,
      at: "2026-11-17T10:09:00.000Z",
      outcome: "not_met",
      value: { kind: "outcome", answer: "not_met", reason: "again" },
    }),
  );
  const h = historyOf(l, "a", []);
  assert.deepEqual(
    h.map((x) => x.change),
    ["first", "outcome", "value"],
  );
  assert.equal(h[1]!.before, "met");
  assert.equal(changesOf(h), 2);
  assert.equal(standingOf(h)?.key, "k3");
});

test("a failed entry is listed but never stands, and is not a change", () => {
  let l = addEntry(emptyLedger("v1"), entry("k1"));
  l = addEntry(l, entry("k2", { seq: 2, at: "2026-11-17T10:05:00.000Z", outcome: "not_met" }));
  const h = historyOf(l, "a", [box("k2", "failed")]);
  assert.equal(h.length, 2);
  assert.equal(h[1]!.state, "failed");
  assert.equal(standingOf(h)?.key, "k1");
  assert.equal(changesOf(h), 0);
});

test("evidence added is listed in the history and counted, and never becomes the answer", () => {
  let l = addEntry(emptyLedger("v1"), entry("k1"));
  l = addEntry(
    l,
    entry("k2", {
      kind: "evidence",
      seq: 2,
      at: "2026-11-17T10:02:00.000Z",
      value: { kind: "photo", evidence: [] },
      outcome: null,
      files: 1,
    }),
  );
  const h = historyOf(l, "a", []);
  assert.equal(h[1]!.change, "evidence");
  assert.equal(evidenceCountOf(h), 1);
  assert.equal(standingOf(h)?.key, "k1");
  assert.equal(changesOf(h), 0);
});

test("an amendment after the close is a change with its reason, ordered by time", () => {
  let l = addEntry(emptyLedger("v1"), entry("k1"));
  l = addEntry(
    l,
    entry("amd1", {
      kind: "amendment",
      seq: 2,
      at: "2026-11-17T15:00:00.000Z",
      outcome: "not_met",
      value: { kind: "outcome", answer: "not_met" },
      reason: "I recorded the wrong exit.",
    }),
  );
  const h = historyOf(l, "a", []);
  assert.equal(h[1]!.kind, "amendment");
  assert.equal(h[1]!.reason, "I recorded the wrong exit.");
  assert.equal(h[1]!.change, "outcome");
});

test("another item's entries are not in the history", () => {
  const l = addEntry(addEntry(emptyLedger("v1"), entry("k1")), entry("k2", { itemKey: "b" }));
  assert.equal(historyOf(l, "a", []).length, 1);
  assert.deepEqual(historyOf(null, "a", []), []);
});

test("a stored ledger is read defensively", () => {
  assert.deepEqual(readLedger(undefined, "v1"), emptyLedger("v1"));
  assert.deepEqual(
    readLedger({ inspectionId: "v2", entries: [entry("k")] }, "v1"),
    emptyLedger("v1"),
  );
  const ok = readLedger({ inspectionId: "v1", entries: [entry("k"), { nonsense: true }] }, "v1");
  assert.equal(ok.entries.length, 1);
});
