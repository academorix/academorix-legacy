import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FOREIGN_UNSENT_MAX_DAYS,
  FOREIGN_UNSENT_MAX_MS,
  foreignUnsentDaysOf,
  isForeignMetaKey,
  planForeignPurge,
  planOwnerPurge,
  type DeviceRows,
} from "../outbox-purge.function.ts";
import { closableStore, createMemoryStore, META } from "../outbox-store.function.ts";

const rows: DeviceRows = {
  items: [
    { id: "mine-sent", ownerId: "o1", state: "sent" },
    { id: "mine-queued", ownerId: "o1", state: "queued" },
    { id: "other-sent", ownerId: "o2", state: "sent" },
    { id: "other-queued", ownerId: "o2", state: "queued" },
    { id: "other-failed", ownerId: "o2", state: "failed" },
    { id: "other-sending", ownerId: "o2", state: "sending" },
    { id: "other-blocked", ownerId: "o2", state: "blocked" },
  ],
  packs: [
    { ownerId: "o1", inspectionId: "v1" },
    { ownerId: "o2", inspectionId: "v2" },
  ],
  metaKeys: ["seq", "home:o1", "home:o2", "locked:o2", "synced:o1"],
  blobs: [
    { id: "mine-queued", ownerId: "o1" },
    { id: "other-sent", ownerId: "o2" },
    { id: "other-queued", ownerId: "o2" },
    { id: "orphan", ownerId: "o2" },
  ],
};

test("another official's sent items, packs, facts and unreferenced bytes are forgotten", () => {
  const plan = planForeignPurge(rows, "o1");
  assert.deepEqual(plan.itemIds, ["other-sent"]);
  assert.deepEqual(plan.packs, [{ ownerId: "o2", inspectionId: "v2" }]);
  assert.deepEqual(plan.metaKeys, ["home:o2", "locked:o2"]);
  assert.deepEqual(plan.blobIds.sort(), ["orphan", "other-sent"]);
});

test("another official's unsent items, in any unsent state, and their bytes are never dropped", () => {
  const plan = planForeignPurge(rows, "o1");
  for (const id of ["other-queued", "other-failed", "other-sending", "other-blocked"])
    assert.ok(!plan.itemIds.includes(id), id);
  assert.ok(!plan.blobIds.includes("other-queued"));
});

test("the signed-in official's own rows and the sequence counter are untouched", () => {
  const plan = planForeignPurge(rows, "o1");
  assert.ok(!plan.itemIds.includes("mine-sent"));
  assert.ok(!plan.blobIds.includes("mine-queued"));
  assert.ok(plan.packs.every((p) => p.ownerId !== "o1"));
  assert.equal(isForeignMetaKey("seq", "o1"), false);
  assert.equal(isForeignMetaKey("home:o1", "o1"), false);
  assert.equal(isForeignMetaKey("home:o2", "o1"), true);
});

test("nothing foreign on the device: an empty plan", () => {
  const plan = planForeignPurge(
    { ...rows, items: [rows.items[0]!, rows.items[1]!], packs: [], metaKeys: ["seq"], blobs: [] },
    "o1",
  );
  assert.deepEqual(plan, { itemIds: [], packs: [], metaKeys: [], blobIds: [] });
});

test("a closed store takes no more of the day, the packs or the small facts, and still takes items", async () => {
  const memory = createMemoryStore();
  const { store, close } = closableStore(memory);
  await store.setMeta("home:o1", { day: 1 });
  assert.deepEqual(await memory.getMeta("home:o1"), { day: 1 });
  close();
  // A write still in flight when the device forgot everything is dropped, not written back.
  await store.setMeta("home:o1", { day: 2 });
  await store.putPack({ ownerId: "o1", inspectionId: "v1" } as never);
  assert.deepEqual(await memory.getMeta("home:o1"), { day: 1 });
  assert.equal(await memory.getPack("o1", "v1"), undefined);
  // The queue is not affected: nothing unsent is lost by closing.
  await store.putItems([{ id: "i1", ownerId: "o1", state: "queued" } as never]);
  assert.equal((await memory.load("o1")).items.length, 1);
});

test("another official's unsent items and their bytes go after the age limit, never before, and never one's own", () => {
  const now = 1_000_000_000_000;
  const day = 86_400_000;
  const aged: DeviceRows = {
    items: [
      {
        id: "old-queued",
        ownerId: "o2",
        state: "queued",
        createdAt: now - (FOREIGN_UNSENT_MAX_DAYS + 1) * day,
      },
      {
        id: "old-failed",
        ownerId: "o2",
        state: "failed",
        createdAt: now - (FOREIGN_UNSENT_MAX_DAYS + 30) * day,
      },
      {
        id: "fresh-queued",
        ownerId: "o2",
        state: "queued",
        createdAt: now - (FOREIGN_UNSENT_MAX_DAYS - 1) * day,
      },
      { id: "edge-queued", ownerId: "o2", state: "queued", createdAt: now - FOREIGN_UNSENT_MAX_MS },
      { id: "mine-old", ownerId: "o1", state: "queued", createdAt: now - 400 * day },
    ],
    packs: [],
    metaKeys: [],
    blobs: [
      { id: "old-queued", ownerId: "o2" },
      { id: "fresh-queued", ownerId: "o2" },
      { id: "mine-old", ownerId: "o1" },
    ],
  };
  const plan = planForeignPurge(aged, "o1", now);
  assert.deepEqual(plan.itemIds.sort(), ["old-failed", "old-queued"]);
  assert.deepEqual(plan.blobIds, ["old-queued"]);
});

test("the limit is the authority's setting when the phone has read one, the default otherwise, and never a nonsense value", async () => {
  assert.equal(foreignUnsentDaysOf(undefined), FOREIGN_UNSENT_MAX_DAYS);
  assert.equal(foreignUnsentDaysOf("7"), FOREIGN_UNSENT_MAX_DAYS);
  assert.equal(foreignUnsentDaysOf(0), FOREIGN_UNSENT_MAX_DAYS);
  assert.equal(foreignUnsentDaysOf(31), FOREIGN_UNSENT_MAX_DAYS);
  assert.equal(foreignUnsentDaysOf(2.5), FOREIGN_UNSENT_MAX_DAYS);
  assert.equal(foreignUnsentDaysOf(7), 7);
  const now = 1_000_000_000_000;
  const day = 86_400_000;
  const held: DeviceRows = {
    items: [{ id: "a", ownerId: "o2", state: "queued", createdAt: now - 8 * day }],
    packs: [],
    metaKeys: [],
    blobs: [],
  };
  assert.deepEqual(planForeignPurge(held, "o1", now).itemIds, []);
  assert.deepEqual(planForeignPurge(held, "o1", now, 7).itemIds, ["a"]);
  // The memory store reads the value the sync kept.
  const store = createMemoryStore();
  await store.putItems([
    { id: "x", ownerId: "o2", state: "queued", createdAt: Date.now() - 8 * day } as never,
  ]);
  await store.clearOthers("o1");
  assert.equal((await store.load("o2")).items.length, 1);
  await store.setMeta(META.foreignUnsentMaxDays, 7);
  await store.clearOthers("o1");
  assert.equal((await store.load("o2")).items.length, 0);
});

test("a sign-out forgets the owner's sent items and the bytes nothing refers to, and keeps what was never sent", async () => {
  const plan = planOwnerPurge(
    {
      items: [
        { id: "sent-1", ownerId: "o1", state: "sent" },
        { id: "queued-1", ownerId: "o1", state: "queued" },
        { id: "other-sent", ownerId: "o2", state: "sent" },
      ],
      blobs: [
        { id: "sent-1", ownerId: "o1" },
        { id: "queued-1", ownerId: "o1" },
        { id: "orphan", ownerId: "o1" },
        { id: "other-sent", ownerId: "o2" },
      ],
    },
    "o1",
  );
  assert.deepEqual(plan.itemIds, ["sent-1"]);
  assert.deepEqual(plan.blobIds.sort(), ["orphan", "sent-1"]);
  const store = createMemoryStore();
  const blob = (id: string, ownerId: string) => ({
    id,
    ownerId,
    blob: new Blob(["x"]),
    sha256: "00",
  });
  await store.putItems([
    { id: "sent-1", ownerId: "o1", state: "sent" } as never,
    { id: "queued-1", ownerId: "o1", state: "queued" } as never,
  ]);
  await store.putBlob(blob("sent-1", "o1"));
  await store.putBlob(blob("queued-1", "o1"));
  await store.clearOwner("o1");
  assert.deepEqual(
    (await store.load("o1")).items.map((i) => i.id),
    ["queued-1"],
  );
  assert.equal(await store.getBlob("sent-1", "o1"), undefined);
  assert.notEqual(await store.getBlob("queued-1", "o1"), undefined);
});

test("reads are the signed-in official's own: another official's items and photo bytes are never returned", async () => {
  const store = createMemoryStore();
  await store.putItems([
    { id: "a", ownerId: "o1", state: "queued", seq: 1 } as never,
    { id: "b", ownerId: "o2", state: "queued", seq: 2 } as never,
  ]);
  await store.putBlob({ id: "b", ownerId: "o2", blob: new Blob(["secret"]), sha256: "00" });
  assert.deepEqual(
    (await store.load("o1")).items.map((i) => i.id),
    ["a"],
  );
  assert.deepEqual(
    (await store.load("o2")).items.map((i) => i.id),
    ["b"],
  );
  assert.equal(await store.getBlob("b", "o1"), undefined);
  assert.notEqual(await store.getBlob("b", "o2"), undefined);
});

test("a closed store takes no photo bytes either, so a late scan cannot write them back", async () => {
  const memory = createMemoryStore();
  const { store, close } = closableStore(memory);
  await store.putBlob({ id: "p1", ownerId: "o1", blob: new Blob(["x"]), sha256: "00" });
  assert.notEqual(await memory.getBlob("p1", "o1"), undefined);
  close();
  await store.putBlob({ id: "p2", ownerId: "o1", blob: new Blob(["y"]), sha256: "00" });
  assert.equal(await memory.getBlob("p2", "o1"), undefined);
});
