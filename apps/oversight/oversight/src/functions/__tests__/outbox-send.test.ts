import assert from "node:assert/strict";
import { test } from "node:test";

// The demo's simulated proofs: a production build has none (`src/functions/demo/device-proofs.function.ts`).
import "../demo/device-proofs.function.ts";

import type { FileRef } from "@academorix/oversight-api";

import {
  enqueueDraft,
  markSent,
  type OutboxDraft,
  type OutboxItem,
  type OutboxPayload,
} from "../outbox.function.ts";
import { createSender, uploadKeyOf, writeFor, type SendApi } from "../outbox-send.function.ts";
import { createMemoryStore } from "../outbox-store.function.ts";

const subject = { academyId: "a1", academyName: { en: "Elite" } as never };
let n = 0;
function add(
  items: OutboxItem[],
  payload: OutboxPayload,
  more: Partial<OutboxDraft> = {},
): OutboxItem[] {
  n += 1;
  return enqueueDraft(
    items,
    { id: `i${n}`, ownerId: "o", inspectionId: "v1", key: `key-${n}`, subject, payload, ...more },
    n,
    1000,
  ).items;
}
const photo = (
  name = "g.jpg",
  purpose: "visit_photo" | "quick_note_photo" = "visit_photo",
): OutboxPayload => ({
  kind: "photo",
  purpose,
  name,
  type: "image/jpeg",
  size: 3,
  sha256: "ab",
});

test("each kind is the one call it stands for, with the item's own key", () => {
  const start = add([], { kind: "start" });
  assert.deepEqual(writeFor(start[0]!, start), {
    call: "startVisit",
    input: { inspectionId: "v1", idempotencyKey: start[0]!.key },
  });
  const close = add([], { kind: "close", signature: "declined", representativeNote: "no" });
  assert.deepEqual(writeFor(close[close.length - 1]!, close), {
    call: "closeVisit",
    input: {
      inspectionId: "v1",
      signature: "declined",
      representativeNote: "no",
      idempotencyKey: close[close.length - 1]!.key,
    },
  });
});

test("an answer without photos leaves the item's photos alone", () => {
  const items = add([], { kind: "answer", itemId: "a", answer: "met", note: "ok" });
  const call = writeFor(items[0]!, items);
  assert.equal(call?.call, "answerChecklistItem");
  const input = (call as unknown as { input: Record<string, unknown> }).input;
  assert.equal("photoFileIds" in input, false);
  assert.equal("photos" in input, false);
  assert.equal(input.note, "ok");
});

test("an answer names the photos it kept and the ones that arrived with it, once each", () => {
  let items = add([], {
    kind: "answer",
    itemId: "a",
    answer: "met",
    keep: { fileIds: ["f1"], names: ["old.jpg"] },
  });
  const parent = items[0]!.id;
  items = add(items, photo("new.jpg"), { parentId: parent });
  items = markSent(items, items[1]!.id, 2000, {
    payload: { ...(items[1]!.payload as object), fileId: "f2" } as OutboxPayload,
  });
  const call = writeFor(items[0]!, items) as unknown as {
    input: { photoFileIds: string[]; photos: string[] };
  };
  assert.deepEqual(call.input.photoFileIds, ["f1", "f2"]);
  assert.deepEqual(call.input.photos, ["old.jpg"]);
});

test("a later answer to the same item keeps the photos an earlier one brought", () => {
  let items = add([], { kind: "answer", itemId: "a", answer: "met" });
  const first = items[0]!.id;
  items = add(items, photo(), { parentId: first });
  items = markSent(items, items[1]!.id, 2000, {
    payload: { ...(items[1]!.payload as object), fileId: "f9" } as OutboxPayload,
  });
  items = add(items, { kind: "answer", itemId: "a", answer: "not_met" });
  const later = items.find((i) => i.payload.kind === "answer" && i.payload.answer === "not_met")!;
  const call = writeFor(later, items) as unknown as { input: { photoFileIds: string[] } };
  assert.deepEqual(call.input.photoFileIds, ["f9"]);
});

test("a note takes the file of its photo", () => {
  let items = add([], { kind: "note", text: "Gate" });
  items = add(items, photo("g.jpg", "quick_note_photo"), { parentId: items[0]!.id });
  items = markSent(items, items[1]!.id, 2000, {
    payload: { ...(items[1]!.payload as object), fileId: "f7" } as OutboxPayload,
  });
  const call = writeFor(items[0]!, items) as unknown as { input: { photoFileId?: string } };
  assert.equal(call.input.photoFileId, "f7");
});

test("a photo is uploaded from the bytes on the device and the item learns its file id", async () => {
  const store = createMemoryStore();
  let items = add([], { kind: "note", text: "x" });
  items = add(items, photo(), { parentId: items[0]!.id });
  const child = items[1]!;
  await store.putBlob({ id: child.id, ownerId: "o", blob: new Blob(["abc"]), sha256: "ab" });
  const send = createSender({
    api: {} as SendApi,
    store,
    upload: async () => ({ fileId: "file-1" }) as FileRef,
  });
  const result = await send(child, items, new AbortController().signal);
  assert.equal((result as { payload: { fileId: string } }).payload.fileId, "file-1");
});

test("a photo whose bytes are gone fails for good, by its own word", async () => {
  const store = createMemoryStore();
  let items = add([], { kind: "note", text: "x" });
  items = add(items, photo(), { parentId: items[0]!.id });
  const send = createSender({
    api: {} as SendApi,
    store,
    upload: async () => ({ fileId: "x" }) as FileRef,
  });
  await assert.rejects(send(items[1]!, items, new AbortController().signal), (error: unknown) => {
    const e = error as { code?: string; reason?: string };
    return e.code === "failed_precondition" && e.reason === "photo_missing";
  });
});

test("the sender calls the contract with the item's key and the abort signal", async () => {
  const calls: { call: string; input: Record<string, unknown>; signal?: AbortSignal }[] = [];
  const record =
    (call: string) =>
    async (input: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
      calls.push({ call, input, signal: options?.signal });
      return {} as never;
    };
  const api = {
    startVisit: record("startVisit"),
    answerChecklistItem: record("answerChecklistItem"),
    recordFinding: record("recordFinding"),
    closeVisit: record("closeVisit"),
    saveQuickNote: record("saveQuickNote"),
  } as unknown as SendApi;
  const send = createSender({
    api,
    store: createMemoryStore(),
    upload: async () => ({}) as FileRef,
  });
  const items = add([], { kind: "finding", itemId: "b", severity: "major", what: "Exit blocked" });
  const controller = new AbortController();
  await send(items[0]!, items, controller.signal);
  assert.equal(calls[0]!.call, "recordFinding");
  assert.equal(calls[0]!.input.idempotencyKey, items[0]!.key);
  assert.equal(calls[0]!.signal, controller.signal);
});

test("an evidence item whose picture never arrived fails in words and makes no call, never marked sent", async () => {
  let items = add([], { kind: "evidence", itemKey: "k1" });
  items = add(items, photo(), { parentId: items[0]!.id });
  // The check refused the picture: the photo item is failed, the evidence item is next.
  const refused = items.map((i) =>
    i.parentId ? { ...i, state: "failed" as const, reason: "photo_refused" } : i,
  );
  const calls: string[] = [];
  const api = new Proxy(
    {},
    {
      get: (_target, name) => async () => {
        calls.push(String(name));
      },
    },
  ) as unknown as SendApi;
  const send = createSender({
    api,
    store: createMemoryStore(),
    upload: async () => ({}) as FileRef,
  });
  await assert.rejects(
    send(refused[0]!, refused, new AbortController().signal),
    (error: unknown) => {
      const e = error as { code?: string; reason?: string };
      return e.code === "failed_precondition" && e.reason === "evidence_required";
    },
  );
  assert.deepEqual(calls, []);
});

test("an evidence item whose picture arrived attaches it", async () => {
  let items = add([], { kind: "evidence", itemKey: "k2" });
  items = add(items, photo(), { parentId: items[0]!.id });
  const arrived = items.map((i) =>
    i.parentId
      ? {
          ...i,
          state: "sent" as const,
          payload: {
            ...(i.payload as Extract<OutboxPayload, { kind: "photo" }>),
            fileId: "file-9",
          },
        }
      : i,
  );
  const calls: string[] = [];
  const api = {
    attachEvidence: async () => {
      calls.push("attachEvidence");
    },
  } as unknown as SendApi;
  const send = createSender({
    api,
    store: createMemoryStore(),
    upload: async () => ({}) as FileRef,
  });
  await send(arrived[0]!, arrived, new AbortController().signal);
  assert.deepEqual(calls, ["attachEvidence"]);
});

test("a photo's upload replays its ticket, except after the signed link ran out: then each try asks for a new one", () => {
  const item = { key: "k1", attempts: 1 };
  assert.equal(uploadKeyOf(item), "k1");
  assert.equal(uploadKeyOf({ ...item, attempts: 3, reason: "offline" }), "k1");
  const expired = { ...item, attempts: 2, reason: "expired" };
  assert.equal(uploadKeyOf(expired), "k1:2");
  // The same try repeated (a reload mid-send) keeps its key; the next try has another.
  assert.equal(uploadKeyOf({ ...expired }), uploadKeyOf(expired));
  assert.notEqual(uploadKeyOf({ ...expired, attempts: 3 }), uploadKeyOf(expired));
});
