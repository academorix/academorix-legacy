/**
 * Purpose: unit tests of `electInMemory`, `leaderSignal` and `detectElectionMethod`: the first participant of a name
 *          leads and the next leads after it leaves; leaving twice changes nothing; the signal tells subscribers of
 *          changes only; detection prefers Web Locks, then a BroadcastChannel, then memory.
 * Boundary: test only.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3; ported from Stackra (see ../../NOTICE).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { detectElectionMethod } from "../detect-election-method.function";
import { MEMORY_ELECTIONS, electInMemory } from "../elect-in-memory.function";
import { leaderSignal } from "../leader-signal.function";

describe("electInMemory", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("lets the first participant lead and the next lead after it leaves", () => {
    const first = leaderSignal();
    const second = leaderSignal();
    const leaveFirst = electInMemory("queue", first);
    electInMemory("queue", second);
    assert.deepEqual([first.get(), second.get()], [true, false]);
    leaveFirst();
    assert.equal(second.get(), true);
  });

  it("does nothing on a second leave and drops an empty queue", () => {
    const leave = electInMemory("queue", leaderSignal());
    leave();
    leave();
    assert.equal(MEMORY_ELECTIONS.has("queue"), false);
  });
});

describe("leaderSignal", () => {
  it("starts false and tells subscribers of changes only, until they stop", () => {
    const flag = leaderSignal();
    const seen: boolean[] = [];
    const stop = flag.subscribe((leads) => seen.push(leads));
    assert.equal(flag.get(), false);
    flag.set(false);
    flag.set(true);
    flag.set(true);
    stop();
    flag.set(false);
    assert.deepEqual(seen, [true]);
  });
});

describe("detectElectionMethod", () => {
  it("prefers Web Locks, then a BroadcastChannel, then memory", () => {
    const request = (): void => undefined;
    const Channel = (): void => undefined;
    assert.equal(
      detectElectionMethod({ navigator: { locks: { request } }, BroadcastChannel: Channel }),
      "web_locks",
    );
    assert.equal(
      detectElectionMethod({ navigator: {}, BroadcastChannel: Channel }),
      "broadcast_channel",
    );
    assert.equal(detectElectionMethod({ navigator: { locks: {} } }), "memory");
    assert.equal(detectElectionMethod({}), "memory");
  });
});
