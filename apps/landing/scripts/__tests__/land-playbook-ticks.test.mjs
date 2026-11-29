/*
 * A playbook's saved ticks (`src/components/land/sections/library/tick-store.ts`) replace the
 * `useEffect` + `setTicks(read(key))` of `playbook-client.tsx` (oxlint react/set-state-in-effect).
 * Proved against the code that was there: the old `read`, and `save` with its blocked-storage case.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  createTickStore,
  NO_TICKS,
  parseTicks,
} from "../../src/components/land/sections/library/tick-store.ts";

/** The old read, as it was in playbook-client.tsx (storage passed in). */
function oldRead(storage, key) {
  try {
    const v = JSON.parse(storage.getItem(key) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
const memoryStorage = (init = {}) => {
  const m = { ...init };
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => {
      m[k] = v;
    },
    m,
  };
};
const blocked = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};

test("parseTicks reads exactly what the old read did, for every kind of stored text", () => {
  for (const raw of [
    "{}",
    '{"a":true,"b":true}',
    "null",
    "0",
    '"x"',
    "not json",
    "",
    "[]",
    '["a"]',
    "true",
  ]) {
    const s = memoryStorage({ k: raw });
    assert.deepEqual(parseTicks(s.getItem("k") ?? NO_TICKS), oldRead(s, "k"), raw);
  }
  assert.deepEqual(parseTicks(NO_TICKS), oldRead(memoryStorage(), "k"));
});

test("the first snapshot for a key is the saved text, or nothing ticked", () => {
  const s = memoryStorage({ "pb.a": '{"t1":true}' });
  const store = createTickStore(() => s);
  assert.deepEqual(parseTicks(store.getSnapshot("pb.a")), oldRead(s, "pb.a"));
  assert.equal(store.getSnapshot("pb.none"), NO_TICKS);
  const b = createTickStore(() => blocked);
  assert.equal(b.getSnapshot("pb.a"), NO_TICKS);
});

test("save shows at once, is stored, and tells the page", () => {
  const s = memoryStorage();
  const store = createTickStore(() => s);
  let told = 0;
  const off = store.subscribe("pb.a", () => {
    told += 1;
  });
  store.save("pb.a", { t1: true });
  assert.equal(told, 1);
  assert.deepEqual(parseTicks(store.getSnapshot("pb.a")), { t1: true });
  assert.equal(s.m["pb.a"], '{"t1":true}');
  store.save("pb.a", {});
  assert.deepEqual(parseTicks(store.getSnapshot("pb.a")), {});
  assert.equal(s.m["pb.a"], "{}");
  off();
});

test("blocked storage: the ticks live in memory while the page is open", () => {
  const store = createTickStore(() => blocked);
  const off = store.subscribe("pb.a", () => {});
  store.save("pb.a", { t1: true, t2: true });
  assert.deepEqual(parseTicks(store.getSnapshot("pb.a")), { t1: true, t2: true });
  off();
  // like the old state, they go with the component
  assert.equal(store.getSnapshot("pb.a"), NO_TICKS);
});

test("one key does not tell another, and the snapshot is stable between saves", () => {
  const s = memoryStorage();
  const store = createTickStore(() => s);
  let a = 0;
  let b = 0;
  store.subscribe("pb.a", () => (a += 1));
  store.subscribe("pb.b", () => (b += 1));
  store.save("pb.a", { x: true });
  assert.equal(a, 1);
  assert.equal(b, 0);
  assert.equal(store.getSnapshot("pb.a"), store.getSnapshot("pb.a"));
});

test("playbook-client.tsx reads through the store: no effect, no read(), server snapshot is nothing ticked", () => {
  const web = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const src = readFileSync(
    resolve(web, "src", "components", "land", "sections", "library", "playbook-client.tsx"),
    "utf8",
  );
  assert.match(src, /useSyncExternalStore\(\s*subscribe,/);
  assert.match(src, /\(\) => NO_TICKS,/);
  assert.doesNotMatch(src, /useEffect/);
  assert.doesNotMatch(src, /setTicks/);
  assert.doesNotMatch(src, /function read\(/);
});
