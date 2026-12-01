import assert from "node:assert/strict";
import { test } from "node:test";

import type { LedgerEntry } from "../answer-ledger.function.ts";
import { createMemoryStore, META } from "../outbox-store.function.ts";
import { ledgerFor } from "../visit-ledger.function.ts";

const entry = (key: string, o: Partial<LedgerEntry> = {}): LedgerEntry => ({
  key,
  itemKey: "a",
  kind: "answer",
  seq: 1,
  at: "2026-11-17T10:00:00.000Z",
  value: { kind: "scan", code: "LIC-1" },
  outcome: "not_seen",
  files: 0,
  by: { id: "o1", name: { en: "Inspector" } },
  ...o,
});

test("an entry is kept in the store and read back by another handle of the same store", async () => {
  const store = createMemoryStore();
  await ledgerFor(store, "o1", "v1").add(entry("k1"));
  const stored = await store.getMeta<{ entries: LedgerEntry[] }>(META.answers("o1", "v1"));
  assert.equal(stored?.entries.length, 1);
  // A new store has no memory of the handle: it reads what was kept.
  const handle = ledgerFor(createMemoryStore(), "o1", "v1");
  assert.equal(handle.get(), null);
});

test("two quick answers never overwrite each other", async () => {
  const store = createMemoryStore();
  const handle = ledgerFor(store, "o1", "v2");
  await Promise.all([handle.add(entry("k1")), handle.add(entry("k2", { itemKey: "b" }))]);
  const stored = await store.getMeta<{ entries: LedgerEntry[] }>(META.answers("o1", "v2"));
  assert.deepEqual(stored?.entries.map((e) => e.key).sort(), ["k1", "k2"]);
});

test("listeners hear every change, a removed entry leaves the store, the server's outcome replaces the phone's", async () => {
  const store = createMemoryStore();
  const handle = ledgerFor(store, "o1", "v3");
  let heard = 0;
  const off = handle.subscribe(() => (heard += 1));
  await handle.add(entry("k1"));
  await handle.setOutcome("k1", "met");
  assert.equal(handle.get()?.entries[0]!.outcome, "met");
  await handle.remove("k1");
  assert.equal(handle.get()?.entries.length, 0);
  assert.ok(heard >= 3);
  off();
  const stored = await store.getMeta<{ entries: LedgerEntry[] }>(META.answers("o1", "v3"));
  assert.equal(stored?.entries.length, 0);
});

test("the ledger of a visit is kept under a key that ends with the official, so signing out forgets it", () => {
  assert.ok(META.answers("o1", "v1").endsWith(":o1"));
  assert.ok(META.visitPack("o1", "v1").endsWith(":o1"));
});

test("the same store, official and visit give the same handle", () => {
  const store = createMemoryStore();
  assert.equal(ledgerFor(store, "o1", "v1"), ledgerFor(store, "o1", "v1"));
  assert.notEqual(ledgerFor(store, "o1", "v1"), ledgerFor(store, "o2", "v1"));
});

test("words the server refused for naming a person are blanked in the stored ledger, the rest of the entry stays", async () => {
  const store = createMemoryStore();
  const handle = ledgerFor(store, "o1", "v3");
  await handle.add(
    entry("k1", {
      value: { kind: "text", text: "Call Ahmed's father" },
      note: "Ahmed was shouting",
      reason: "Ahmed's father",
      outcome: "met",
    }),
  );
  await handle.add(entry("k2", { value: { kind: "text", text: "A clean answer" } }));
  await handle.blankWords("k1");
  await handle.blankWords("missing");
  const stored = await store.getMeta<{ entries: LedgerEntry[] }>(META.answers("o1", "v3"));
  const [first, second] = stored!.entries;
  assert.deepEqual(first!.value, { kind: "text", text: "" });
  assert.equal("note" in first!, false);
  assert.equal("reason" in first!, false);
  assert.equal(first!.outcome, "met");
  assert.equal(JSON.stringify(stored).includes("Ahmed"), false);
  assert.deepEqual(second!.value, { kind: "text", text: "A clean answer" });
});
