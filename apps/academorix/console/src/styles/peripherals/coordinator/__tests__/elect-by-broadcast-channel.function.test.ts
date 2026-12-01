/**
 * Purpose: unit tests of `electByBroadcastChannel`: a lone tab leads after three missed beats, a follower stays one
 *          while the leader beats, a resignation hands over at once, a tab that hears nothing takes over after the
 *          timeout, two leaders settle on the lower id, malformed messages are ignored, and leaving stops the beat and
 *          closes the channel.
 * Boundary: test only; the channel is an in-test channel that delivers synchronously to the other open channels of the
 *           same name (and can be partitioned); the clock and interval are node:test's mock timers.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (BroadcastChannel fallback); ported from Stackra (see ../../NOTICE).
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import type { ElectionChannel } from "../coordinator.types";
import { electByBroadcastChannel } from "../elect-by-broadcast-channel.function";
import { leaderSignal } from "../leader-signal.function";

/** A BroadcastChannel that delivers at once to the other open channels of its name. */
class FakeChannel implements ElectionChannel {
  static readonly open = new Set<FakeChannel>();

  static isPartitioned = false;

  readonly name: string;

  readonly posted: unknown[] = [];

  private readonly listeners = new Set<(event: MessageEvent) => void>();

  constructor(name: string) {
    this.name = name;
    FakeChannel.open.add(this);
  }

  addEventListener(_type: "message", listener: (event: MessageEvent) => void): void {
    this.listeners.add(listener);
  }

  postMessage(data: unknown): void {
    this.posted.push(data);
    this.deliver(data);
  }

  /** Hands `data` to the other open channels of this name, as another page posting it would. */
  deliver(data: unknown): void {
    if (FakeChannel.isPartitioned) return;
    for (const channel of FakeChannel.open)
      if (channel !== this && channel.name === this.name)
        for (const listener of channel.listeners) listener(new MessageEvent("message", { data }));
  }

  close(): void {
    FakeChannel.open.delete(this);
  }
}

const BEAT = 1000;

/** Lets `count` beats pass one at a time, so each interval run sees its own time. */
const beats = (count: number): void => {
  for (let beat = 0; beat < count; beat += 1) mock.timers.tick(BEAT);
};

const open = (name: string): FakeChannel => new FakeChannel(name);

/** The type of a posted message, or undefined. */
const typeOf = (message: unknown): unknown =>
  typeof message === "object" && message !== null && "type" in message ? message.type : undefined;

describe("electByBroadcastChannel", () => {
  beforeEach(() => {
    mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
  });

  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
    FakeChannel.open.clear();
    FakeChannel.isPartitioned = false;
  });

  it("opens the election's prefixed channel", () => {
    electByBroadcastChannel("peripherals.devices", leaderSignal(), BEAT, open);
    assert.deepEqual(
      [...FakeChannel.open].map((channel) => channel.name),
      ["academorix.coordinator:peripherals.devices"],
    );
  });

  it("lets a lone tab lead after three missed beats", () => {
    const alone = leaderSignal();
    electByBroadcastChannel("queue", alone, BEAT, open);
    beats(2);
    assert.equal(alone.get(), false);
    beats(1);
    assert.equal(alone.get(), true);
  });

  it("keeps a newcomer following while the leader beats", () => {
    const leader = leaderSignal();
    const follower = leaderSignal();
    electByBroadcastChannel("queue", leader, BEAT, open);
    beats(3);
    electByBroadcastChannel("queue", follower, BEAT, open);
    beats(10);
    assert.equal(leader.get(), true);
    assert.equal(follower.get(), false);
  });

  it("hands over at once when the leader resigns", () => {
    const leader = leaderSignal();
    const follower = leaderSignal();
    const leaveLeader = electByBroadcastChannel("queue", leader, BEAT, open);
    beats(3);
    electByBroadcastChannel("queue", follower, BEAT, open);
    beats(1);
    leaveLeader();
    assert.equal(follower.get(), true);
  });

  it("takes over when the leader goes silent", () => {
    const leader = leaderSignal();
    const follower = leaderSignal();
    electByBroadcastChannel("queue", leader, BEAT, open);
    beats(3);
    electByBroadcastChannel("queue", follower, BEAT, open);
    beats(1);
    FakeChannel.isPartitioned = true; // the leader's tab froze or crashed without resigning
    beats(3);
    assert.equal(follower.get(), true);
  });

  it("settles two leaders on the lower id", () => {
    const draws = [0.1, 0.9];
    mock.method(Math, "random", () => draws.shift() ?? 0.5);
    const lower = leaderSignal();
    const higher = leaderSignal();
    FakeChannel.isPartitioned = true;
    electByBroadcastChannel("queue", lower, BEAT, open);
    electByBroadcastChannel("queue", higher, BEAT, open);
    beats(3);
    assert.deepEqual([lower.get(), higher.get()], [true, true]);
    FakeChannel.isPartitioned = false;
    beats(1);
    assert.deepEqual([lower.get(), higher.get()], [true, false]);
  });

  it("ignores a resignation from a tab it does not follow", () => {
    const follower = leaderSignal();
    electByBroadcastChannel("queue", follower, BEAT, open);
    new FakeChannel("academorix.coordinator:queue").deliver({ type: "resign", id: "someone" });
    assert.equal(follower.get(), false);
  });

  it("ignores messages that are not a heartbeat or a resignation with a short id", () => {
    const tab = leaderSignal();
    electByBroadcastChannel("queue", tab, BEAT, open);
    const stranger = new FakeChannel("academorix.coordinator:queue");
    beats(2);
    for (const junk of [
      "heartbeat",
      null,
      { type: "heartbeat" },
      { type: "heartbeat", id: 7 },
      { type: "heartbeat", id: "" },
      { type: "heartbeat", id: "x".repeat(65) },
      { type: "takeover", id: "0" },
    ])
      stranger.deliver(junk);
    beats(1);
    assert.equal(tab.get(), true, "junk on the channel did not hold the tab back");
  });

  it("stops beating, announces the resignation and closes the channel when it leaves", () => {
    const leader = leaderSignal();
    const leave = electByBroadcastChannel("queue", leader, BEAT, open);
    beats(3);
    const [channel] = FakeChannel.open;
    leave();
    beats(5);
    assert.equal(typeOf(channel?.posted.at(-1)), "resign");
    assert.equal(channel?.posted.filter((message) => typeOf(message) === "heartbeat").length, 1);
    assert.equal(FakeChannel.open.size, 0);
  });
});
