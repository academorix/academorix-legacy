import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChecklistItem, VisitChecklist, VisitPackItem } from "@academorix/oversight-api";

import { emptyLedger, addEntry, type LedgerEntry } from "../answer-ledger.function.ts";
import {
  buildItemStates,
  composeWhat,
  evidenceStatus,
  isRaise,
  localClosePreview,
  missingByKind,
  previewOf,
  progressOf,
  raisesTo,
  sectionsOf,
  whatBudget,
  WHAT_MAX,
} from "../checklist-items.function.ts";
import type { OutboxItem } from "../outbox.function.ts";

const pack = (o: Partial<VisitPackItem> & Pick<VisitPackItem, "key">): VisitPackItem => ({
  moduleKey: "core",
  section: "facilities",
  standardKey: "facilities.x",
  type: "outcome",
  severity: "major",
  evidence: { when: "never", types: ["photo"], max: 3 },
  gate: false,
  pillar: "facilities",
  weight: 1,
  onFile: false,
  ...o,
});
const row = (id: string, answer: ChecklistItem["answer"], more: Partial<ChecklistItem> = {}) =>
  ({
    id,
    textKey: id,
    source: "on_site",
    fromRecords: false,
    answer,
    photoList: [],
    ...more,
  }) as unknown as ChecklistItem;
const checklist = (rows: ChecklistItem[], findings = 0): VisitChecklist =>
  ({
    inspection: { id: "v1", date: "2026-11-17" },
    sections: [{ key: "facilities", items: rows }],
    findings: Array.from({ length: findings }, () => ({})),
    handshake: { start: "confirmed", close: "not_started" },
  }) as unknown as VisitChecklist;
const entry = (key: string, itemKey: string, o: Partial<LedgerEntry> = {}): LedgerEntry => ({
  key,
  itemKey,
  kind: "answer",
  seq: 1,
  at: "2026-11-17T10:00:00.000Z",
  value: { kind: "outcome", answer: "met" },
  outcome: "met",
  files: 0,
  by: { id: "o1", name: { en: "Inspector" } },
  ...o,
});

test("an item is answered by the device's answer or by what the server holds", () => {
  const items = [pack({ key: "a" }), pack({ key: "b" }), pack({ key: "c" })];
  const ledger = addEntry(
    emptyLedger("v1"),
    entry("k1", "a", { outcome: "not_met", value: { kind: "outcome", answer: "not_met" } }),
  );
  const states = buildItemStates(items, checklist([row("b", "met")]), ledger, []);
  assert.equal(states[0]!.outcome, "not_met");
  assert.equal(states[0]!.answered, true);
  assert.equal(states[1]!.outcome, "met");
  assert.equal(states[1]!.answered, true);
  assert.equal(states[2]!.answered, false);
  assert.deepEqual(progressOf(states), { items: 3, answered: 2 });
});

test("a note or a text is answered with no outcome", () => {
  const items = [pack({ key: "n", type: "note" })];
  const ledger = addEntry(
    emptyLedger("v1"),
    entry("k1", "n", { outcome: null, value: { kind: "note", text: "Seen." } }),
  );
  const [s] = buildItemStates(items, checklist([]), ledger, []);
  assert.equal(s!.answered, true);
  assert.equal(s!.outcome, null);
});

test("a re-check goes to the open findings, sections keep the checklist's order", () => {
  const items = [
    pack({ key: "a", section: "people" }),
    pack({ key: "b", section: "licensing" }),
    pack({
      key: "c",
      section: "facilities",
      recheckOf: { correctiveActionId: "ca1", severity: "major", raisedOn: "2026-10-01" },
    }),
  ];
  const sections = sectionsOf(buildItemStates(items, checklist([]), null, []));
  assert.deepEqual(
    sections.map((s) => s.key),
    ["open_findings", "licensing", "people"],
  );
});

test("files on an item: the older photos, evidence added here and a picture answer's", () => {
  const items = [pack({ key: "a", evidence: { when: "always", types: ["photo"], max: 3 } })];
  const ledger = addEntry(
    addEntry(emptyLedger("v1"), entry("k1", "a", { seq: 1 })),
    entry("k2", "a", {
      kind: "evidence",
      seq: 2,
      value: { kind: "photo", evidence: [] },
      outcome: null,
      files: 1,
    }),
  );
  const [s] = buildItemStates(
    items,
    checklist([row("a", "met", { photoList: [{ name: "x.jpg", state: "clean" }] })]),
    ledger,
    [],
  );
  assert.equal(s!.files, 2);
  assert.equal(evidenceStatus(items[0]!, s!.outcome, s!.files).required, false);
  assert.equal(evidenceStatus(items[0]!, s!.outcome, 0).required, true);
});

test("the evidence status says the rule, the room and whether it is conditional", () => {
  const item = pack({ key: "a", evidence: { when: "when_not_met", types: ["photo"], max: 2 } });
  const met = evidenceStatus(item, "met", 0);
  assert.equal(met.required, false);
  assert.equal(met.conditional, true);
  assert.equal(met.room, true);
  const notMet = evidenceStatus(item, "not_met", 0);
  assert.equal(notMet.required, true);
  assert.equal(notMet.conditional, false);
  assert.equal(evidenceStatus(item, "not_met", 2).room, false);
});

test("the close preview from the phone: unanswered, evidence missing, reason missing", () => {
  const items = [
    pack({ key: "a" }),
    pack({ key: "b", evidence: { when: "when_not_met", types: ["photo"], max: 3 } }),
    pack({ key: "c" }),
    pack({ key: "d" }),
  ];
  let ledger = addEntry(emptyLedger("v1"), entry("k1", "a"));
  ledger = addEntry(
    ledger,
    entry("k2", "b", { value: { kind: "outcome", answer: "not_met" }, outcome: "not_met" }),
  );
  ledger = addEntry(
    ledger,
    entry("k3", "c", {
      value: { kind: "outcome", answer: "not_seen" },
      outcome: "not_seen",
    }),
  );
  const states = buildItemStates(items, checklist([]), ledger, []);
  const p = localClosePreview(states, checklist([], 1));
  assert.equal(p.canClose, false);
  assert.deepEqual(p.missing.map((m) => `${m.itemKey}:${m.kind}`).sort(), [
    "b:evidence_missing",
    "b:finding_missing",
    "c:reason_missing",
    "d:unanswered",
  ]);
  assert.deepEqual(p.totals, { items: 4, answered: 3 });
  assert.equal(p.outcomes.met, 1);
  assert.equal(p.outcomes.not_met, 1);
  assert.equal(p.outcomes.not_seen, 1);
  assert.equal(p.findings, 1);
  assert.equal(p.integrityRequired, true);
  assert.equal(p.handshake, "not_started");
});

test("an item that is not met needs a finding, from the server or waiting on the phone, never a failed one", () => {
  const items = [pack({ key: "b" })];
  const ledger = addEntry(
    emptyLedger("v1"),
    entry("k2", "b", { value: { kind: "outcome", answer: "not_met" }, outcome: "not_met" }),
  );
  const finding = (state: string) =>
    [{ id: "f1", state, payload: { kind: "finding", itemId: "b" } }] as unknown as OutboxItem[];
  const preview = (outbox: OutboxItem[]) =>
    localClosePreview(buildItemStates(items, checklist([]), ledger, outbox), checklist([]))
      .missing.filter((m) => m.kind === "finding_missing")
      .map((m) => m.itemKey);
  assert.deepEqual(preview([]), ["b"]);
  assert.deepEqual(preview(finding("failed")), ["b"]);
  assert.deepEqual(preview(finding("queued")), []);
  assert.deepEqual(preview(finding("sent")), []);
});

test("a visit with everything answered can close", () => {
  const items = [pack({ key: "a" })];
  const ledger = addEntry(emptyLedger("v1"), entry("k1", "a"));
  const p = localClosePreview(buildItemStates(items, checklist([]), ledger, []), checklist([]));
  assert.equal(p.canClose, true);
  assert.deepEqual(p.missing, []);
});

test("the server's preview stands only when nothing waits on the phone", () => {
  const local = localClosePreview([], checklist([]));
  const server = { ...local, canClose: false };
  assert.equal(previewOf(local, server, 0).source, "server");
  assert.equal(previewOf(local, server, 2).source, "device");
  assert.equal(previewOf(local, undefined, 0).source, "device");
});

test("what is missing is grouped by kind, each kind in the pack's order", () => {
  const groups = missingByKind(
    [
      { itemKey: "c", kind: "evidence_missing" },
      { itemKey: "b", kind: "unanswered" },
      { itemKey: "a", kind: "unanswered" },
      { itemKey: "a", kind: "reason_missing" },
    ],
    ["a", "b", "c"],
  );
  assert.deepEqual(groups, [
    { kind: "unanswered", keys: ["a", "b"] },
    { kind: "evidence_missing", keys: ["c"] },
    { kind: "reason_missing", keys: ["a"] },
  ]);
});

test("the inspector can only raise a severity, never lower it", () => {
  assert.deepEqual(raisesTo("minor"), ["major", "critical"]);
  assert.deepEqual(raisesTo("major"), ["critical"]);
  assert.deepEqual(raisesTo("critical"), []);
  assert.equal(isRaise("major", "critical"), true);
  assert.equal(isRaise("major", "major"), false);
  assert.equal(isRaise("major", "minor"), false);
});

test("a raise's reason is written under the finding's words and takes its share of the 500", () => {
  assert.equal(composeWhat(" Gate open ", null), "Gate open");
  const raise = { lead: "Raised because", reason: " Children's exit blocked " };
  assert.equal(
    composeWhat("Gate open", raise),
    "Gate open\nRaised because: Children's exit blocked",
  );
  assert.equal(whatBudget(null), WHAT_MAX);
  const budget = whatBudget(raise);
  assert.ok(budget < WHAT_MAX);
  // The composed text never goes over the limit when the words fit the budget.
  assert.ok(composeWhat("x".repeat(budget), raise).length <= WHAT_MAX);
});

test("nothing waiting: the pending flag follows the outbox", () => {
  const items = [pack({ key: "a" })];
  const ledger = addEntry(emptyLedger("v1"), entry("k1", "a"));
  const waiting = [
    { key: "k1", state: "queued", inspectionId: "v1", parentId: undefined },
  ] as unknown as OutboxItem[];
  assert.equal(buildItemStates(items, checklist([]), ledger, waiting)[0]!.pending, true);
  assert.equal(buildItemStates(items, checklist([]), ledger, [])[0]!.pending, false);
});
