/**
 * Purpose: unit tests of `electByWebLocks`: it requests the prefixed lock, leads while it holds it, hands it on when it
 *          leaves, and withdraws a queued request without leading.
 * Boundary: test only; the lock manager is `fakeTabLocks`.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (only the leader tab owns the devices; the lock passes on when it closes);
 *                     ported from Stackra (see ../../NOTICE).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fakeTabLocks, settle } from "../../__tests__/fake-tab-locks.fixture";
import { electByWebLocks } from "../elect-by-web-locks.function";
import { leaderSignal } from "../leader-signal.function";

describe("electByWebLocks", () => {
  it("requests the election's prefixed lock", () => {
    const { locks, requested } = fakeTabLocks();
    electByWebLocks("peripherals.devices", leaderSignal(), locks);
    assert.deepEqual(requested, ["academorix.coordinator:peripherals.devices"]);
  });

  it("leads once the lock is granted and queues the next tab", () => {
    const { locks } = fakeTabLocks();
    const first = leaderSignal();
    const second = leaderSignal();
    electByWebLocks("queue", first, locks);
    electByWebLocks("queue", second, locks);
    assert.equal(first.get(), true);
    assert.equal(second.get(), false);
  });

  it("hands the lock to the next tab when the leader leaves", async () => {
    const { locks } = fakeTabLocks();
    const second = leaderSignal();
    const leaveFirst = electByWebLocks("queue", leaderSignal(), locks);
    electByWebLocks("queue", second, locks);
    leaveFirst();
    await settle();
    assert.equal(second.get(), true);
  });

  it("withdraws a queued request without leading", async () => {
    const { locks } = fakeTabLocks();
    const second = leaderSignal();
    const leaveFirst = electByWebLocks("queue", leaderSignal(), locks);
    const leaveSecond = electByWebLocks("queue", second, locks);
    leaveSecond();
    leaveFirst();
    await settle();
    assert.equal(second.get(), false);
  });

  it("keeps two names apart", () => {
    const { locks } = fakeTabLocks();
    const scanner = leaderSignal();
    const other = leaderSignal();
    electByWebLocks("peripherals.devices", scanner, locks);
    electByWebLocks("something.else", other, locks);
    assert.equal(scanner.get(), true);
    assert.equal(other.get(), true);
  });
});
