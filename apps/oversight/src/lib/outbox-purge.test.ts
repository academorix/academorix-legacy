import assert from "node:assert/strict";
import { test } from "node:test";

import { isForeignMetaKey, planForeignPurge, type DeviceRows } from "./outbox-purge.ts";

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
