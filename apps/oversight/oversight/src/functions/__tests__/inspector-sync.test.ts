import assert from "node:assert/strict";
import { test } from "node:test";

import type { InspectorHome, VisitChecklist } from "@academorix/oversight-api";

import {
  readKeptHome,
  syncDay,
  targetsFromHome,
  type SyncApi,
} from "../inspector-sync.function.ts";
import { createMemoryStore } from "../outbox-store.function.ts";
import { DAY_MS, makePack } from "../visit-pack.function.ts";

const NOW = Date.parse("2026-11-17T08:00:00Z");

const stop = (id: string, status = "next", date = "2026-11-17") => ({
  inspection: {
    id,
    status,
    date,
    time: "10:00",
    kind: "routine",
    academy: { id: `a-${id}`, name: { en: id } },
  },
});
const home = (visits: string[], next: string[] = []) =>
  ({
    today: "2026-11-17",
    visits: visits.map((v) => stop(v)),
    next: next.map((v) => stop(v, "planned", "2026-11-20").inspection),
  }) as unknown as InspectorHome;
const checklist = (id: string, date = "2026-11-17") =>
  ({ inspection: { id, date }, state: "not_started" }) as unknown as VisitChecklist;

function fakeApi(h: InspectorHome, failing: string[] = []): SyncApi {
  return {
    getInspectorHome: async () => h,
    getVisitChecklist: async ({ inspectionId }: { inspectionId: string }) => {
      if (failing.includes(inspectionId)) throw new TypeError("Failed to fetch");
      return checklist(inspectionId);
    },
  } as unknown as SyncApi;
}

test("the day and each visit's checklist are kept on the device", async () => {
  const store = createMemoryStore();
  const result = await syncDay({
    api: fakeApi(home(["v1", "v2"], ["v3"])),
    store,
    ownerId: "o",
    now: NOW,
  });
  assert.equal(result.packed, 3);
  assert.equal((await store.listPacks("o")).length, 3);
  const kept = await readKeptHome(store, "o");
  assert.equal(kept?.at, NOW);
  assert.equal(kept?.home.visits.length, 2);
});

test("a visit that cannot be read keeps its older pack; nothing read at all is the connection and throws", async () => {
  const store = createMemoryStore();
  await store.putPack(makePack("o", checklist("v2"), NOW - 3_600_000));
  const some = await syncDay({
    api: fakeApi(home(["v1", "v2"]), ["v2"]),
    store,
    ownerId: "o",
    now: NOW,
  });
  assert.equal(some.unread, 1);
  assert.equal((await store.getPack("o", "v2"))?.downloadedAt, NOW - 3_600_000);
  await assert.rejects(
    syncDay({
      api: fakeApi(home(["v1"]), ["v1"]),
      store: createMemoryStore(),
      ownerId: "o",
      now: NOW,
    }),
    TypeError,
  );
});

test("a visit that left the day is named gone; its pack stays while items wait on it", async () => {
  const store = createMemoryStore();
  await store.putPack(makePack("o", checklist("old"), NOW - 1_000));
  await store.putPack(makePack("o", checklist("kept"), NOW - 1_000));
  const result = await syncDay({
    api: fakeApi(home(["v1"])),
    store,
    ownerId: "o",
    now: NOW,
    keep: new Set(["kept"]),
  });
  assert.deepEqual([...result.gone].sort(), ["kept", "old"]);
  assert.deepEqual(result.purged, ["old"]);
  assert.ok(await store.getPack("o", "kept"));
  assert.equal(await store.getPack("o", "old"), undefined);
});

test("a pack past its expiry is forgotten", async () => {
  const store = createMemoryStore();
  await store.putPack(makePack("o", checklist("ancient", "2026-10-01"), NOW - 30 * DAY_MS));
  const result = await syncDay({ api: fakeApi(home(["v1"])), store, ownerId: "o", now: NOW });
  assert.deepEqual(result.purged, ["ancient"]);
});

test("the note form's visits are the day's, today's first", () => {
  const targets = targetsFromHome(home(["v1"], ["v3"]));
  assert.deepEqual(
    targets.map((t) => [t.inspectionId, t.today]),
    [
      ["v1", true],
      ["v3", false],
    ],
  );
});
