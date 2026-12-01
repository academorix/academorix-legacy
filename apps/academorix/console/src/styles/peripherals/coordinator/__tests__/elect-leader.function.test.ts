/**
 * Purpose: unit tests of `electLeader`: it refuses an empty name and a bad heartbeat, uses the named method, hands the
 *          heartbeat to the BroadcastChannel method, exposes a read-only leader flag, resolves `whenLeader` when it leads
 *          and rejects it after resigning, and `resign` hands leadership on once.
 * Boundary: test only; most cases use the memory method, the others hand in `fakeTabLocks` or a silent channel.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (tab leader election); ported from Stackra (see ../../NOTICE).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { fakeTabLocks } from "../../__tests__/fake-tab-locks.fixture";
import type { ElectionChannel } from "../coordinator.types";
import { MEMORY_ELECTIONS } from "../elect-in-memory.function";
import { electLeader } from "../elect-leader.function";
import { ElectionMethod } from "../election-method.constant";

const memory = { method: ElectionMethod.Memory };

/** A channel nobody else is on. */
const silentChannel = (): ElectionChannel => ({
  addEventListener: () => undefined,
  postMessage: () => undefined,
  close: () => undefined,
});

describe("electLeader", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
    mock.timers.reset();
  });

  it("refuses an empty name and a heartbeat that is not a whole number of at least 1", () => {
    assert.throws(() => electLeader(""), RangeError);
    for (const heartbeatMs of [0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      assert.throws(() => electLeader("queue", { ...memory, heartbeatMs }), RangeError);
  });

  it("uses Web Locks when named, through the given lock manager", () => {
    const { locks, requested } = fakeTabLocks();
    const election = electLeader("queue", { method: ElectionMethod.WebLocks, locks });
    assert.equal(election.method, "web_locks");
    assert.deepEqual(requested, ["academorix.coordinator:queue"]);
    assert.equal(election.isLeader.get(), true);
    election.resign();
  });

  it("hands the heartbeat option to the BroadcastChannel method", () => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
    const election = electLeader("queue", {
      method: ElectionMethod.BroadcastChannel,
      heartbeatMs: 2000,
      openChannel: silentChannel,
    });
    assert.equal(election.method, "broadcast_channel");
    mock.timers.tick(2000); // one beat at a time: node's mock clock jumps to the end of a tick first
    mock.timers.tick(2000);
    assert.equal(election.isLeader.get(), false);
    mock.timers.tick(2000);
    assert.equal(election.isLeader.get(), true);
    election.resign();
  });

  it("exposes the leader flag read-only", () => {
    const election = electLeader("queue", memory);
    assert.equal(election.name, "queue");
    assert.equal(election.isLeader.get(), true);
    assert.equal("set" in election.isLeader, false);
    assert.equal(Object.isFrozen(election), true);
  });

  it("notifies subscribers when leadership arrives", () => {
    const first = electLeader("queue", memory);
    const second = electLeader("queue", memory);
    const seen: boolean[] = [];
    second.isLeader.subscribe((leads) => seen.push(leads));
    first.resign();
    assert.deepEqual(seen, [true]);
    assert.equal(first.isLeader.get(), false);
  });

  it("resolves whenLeader at once for the leader", async () => {
    await electLeader("queue", memory).whenLeader();
  });

  it("resolves whenLeader for a follower once the leader resigns", async () => {
    const first = electLeader("queue", memory);
    const second = electLeader("queue", memory);
    const led = second.whenLeader();
    first.resign();
    await led;
    assert.equal(second.isLeader.get(), true);
  });

  it("rejects a pending whenLeader when the participant resigns first", async () => {
    electLeader("queue", memory);
    const second = electLeader("queue", memory);
    const led = second.whenLeader();
    second.resign();
    await assert.rejects(led, { message: 'Resigned from the "queue" election before leading' });
  });

  it("rejects whenLeader after resigning", async () => {
    const election = electLeader("queue", memory);
    election.resign();
    await assert.rejects(election.whenLeader(), { message: 'Resigned from the "queue" election' });
  });

  it("hands leadership on only once however often it resigns", () => {
    const first = electLeader("queue", memory);
    const second = electLeader("queue", memory);
    const third = electLeader("queue", memory);
    first.resign();
    first.resign();
    assert.equal(second.isLeader.get(), true);
    assert.equal(third.isLeader.get(), false);
  });
});
