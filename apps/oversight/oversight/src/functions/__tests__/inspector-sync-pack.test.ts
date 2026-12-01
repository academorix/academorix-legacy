import assert from "node:assert/strict";
import { test } from "node:test";

import type { InspectorHome, VisitChecklist, VisitPack } from "@academorix/oversight-api";

import { readKeptVisitPack, syncDay, type SyncApi } from "../inspector-sync.function.ts";
import { createMemoryStore, META } from "../outbox-store.function.ts";
import { DAY_MS, makePack } from "../visit-pack.function.ts";

const NOW = Date.parse("2026-11-17T08:00:00Z");
const home = (visits: string[]) =>
  ({
    today: "2026-11-17",
    visits: visits.map((id) => ({
      inspection: {
        id,
        status: "planned",
        date: "2026-11-17",
        time: "10:00",
        kind: "routine",
        academy: { id: `a-${id}`, name: { en: id } },
      },
    })),
    next: [],
  }) as unknown as InspectorHome;
const checklist = (id: string) =>
  ({ inspection: { id, date: "2026-11-17" }, state: "not_started" }) as unknown as VisitChecklist;
const pack = (id: string) => ({ inspectionId: id, items: [], etag: "e1" }) as unknown as VisitPack;

function api(h: InspectorHome, failPack: string[] = []): SyncApi {
  return {
    getInspectorHome: async () => h,
    getVisitChecklist: async ({ inspectionId }: { inspectionId: string }) =>
      checklist(inspectionId),
    getVisitPack: async ({ inspectionId }: { inspectionId: string }) => {
      if (failPack.includes(inspectionId)) throw new Error("no pack");
      return pack(inspectionId);
    },
  } as unknown as SyncApi;
}

test("the sync keeps the pack each visit pinned, beside its checklist", async () => {
  const store = createMemoryStore();
  await syncDay({ api: api(home(["v1", "v2"])), store, ownerId: "o", now: NOW });
  assert.equal((await readKeptVisitPack(store, "o", "v1"))?.pack.inspectionId, "v1");
  assert.equal((await readKeptVisitPack(store, "o", "v2"))?.at, NOW);
});

test("a pack that cannot be read keeps the older one and never fails the sync", async () => {
  const store = createMemoryStore();
  await syncDay({ api: api(home(["v1"])), store, ownerId: "o", now: NOW - 3_600_000 });
  const result = await syncDay({ api: api(home(["v1"]), ["v1"]), store, ownerId: "o", now: NOW });
  assert.equal(result.packed, 1);
  assert.equal((await readKeptVisitPack(store, "o", "v1"))?.at, NOW - 3_600_000);
});

test("forgetting a visit's pack forgets its typed pack and its answer record too", async () => {
  const store = createMemoryStore();
  await store.putPack(makePack("o", checklist("old"), NOW - 20 * DAY_MS));
  await store.setMeta(META.visitPack("o", "old"), { pack: pack("old"), at: NOW });
  await store.setMeta(META.answers("o", "old"), { inspectionId: "old", entries: [] });
  const result = await syncDay({ api: api(home(["v1"])), store, ownerId: "o", now: NOW });
  assert.ok(result.purged.includes("old"));
  assert.equal(await readKeptVisitPack(store, "o", "old"), undefined);
  assert.equal(await store.getMeta(META.answers("o", "old")), undefined);
});
