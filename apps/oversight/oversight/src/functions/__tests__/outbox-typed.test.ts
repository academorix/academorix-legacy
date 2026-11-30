import assert from "node:assert/strict";
import { test } from "node:test";

// The demo's simulated proofs: a production build has none (`src/functions/demo/device-proofs.function.ts`).
import "../demo/device-proofs.function.ts";

import type {
  ChecklistPackItem,
  FileRef,
  ItemAnswer,
  VisitChecklist,
} from "@academorix/oversight-api";

import {
  canRetry,
  enqueueDraft,
  markSent,
  pickNext,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";
import { closeDraft, evidenceDraft, findingDraft, typedDraft } from "../outbox-draft.function.ts";
import {
  createSender,
  photoRefs,
  withEvidence,
  writeFor,
  type SendApi,
} from "../outbox-send.function.ts";
import { createMemoryStore } from "../outbox-store.function.ts";
import { reasonWordOf } from "../outbox-words.function.ts";
import { overlayVisit } from "../visit-overlay.function.ts";

let counter = 0;
const env = { ownerId: "o1", newId: () => `id${(counter += 1)}-abcdef` };
const checklist = {
  inspection: { id: "v1", date: "2026-11-17", academy: { id: "a1", name: { en: "Elite" } } },
  state: "in_progress",
  sections: [
    {
      key: "facilities",
      items: [{ id: "exit", textKey: "exit", answer: null, photoList: [], source: "on_site" }],
    },
  ],
  findings: [],
  severityRules: [{ severity: "major", replyDays: 14 }],
  totals: { items: 1, answered: 0, fromRecords: 0, openFindings: 0 },
} as unknown as VisitChecklist;
const packItem = {
  key: "exit",
  text: { en: "Fire exit clear" },
  type: "photo",
} as unknown as ChecklistPackItem;
const SHA = "b".repeat(64);
const photo = (name = "g.jpg") => ({
  blob: new Blob(["x"]),
  name,
  type: "image/jpeg",
  size: 1,
  sha256: SHA,
});

/** Puts a draft set in a list the way the engine does, one sequence number each. */
let seq = 0;
function put(items: OutboxItem[], drafts: OutboxDraft[]): OutboxItem[] {
  let out = items;
  for (const d of drafts) {
    seq += 1;
    out = enqueueDraft(out, d, seq, 1_700_000_000_000 + seq).items;
  }
  return out;
}
const sentWith = (items: OutboxItem[], id: string, fileId: string): OutboxItem[] =>
  markSent(items, id, 2000, {
    payload: { ...(items.find((i) => i.id === id)!.payload as object), fileId } as OutboxPayload,
  });

test("a typed answer is one item in the visit's lane, with the pack's snapshot and the item's own words", () => {
  const set = typedDraft(env, checklist, packItem, {
    packVersionId: "pv1",
    value: { kind: "yes_no", yes: false },
    outcome: "not_met",
    note: "Seen at 10:15",
    key: "k1",
  });
  assert.equal(set.drafts.length, 1);
  const [d] = set.drafts;
  assert.equal(d!.key, "k1");
  assert.deepEqual(d!.payload, {
    kind: "typed",
    itemKey: "exit",
    packVersionId: "pv1",
    value: { kind: "yes_no", yes: false },
    outcome: "not_met",
    note: "Seen at 10:15",
  });
  assert.deepEqual(d!.subject.label, { en: "Fire exit clear" });
});

test("the call is submitItemAnswer with the device's own sequence number and time", () => {
  const set = typedDraft(env, checklist, packItem, {
    packVersionId: "pv1",
    value: { kind: "count", n: 2 },
    outcome: "met",
    key: "k2",
  });
  const items = put([], set.drafts);
  const call = writeFor(items[0]!, items);
  assert.equal(call?.call, "submitItemAnswer");
  const input = (call as unknown as { input: Record<string, unknown> }).input;
  assert.equal(input.itemKey, "exit");
  assert.equal(input.packVersionId, "pv1");
  assert.equal(input.seq, items[0]!.seq);
  assert.equal(input.capturedAt, items[0]!.capturedAt);
  assert.equal(input.idempotencyKey, "k2");
  assert.equal("note" in input, false);
});

test("a picture answer goes after its photos and names the files that arrived with their fingerprints", () => {
  const set = typedDraft(env, checklist, packItem, {
    packVersionId: "pv1",
    value: { kind: "photo", evidence: [] },
    outcome: "met",
    photos: [photo("a.jpg"), photo("b.jpg")],
    key: "k3",
  });
  assert.equal(set.drafts.length, 3);
  let items = put([], set.drafts);
  const [parent, c1, c2] = items as [OutboxItem, OutboxItem, OutboxItem];
  assert.equal(c1.parentId, parent.id);
  // The lane's next item is the first photo, never the answer.
  assert.equal(pickNext(items, 0, "o1")?.id, c1.id);
  items = sentWith(items, c1.id, "f1");
  assert.equal(pickNext(items, 0, "o1")?.id, c2.id);
  items = sentWith(items, c2.id, "f2");
  assert.equal(pickNext(items, 0, "o1")?.id, parent.id);
  const call = writeFor(items[0]!, items) as unknown as {
    input: { value: { evidence: { fileId: string; sha256: string }[] } };
  };
  assert.deepEqual(call.input.value.evidence, [
    { fileId: "f1", sha256: SHA },
    { fileId: "f2", sha256: SHA },
  ]);
});

test("only a picture answer takes files; every other answer is as it was written", () => {
  const refs = [{ fileId: "f1", sha256: SHA }];
  const text: ItemAnswer = { kind: "text", text: "ok" };
  assert.equal(withEvidence(text, refs), text);
  const v = withEvidence({ kind: "photo", evidence: [] }, refs);
  assert.ok(v.kind === "photo" && v.evidence.length === 1);
  assert.deepEqual(photoRefs([], "none"), []);
});

test("evidence on an item is a photo and then attachEvidence with the file, its fingerprint and the time it was taken", () => {
  const set = evidenceDraft(env, checklist, packItem, { photo: photo(), key: "k4" });
  assert.equal(set.drafts.length, 2);
  let items = put([], set.drafts);
  // The photo goes first: until it has arrived there is nothing to put on the item.
  assert.equal(writeFor(items[0]!, items), null);
  items = sentWith(items, items[1]!.id, "f9");
  const call = writeFor(items[0]!, items) as unknown as {
    call: string;
    input: Record<string, unknown>;
  };
  assert.equal(call.call, "attachEvidence");
  assert.equal(call.input.fileId, "f9");
  assert.equal(call.input.sha256, SHA);
  assert.equal(call.input.itemKey, "exit");
  assert.equal(call.input.capturedAt, items[1]!.capturedAt);
  assert.equal(call.input.idempotencyKey, "k4");
});

test("evidence whose photo did not arrive has nothing to put on the item", () => {
  const set = evidenceDraft(env, checklist, packItem, { photo: photo(), key: "k5" });
  const items = put([], set.drafts);
  assert.equal(writeFor(items[0]!, items), null);
});

test("a finding on a pack item sends only a raise; without the pack the older rule holds", () => {
  const target = { id: "exit", textKey: "", label: { en: "Fire exit clear" } };
  const kept = put(
    [],
    findingDraft(env, checklist, target, {
      severity: "major",
      what: "Blocked",
      key: "f1",
      packVersionId: "pv1",
    }).drafts,
  );
  const keptCall = writeFor(kept[0]!, kept) as unknown as { input: Record<string, unknown> };
  assert.equal(keptCall.input.packVersionId, "pv1");
  assert.equal("severity" in keptCall.input, false);

  const raised = put(
    [],
    findingDraft(env, checklist, target, {
      severity: "critical",
      what: "Blocked\nRaised because: children use it",
      key: "f2",
      packVersionId: "pv1",
      raised: true,
    }).drafts,
  );
  const raisedCall = writeFor(raised[0]!, raised) as unknown as { input: Record<string, unknown> };
  assert.equal(raisedCall.input.severity, "critical");
  assert.equal(raisedCall.input.packVersionId, "pv1");

  const older = put(
    [],
    findingDraft(env, checklist, target, { severity: "minor", what: "x", key: "f3" }).drafts,
  );
  const olderCall = writeFor(older[0]!, older) as unknown as { input: Record<string, unknown> };
  assert.equal(olderCall.input.severity, "minor");
  assert.equal("packVersionId" in olderCall.input, false);
});

test("the sign-off carries the integrity line when there is one", () => {
  const items = put(
    [],
    closeDraft(env, checklist, {
      signature: "signed",
      integrity: { offered: "none" },
      key: "c1",
    }).drafts,
  );
  const call = writeFor(items[0]!, items) as unknown as { input: Record<string, unknown> };
  assert.deepEqual(call.input.integrity, { offered: "none" });
  const plain = put([], closeDraft(env, checklist, { signature: "signed", key: "c2" }).drafts);
  const plainCall = writeFor(plain[plain.length - 1]!, plain) as unknown as {
    input: Record<string, unknown>;
  };
  assert.equal("integrity" in plainCall.input, false);
});

function sender(api: Partial<SendApi>) {
  return createSender({
    api: api as SendApi,
    store: createMemoryStore(),
    upload: async () => ({}) as FileRef,
  });
}

test("the sender keeps the outcome the server derived", async () => {
  const items = put(
    [],
    typedDraft(env, checklist, packItem, {
      packVersionId: "pv1",
      value: { kind: "scan", code: "LIC-1" },
      outcome: "not_seen",
      key: "k6",
    }).drafts,
  );
  const send = sender({
    submitItemAnswer: async () =>
      ({ status: "accepted", outcome: "met", itemKey: "exit", seq: 1, changes: 1 }) as never,
  });
  const result = await send(items[0]!, items, new AbortController().signal);
  assert.equal((result as { payload: { outcome: string } }).payload.outcome, "met");
});

test("a newer answer already on the server is a refusal with its own word, not a silent loss", async () => {
  const items = put(
    [],
    typedDraft(env, checklist, packItem, {
      packVersionId: "pv1",
      value: { kind: "count", n: 1 },
      outcome: "met",
      key: "k7",
    }).drafts,
  );
  const send = sender({
    submitItemAnswer: async () =>
      ({ status: "rejected", reason: "older_than_stored", outcome: null }) as never,
  });
  await assert.rejects(send(items[0]!, items, new AbortController().signal), (e: unknown) => {
    const err = e as { code?: string; reason?: string };
    return err.code === "failed_precondition" && err.reason === "older_than_stored";
  });
});

test("a picture answer whose pictures were all refused is not sent", async () => {
  const items = put(
    [],
    typedDraft(env, checklist, packItem, {
      packVersionId: "pv1",
      value: { kind: "photo", evidence: [] },
      outcome: "met",
      photos: [photo()],
      key: "k8",
    }).drafts,
  );
  let called = false;
  const send = sender({
    submitItemAnswer: async () => {
      called = true;
      return {} as never;
    },
  });
  await assert.rejects(send(items[0]!, items, new AbortController().signal), (e: unknown) => {
    return (e as { reason?: string }).reason === "evidence_required";
  });
  assert.equal(called, false);
});

test("the outbox says the typed refusals in words and does not offer a retry that cannot work", () => {
  const failed = (reason: string): OutboxItem =>
    ({ state: "failed", reason, payload: { kind: "typed" } }) as unknown as OutboxItem;
  for (const word of [
    "evidence_required",
    "pack_version_mismatch",
    "older_than_stored",
    "severity_below_pack",
    "visit_paused",
    "not_started",
  ])
    assert.equal(reasonWordOf(failed(word)), word);
  assert.equal(canRetry(failed("pack_version_mismatch")), false);
  assert.equal(canRetry(failed("older_than_stored")), false);
  assert.equal(canRetry(failed("evidence_required")), false);
  // Resuming or starting the visit makes the same item work.
  assert.equal(canRetry(failed("visit_paused")), true);
  assert.equal(canRetry(failed("not_started")), true);
});

test("an answer by type that waits on the phone shows its outcome on the item and says it is not sent", () => {
  const items = put(
    [],
    typedDraft(env, checklist, packItem, {
      packVersionId: "pv1",
      value: { kind: "yes_no", yes: false },
      outcome: "not_met",
      note: "Blocked",
      key: "k9",
    }).drafts,
  );
  const overlay = overlayVisit(checklist, items, { readAt: 0 });
  const row = overlay.checklist.sections[0]!.items[0]!;
  assert.equal(row.answer, "not_met");
  assert.equal(row.note, "Blocked");
  assert.ok(overlay.pendingItems.has("exit"));
  assert.equal(overlay.unsent, 1);
});

test("a picture put on an item shows in its photos while it waits", () => {
  const items = put(
    [],
    evidenceDraft(env, checklist, packItem, { photo: photo("e.jpg"), key: "k10" }).drafts,
  );
  const overlay = overlayVisit(checklist, items, { readAt: 0 });
  assert.equal(overlay.checklist.sections[0]!.items[0]!.photoList.length, 1);
  assert.ok(overlay.pendingItems.has("exit"));
});
