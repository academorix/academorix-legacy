import assert from "node:assert/strict";
import { test } from "node:test";

import { createFlusher, MAX_ROUNDS } from "../save-flush.ts";

type M = { v: number };
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function harness(
  opts: {
    saveOk?: boolean;
    conflict?: boolean;
    duringFirstSave?: (state: { present: M | null }) => void;
  } = {},
) {
  const state = {
    present: { v: 1 } as M | null,
    saved: null as M | null,
    conflict: opts.conflict ?? false,
  };
  const log = { saves: [] as M[], running: 0, maxRunning: 0 };
  const flush = createFlusher<M>({
    conflict: () => state.conflict,
    present: () => state.present,
    saved: () => state.saved,
    async save(m) {
      log.saves.push(m);
      log.running++;
      log.maxRunning = Math.max(log.maxRunning, log.running);
      if (log.saves.length === 1) opts.duringFirstSave?.(state); // drawn while the first save is in flight
      await tick();
      log.running--;
      if (opts.saveOk === false) return false;
      state.saved = m;
      return true;
    },
  });
  return { state, log, flush };
}

test("sends what is drawn and answers true once the server has it", async () => {
  const h = harness();
  assert.equal(await h.flush(), true);
  assert.equal(h.log.saves.length, 1);
  assert.equal(h.state.saved, h.state.present);
});

test("sends nothing when the server already has the latest or nothing is started", async () => {
  const h = harness();
  h.state.saved = h.state.present;
  assert.equal(await h.flush(), true);
  assert.equal(h.log.saves.length, 0);
  h.state.present = null;
  assert.equal(await h.flush(), true);
  assert.equal(h.log.saves.length, 0);
});

test("two callers at once never save at the same time and send the draft once", async () => {
  const h = harness();
  const [a, b, c] = await Promise.all([h.flush(), h.flush(), h.flush()]);
  assert.deepEqual([a, b, c], [true, true, true]);
  assert.equal(h.log.maxRunning, 1);
  assert.equal(h.log.saves.length, 1, "the second and third found the draft already saved");
});

test("a draft that changes while a save runs is sent again, one save at a time", async () => {
  const h = harness({ duringFirstSave: (st) => void (st.present = { v: 2 }) });
  assert.equal(await h.flush(), true);
  assert.equal(h.log.maxRunning, 1);
  assert.deepEqual(h.log.saves, [{ v: 1 }, { v: 2 }]);
  assert.equal(h.state.saved, h.state.present);
});

test("an open conflict sends nothing and answers false", async () => {
  const h = harness({ conflict: true });
  assert.equal(await h.flush(), false);
  assert.equal(h.log.saves.length, 0);
});

test("a failed save ends the flush with false, and a later flush tries again", async () => {
  const h = harness({ saveOk: false });
  assert.equal(await h.flush(), false);
  assert.equal(h.log.saves.length, 1);
  assert.equal(await h.flush(), false);
  assert.equal(h.log.saves.length, 2);
});

test("a save that throws frees the gate for the next flush", async () => {
  const state = { present: { v: 1 } as M | null, saved: null as M | null };
  let calls = 0;
  const flush = createFlusher<M>({
    conflict: () => false,
    present: () => state.present,
    saved: () => state.saved,
    async save(m) {
      calls++;
      if (calls === 1) throw new Error("network");
      state.saved = m;
      return true;
    },
  });
  await assert.rejects(() => flush(), /network/);
  assert.equal(await flush(), true);
  assert.equal(calls, 2);
});

test("a draft that never stops changing is sent at most MAX_ROUNDS times", async () => {
  let n = 0;
  const state = { saved: null as M | null };
  const flush = createFlusher<M>({
    conflict: () => false,
    present: () => ({ v: ++n }), // a new object every look: never equal to what was saved
    saved: () => state.saved,
    async save(m) {
      state.saved = m;
      return true;
    },
  });
  assert.equal(await flush(), false);
  assert.ok(n >= MAX_ROUNDS);
});
