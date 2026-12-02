import assert from "node:assert/strict";
import { test } from "node:test";

import {
  clearAllUnderlays,
  deleteUnderlay,
  listUnderlayKeys,
  loadUnderlay,
  saveUnderlay,
} from "../underlay-db.ts";

// Node has no IndexedDB, as a browser with the store blocked has none: every call answers quietly and safely, so the
// editor keeps working with the picture in memory only.

test("with no store, reading gives nothing and writing says it was not kept", async () => {
  assert.equal(await loadUnderlay("ten_1:usr_2:res_3"), null);
  assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: 1 }), false);
  assert.deepEqual(await listUnderlayKeys(), []);
});

test("with no store, deleting and clearing never throw", async () => {
  await assert.doesNotReject(() => deleteUnderlay("ten_1:usr_2:res_3"));
  await assert.doesNotReject(() => clearAllUnderlays());
});

// ---- a small fake IndexedDB, enough for one store: what a person's stored tracing picture goes through (F38) ----------

type Handler = ((e?: unknown) => void) | null;
class FakeRequest extends EventTarget {
  result: unknown = undefined;
  error: unknown = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
  onblocked: Handler = null;
  onupgradeneeded: Handler = null;
  oncomplete: Handler = null;
  onabort: Handler = null;
  onversionchange: Handler = null;
  onclose: Handler = null;
  fire(type: string): void {
    const own = (this as unknown as Record<string, Handler>)[`on${type}`];
    own?.();
    this.dispatchEvent(new Event(type));
  }
}

interface FakeWorld {
  opens: number;
  data: Map<string, unknown>;
  /** What the next open does: "ok" | "blocked" | "error". */
  open: "ok" | "blocked" | "error";
  /** What the next transaction does after its request: "complete" | "error" | "abort" (a full disk). */
  tx: "complete" | "error" | "abort";
  stores: Set<string>;
  lastDb: FakeRequest | null;
}

let previousWorld: FakeWorld | null = null;
function installFakeIndexedDb(): FakeWorld {
  // the module keeps its open database between calls: let the last test's go, as another tab upgrading would
  previousWorld?.lastDb?.fire("versionchange");
  const world: FakeWorld = {
    opens: 0,
    data: new Map(),
    open: "ok",
    tx: "complete",
    stores: new Set(),
    lastDb: null,
  };
  const db = () => {
    const d = new FakeRequest() as FakeRequest & Record<string, unknown>;
    d.objectStoreNames = { contains: (n: string) => world.stores.has(n) };
    d.createObjectStore = (n: string) => void world.stores.add(n);
    d.close = () => undefined;
    d.transaction = () => {
      const tx = new FakeRequest() as FakeRequest & Record<string, unknown>;
      const request = (result: unknown) => {
        const r = new FakeRequest();
        r.result = result;
        queueMicrotask(() => tx.fire(world.tx));
        return r;
      };
      tx.objectStore = () => ({
        get: (k: string) => request(world.data.get(k) ?? undefined),
        put: (v: unknown, k: string) => {
          if (world.tx === "complete") world.data.set(k, v);
          return request(k);
        },
        delete: (k: string) => {
          if (world.tx === "complete") world.data.delete(k);
          return request(undefined);
        },
        clear: () => {
          if (world.tx === "complete") world.data.clear();
          return request(undefined);
        },
        getAllKeys: () => request([...world.data.keys()]),
      });
      return tx;
    };
    world.lastDb = d;
    return d;
  };
  previousWorld = world;
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = {
    open: () => {
      world.opens++;
      const req = new FakeRequest();
      setTimeout(() => {
        if (world.open === "blocked") return req.fire("blocked");
        if (world.open === "error") return req.fire("error");
        req.result = db();
        req.fire("upgradeneeded");
        req.fire("success");
      }, 0);
      return req;
    },
  };
  return world;
}

test("a stored tracing picture is kept per key, read back, listed, deleted and cleared", async () => {
  const world = installFakeIndexedDb();
  const key = "ten_1:usr_2:res_3";
  assert.equal(await saveUnderlay(key, { name: "site-plan.png", pixels: [800, 600] }), true);
  assert.equal(await saveUnderlay("ten_1:usr_2:res_9", { name: "other" }), true);
  assert.deepEqual(await loadUnderlay(key), { name: "site-plan.png", pixels: [800, 600] });
  assert.deepEqual((await listUnderlayKeys()).sort(), [key, "ten_1:usr_2:res_9"]);
  assert.equal(world.stores.has("underlays"), true);
  await deleteUnderlay(key);
  assert.equal(await loadUnderlay(key), null);
  assert.deepEqual(await listUnderlayKeys(), ["ten_1:usr_2:res_9"]);
  await clearAllUnderlays(); // sign-out: every picture goes
  assert.deepEqual(await listUnderlayKeys(), []);
  assert.equal(world.data.size, 0);
});

test("a write that fails (an error or a full disk) says it was not kept and stores nothing", async () => {
  const world = installFakeIndexedDb();
  for (const tx of ["error", "abort"] as const) {
    world.tx = tx;
    assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: tx }), false, tx);
    assert.equal(world.data.size, 0, tx);
  }
  world.tx = "complete";
  assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: "ok" }), true); // and it recovers
});

test("a blocked open answers nothing, and the next call tries again", async () => {
  const world = installFakeIndexedDb();
  world.open = "blocked";
  assert.equal(await loadUnderlay("ten_1:usr_2:res_3"), null);
  assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: 1 }), false);
  const triedWhileBlocked = world.opens;
  assert.ok(triedWhileBlocked >= 2, "a blocked open is not remembered");
  world.open = "ok";
  assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: 1 }), true);
  assert.deepEqual(await loadUnderlay("ten_1:usr_2:res_3"), { v: 1 });
});

test("when another tab asks to upgrade or delete the database, it is let go and opened again next time", async () => {
  const world = installFakeIndexedDb();
  assert.equal(await saveUnderlay("ten_1:usr_2:res_3", { v: 1 }), true);
  const opensBefore = world.opens;
  world.lastDb!.fire("versionchange");
  assert.deepEqual(await loadUnderlay("ten_1:usr_2:res_3"), { v: 1 });
  assert.equal(world.opens, opensBefore + 1);
});
