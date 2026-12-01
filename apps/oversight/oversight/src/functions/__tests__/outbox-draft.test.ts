import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChecklistItem, VisitChecklist } from "@academorix/oversight-api";

import {
  answerDraft,
  closeDraft,
  findingDraft,
  noteDraft,
  photoName,
} from "../outbox-draft.function.ts";

let counter = 0;
const env = { ownerId: "o1", newId: () => `id${(counter += 1)}-abcdef` };
const checklist = {
  inspection: { id: "v1", academy: { id: "a1", name: { en: "Elite" } } },
} as unknown as VisitChecklist;
const item = (extra: object = {}) =>
  ({
    id: "i1",
    textKey: "fire_exit",
    photoList: [],
    note: "seen",
    ...extra,
  }) as unknown as ChecklistItem;
const picked = (name = "image.jpg") => ({
  blob: new Blob(["x"]),
  name,
  type: "image/jpeg",
  size: 1,
  sha256: "ab",
});

test("an answer keeps the item's note and says nothing of photos when there are none", () => {
  const set = answerDraft(env, checklist, item(), { answer: "met", key: "k1" });
  assert.equal(set.drafts.length, 1);
  assert.deepEqual(set.drafts[0]!.payload, {
    kind: "answer",
    itemId: "i1",
    answer: "met",
    note: "seen",
  });
  assert.equal(set.drafts[0]!.key, "k1");
  assert.equal(set.drafts[0]!.subject.textKey, "fire_exit");
});

test("a photo is a child of the answer with its own key, and its bytes travel beside it", () => {
  const set = answerDraft(env, checklist, item(), { answer: "met", key: "k2", photos: [picked()] });
  assert.equal(set.drafts.length, 2);
  const [parent, child] = set.drafts as [(typeof set.drafts)[number], (typeof set.drafts)[number]];
  assert.equal(child.parentId, parent.id);
  assert.equal(child.key, "k2:photo:0");
  assert.equal(child.payload.kind, "photo");
  assert.equal(set.blobs[0]!.id, child.id);
  assert.equal(set.blobs[0]!.sha256, "ab");
  // The answer names the photos the item held (none) because a photo is being added.
  assert.deepEqual((parent.payload as { keep?: unknown }).keep, { fileIds: [], names: [] });
});

test("the photos the item holds are kept by file id or by name; a waiting local photo is not 'kept'", () => {
  const held = item({
    photoList: [
      { name: "a.jpg", fileId: "f1", state: "clean" },
      { name: "old.jpg", state: "clean" },
      { name: "wait.jpg", state: "pending" },
    ],
  });
  const set = answerDraft(env, checklist, held, { answer: "met", key: "k3" });
  assert.deepEqual((set.drafts[0]!.payload as { keep?: unknown }).keep, {
    fileIds: ["f1"],
    names: ["old.jpg"],
  });
});

test("a finding, a sign-off and a note carry what the person wrote", () => {
  const f = findingDraft(env, checklist, item(), { severity: "major", what: "Blocked", key: "k4" });
  assert.deepEqual(f.drafts[0]!.payload, {
    kind: "finding",
    itemId: "i1",
    severity: "major",
    what: "Blocked",
  });
  const c = closeDraft(env, checklist, { signature: "signed", representativeNote: "", key: "k5" });
  assert.deepEqual(c.drafts[0]!.payload, { kind: "close", signature: "signed" });
  const note = noteDraft(
    env,
    { inspectionId: "v9", academy: { id: "a2", name: { en: "Other" } as never } },
    { text: "Gate open", photo: picked(), key: "k6" },
  );
  assert.equal(note.drafts[0]!.inspectionId, "v9");
  assert.equal(note.drafts[1]!.payload.kind, "photo");
  assert.equal((note.drafts[1]!.payload as { purpose: string }).purpose, "quick_note_photo");
});

test("a camera's file name cannot repeat on one item", () => {
  assert.equal(photoName("image.jpg", "abcd1234"), "image-abcd.jpg");
  assert.equal(photoName("", "wxyz9999"), "photo-wxyz.jpg");
});
