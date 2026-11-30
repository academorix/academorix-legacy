import { ApiError, CancelledError, networkError } from "@academorix/oversight-api";
import { createFixtureOversightApi } from "@academorix/oversight-api/fixture";
import { afterEach, describe, expect, it } from "vitest";

import { backoffMs, DEFAULT_BACKOFF } from "../outbox.function";
import { classifySendError } from "../outcome.function";
import { startOutboxRunner, type NetworkWatch, type Timers } from "../runner.function";
import { isQueueableCall, sendThrough } from "../send.function";
import { createFakeServer, makeRig, prng, type Behaviour, type Rig } from "../testing/kit.function";
import type { OutboxItem } from "../../../types/outbox/types.type";

const rigs: Rig[] = [];
const rig = async (...args: Parameters<typeof makeRig>) => {
  const r = await makeRig(...args);
  rigs.push(r);
  return r;
};
afterEach(async () => {
  for (const r of rigs.splice(0)) await r.close();
});

const draft = (recordKey: string, n: number) => ({
  recordKey,
  call: "submitItemAnswer",
  input: { inspectionId: recordKey, itemKey: `item_${n}`, value: n },
});

/** A server that answers each key by a script, then `ok`. */
const scripted = (script: Record<string, Behaviour[]>) => {
  const left = new Map(Object.entries(script).map(([k, v]) => [k, [...v]]));
  return createFakeServer((item) => left.get(item.id)?.shift() ?? "ok");
};

describe("what a failed send means", () => {
  it("tells waiting, pausing, giving up and done apart", () => {
    expect(classifySendError(networkError())).toEqual({ kind: "offline" });
    expect(classifySendError(new CancelledError())).toEqual({ kind: "cancelled" });
    expect(classifySendError(new Error("boom"))).toEqual({ kind: "retry", reason: "server" });
    expect(classifySendError(new ApiError("unauthenticated", "x"))).toEqual({
      kind: "pause",
      why: "session",
    });
    expect(
      classifySendError(new ApiError("permission_denied", "x", [], "reauth_required")),
    ).toEqual({ kind: "pause", why: "step_up" });
    expect(
      classifySendError(new ApiError("unavailable", "x", [], undefined, undefined, 30)),
    ).toEqual({ kind: "retry", reason: "unavailable", retryAfterSeconds: 30 });
    expect(classifySendError(new ApiError("resource_exhausted", "x"))).toMatchObject({
      kind: "retry",
      reason: "rate_limited",
    });
    expect(classifySendError(new ApiError("aborted", "x"))).toMatchObject({ kind: "retry" });
    expect(
      classifySendError(new ApiError("failed_precondition", "x", [], "already_started")),
    ).toEqual({ kind: "done" });
    expect(
      classifySendError(new ApiError("failed_precondition", "x", [], "scan_pending")),
    ).toMatchObject({ kind: "retry", reason: "scan_pending" });
    expect(classifySendError(new ApiError("failed_precondition", "x", [], "visit_closed"))).toEqual(
      { kind: "final", reason: "visit_closed" },
    );
    expect(classifySendError(new ApiError("not_found", "x"))).toEqual({
      kind: "final",
      reason: "gone",
    });
    expect(classifySendError(new ApiError("invalid_argument", "x"))).toEqual({
      kind: "final",
      reason: "invalid",
    });
  });
});

describe("the back-off", () => {
  it("doubles from the base, stays in the upper half of its ceiling, caps, and honours the server's wait", () => {
    const random = prng(42);
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      const ceiling = Math.min(DEFAULT_BACKOFF.maxMs, DEFAULT_BACKOFF.baseMs * 2 ** (attempt - 1));
      for (let n = 0; n < 50; n += 1) {
        const ms = backoffMs(attempt, random);
        expect(ms).toBeGreaterThanOrEqual(ceiling / 2);
        expect(ms).toBeLessThanOrEqual(ceiling);
      }
    }
    expect(backoffMs(1, () => 0, DEFAULT_BACKOFF, 90)).toBe(90_000);
    expect(backoffMs(0, () => 1)).toBe(DEFAULT_BACKOFF.baseMs);
  });
});

describe("the outbox", () => {
  it("sends in order with each item's own key, and forgets what the server took", async () => {
    const r = await rig();
    const a = await r.outbox.enqueue(draft("visit:1", 1));
    const b = await r.outbox.enqueue(draft("visit:2", 2));
    const c = await r.outbox.enqueue(draft("visit:1", 3));
    expect([a.seq, b.seq, c.seq]).toEqual([1, 2, 3]);
    expect(new Set([a.idempotencyKey, b.idempotencyKey, c.idempotencyKey]).size).toBe(3);
    const report = await r.outbox.flush();
    expect(report).toEqual({ sent: 3, failed: 0, retried: 0, stopped: null });
    expect(r.server.applied).toEqual([a.idempotencyKey, b.idempotencyKey, c.idempotencyKey]);
    expect(r.outbox.snapshot().pending).toBe(0);
    expect(await r.repo.list()).toEqual([]);
  });

  it("waits out a refusal it may retry, holding the record's later items and letting others past", async () => {
    const server = scripted({ item_1: ["unavailable"] });
    const r = await rig({ server });
    const first = await r.outbox.enqueue(draft("visit:1", 1));
    const behind = await r.outbox.enqueue(draft("visit:1", 2));
    const other = await r.outbox.enqueue(draft("visit:2", 3));
    const report = await r.outbox.flush();
    expect(report).toMatchObject({ sent: 1, retried: 1 });
    expect(server.applied).toEqual([other.idempotencyKey]);
    const snap = r.outbox.snapshot();
    const waiting = snap.items.find((i) => i.id === first.id);
    expect(waiting).toMatchObject({ state: "queued", attempts: 1, lastError: "unavailable" });
    expect(snap.nextDueAt).toBe(waiting?.nextAttemptAt);
    // Not due yet: nothing goes.
    expect((await r.outbox.flush()).sent).toBe(0);
    r.clock.now = (waiting?.nextAttemptAt ?? 0) + 1;
    expect((await r.outbox.flush()).sent).toBe(2);
    expect(server.applied).toEqual([
      other.idempotencyKey,
      first.idempotencyKey,
      behind.idempotencyKey,
    ]);
  });

  it("spends no try without a network and says it is offline", async () => {
    const server = scripted({ item_1: ["network", "network"] });
    const r = await rig({ server });
    await r.outbox.enqueue(draft("visit:1", 1));
    expect((await r.outbox.flush()).stopped).toBe("offline");
    expect(r.outbox.snapshot()).toMatchObject({ offline: true });
    expect(r.outbox.snapshot().items[0]).toMatchObject({ attempts: 0, state: "queued" });
    await r.outbox.flush();
    expect((await r.outbox.flush()).sent).toBe(1);
    expect(r.outbox.snapshot().offline).toBe(false);
  });

  it("keeps a refused item as failed, holds its record, and sends again on retry or drops on discard", async () => {
    const server = scripted({ item_1: ["refuse"] });
    const r = await rig({ server });
    const refused = await r.outbox.enqueue(draft("visit:1", 1));
    const behind = await r.outbox.enqueue(draft("visit:1", 2));
    const other = await r.outbox.enqueue(draft("visit:2", 3));
    expect(await r.outbox.flush()).toMatchObject({ sent: 1, failed: 1 });
    expect(server.applied).toEqual([other.idempotencyKey]);
    expect(r.outbox.snapshot().failed).toBe(1);
    expect((await r.outbox.flush()).sent).toBe(0);
    await r.outbox.retry(refused.id);
    expect((await r.outbox.flush()).sent).toBe(2);
    expect(server.applied).toEqual([
      other.idempotencyKey,
      refused.idempotencyKey,
      behind.idempotencyKey,
    ]);
    const again = scripted({ item_1: ["refuse"] });
    const r2 = await rig({ server: again });
    await r2.outbox.enqueue(draft("visit:9", 1));
    const dropped = r2.outbox.snapshot().items[0];
    await r2.outbox.flush();
    if (!dropped) throw new Error("expected an item");
    await r2.outbox.discard(dropped.id);
    expect(r2.outbox.snapshot().pending).toBe(0);
    expect(await r2.repo.list()).toEqual([]);
  });

  it("pauses everything when the session ends, and carries on after resume", async () => {
    const server = scripted({ item_1: ["unauthenticated"] });
    const r = await rig({ server });
    await r.outbox.enqueue(draft("visit:1", 1));
    await r.outbox.enqueue(draft("visit:2", 2));
    expect(await r.outbox.flush()).toMatchObject({ sent: 0, stopped: "paused" });
    expect(r.outbox.snapshot()).toMatchObject({ paused: "session", pending: 2 });
    expect((await r.outbox.flush()).stopped).toBe("paused");
    r.outbox.resume();
    expect((await r.outbox.flush()).sent).toBe(2);
  });

  it("survives a restart: what was queued, and what was on its way, goes after it with the same key", async () => {
    const r = await rig();
    const a = await r.outbox.enqueue(draft("visit:1", 1));
    const b = await r.outbox.enqueue(draft("visit:1", 2));
    // The app is killed while `a` is on its way: the store says `sending`.
    await r.repo.update({ ...a, state: "sending" });
    await r.restart();
    const items = r.outbox.snapshot().items;
    expect(items.map((i) => [i.id, i.state, i.idempotencyKey])).toEqual([
      [a.id, "queued", a.idempotencyKey],
      [b.id, "queued", b.idempotencyKey],
    ]);
    const c = await r.outbox.enqueue(draft("visit:1", 3));
    expect(c.seq).toBe(3);
    await r.outbox.flush();
    expect(r.server.applied).toEqual([a.idempotencyKey, b.idempotencyKey, c.idempotencyKey]);
  });

  it("does not send twice when the store failed to forget a sent item; after a restart the key replays", async () => {
    const r = await rig();
    const a = await r.outbox.enqueue(draft("visit:1", 1));
    r.failNextRemove.value = true;
    expect((await r.outbox.flush()).stopped).toBe("storage");
    expect(r.outbox.snapshot().pending).toBe(0);
    expect((await r.outbox.flush()).sent).toBe(0);
    expect(r.server.sendsByKey.get(a.idempotencyKey)).toBe(1);
    await r.restart();
    await r.outbox.flush();
    expect(r.server.applied).toEqual([a.idempotencyKey]);
    expect(r.server.replays).toBe(1);
  });
});

describe("the runner", () => {
  function fakeTimers() {
    const pending: { at: number; fn: () => void }[] = [];
    let now = 0;
    const timers: Timers = {
      set(fn, ms) {
        const entry = { at: now + ms, fn };
        pending.push(entry);
        return () => {
          const i = pending.indexOf(entry);
          if (i >= 0) pending.splice(i, 1);
        };
      },
    };
    return {
      timers,
      pending,
      async advance(ms: number) {
        now += ms;
        for (const due of pending.filter((p) => p.at <= now)) {
          pending.splice(pending.indexOf(due), 1);
          due.fn();
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      },
    };
  }

  function fakeNetwork(online: boolean) {
    const listeners = new Set<(online: boolean) => void>();
    const state = { online };
    const network: NetworkWatch = {
      isOnline: () => state.online,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    return {
      network,
      set(value: boolean) {
        state.online = value;
        for (const l of listeners) l(value);
      },
    };
  }

  it("sends when the network comes back, and probes when the phone's word was wrong", async () => {
    const server = scripted({ item_1: ["network"] });
    const r = await rig({ server });
    await r.outbox.enqueue(draft("visit:1", 1));
    const t = fakeTimers();
    const net = fakeNetwork(false);
    const runner = startOutboxRunner(r.outbox, {
      timers: t.timers,
      network: net.network,
      now: () => r.clock.now,
    });
    await t.advance(0);
    expect(server.sendsByKey.size).toBe(0);
    net.set(true);
    await t.advance(0);
    // The send found no network: a probe is set, 3 s.
    expect(t.pending.length).toBe(1);
    await t.advance(3_000);
    expect(r.outbox.snapshot().pending).toBe(0);
    runner.stop();
  });
});

describe("sending through the contract", () => {
  it("queues only the contract's writes that are not the session's or a one-time answer", () => {
    expect(isQueueableCall("submitItemAnswer")).toBe(true);
    expect(isQueueableCall("recordFinding")).toBe(true);
    expect(isQueueableCall("signOut")).toBe(false);
    expect(isQueueableCall("registerPushDevice")).toBe(false);
    expect(isQueueableCall("createUpload")).toBe(false);
    expect(isQueueableCall("getSession")).toBe(false);
    expect(isQueueableCall("nonsense")).toBe(false);
  });

  it("calls the write with the item's key, so a second send replays the first", async () => {
    const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
    const demo = api.demo;
    if (!demo) throw new Error("the fixture has a demo extension");
    const head = (await demo.listDemoOfficials()).find((o) => o.role === "head_of_licensing");
    if (!head) throw new Error("no head of licensing");
    await demo.signInAs({ officialId: head.id, idempotencyKey: "sign-in" });
    const view = await api.getMapAcademies();
    let academyId: string | null = null;
    for (const area of view.areas) {
      const page = await api.listMapAreaAcademies({ areaId: area.areaId, limit: 100 });
      const off = page.items.find((row) => !row.onMap);
      if (off) {
        academyId = off.academy.id;
        break;
      }
    }
    if (!academyId) throw new Error("every academy is on the map");
    const item: OutboxItem = {
      id: "item_1",
      seq: 1,
      recordKey: `academy:${academyId}`,
      call: "askForLocation",
      input: { academyId },
      idempotencyKey: "key-askForLocation-1",
      state: "sending",
      attempts: 0,
      nextAttemptAt: 0,
      lastError: null,
      createdAt: 0,
    };
    const send = sendThrough(api);
    const signal = new AbortController().signal;
    const first = await send(item, signal);
    const second = await send(item, signal);
    expect(second).toEqual(first);
    await expect(send({ ...item, call: "signOut" }, signal)).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });
});
