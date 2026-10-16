import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { RoomRelay } from "../../lib/realtime/relay";
import { relayLog, relaySeq } from "./cache";
import { close, nudge, open, roomOf, type MessagingFrame, type Nudge } from "./realtime";

/*
 * The per-user inbox stream against the real cache: a socket on this instance, and a second
 * "instance" (its own relay, tailed by hand) over the same shared log. Frames carry the thread id
 * and nothing else.
 */

const sink = () => {
  const frames: MessagingFrame[] = [];
  return { frames, send: (f: MessagingFrame) => void frames.push(f) };
};

describe("messaging realtime rooms", () => {
  it("keys a room by tenant and user so a socket only hears its own caller", () => {
    expect(roomOf("t1", "u1")).not.toBe(roomOf("t2", "u1"));
    expect(roomOf("t1", "u1")).not.toBe(roomOf("t1", "u2"));
  });

  it("a nudge reaches the recipient's open sockets once each — never another user's", async () => {
    const tenant = randomUUID();
    const a1 = sink();
    const a2 = sink();
    const b = sink();
    await open(roomOf(tenant, "usr_a"), "a1", a1.send);
    await open(roomOf(tenant, "usr_a"), "a2", a2.send);
    await open(roomOf(tenant, "usr_b"), "b1", b.send);
    try {
      await nudge(tenant, ["usr_a", "usr_a"], "thr_1");
      expect(a1.frames).toEqual([{ t: "message", threadId: "thr_1" }]);
      expect(a2.frames).toEqual([{ t: "message", threadId: "thr_1" }]);
      expect(b.frames).toEqual([]);
    } finally {
      close(roomOf(tenant, "usr_a"), "a1");
      close(roomOf(tenant, "usr_a"), "a2");
      close(roomOf(tenant, "usr_b"), "b1");
    }
  });

  it("the same user id in another tenant is a different room", async () => {
    const t1 = randomUUID();
    const t2 = randomUUID();
    const one = sink();
    const two = sink();
    await open(roomOf(t1, "usr_a"), "x", one.send);
    await open(roomOf(t2, "usr_a"), "y", two.send);
    try {
      await nudge(t1, ["usr_a"], "thr_9");
      expect(one.frames).toHaveLength(1);
      expect(two.frames).toEqual([]);
    } finally {
      close(roomOf(t1, "usr_a"), "x");
      close(roomOf(t2, "usr_a"), "y");
    }
  });

  it("a closed socket hears nothing and the room stops being tailed", async () => {
    const tenant = randomUUID();
    const s = sink();
    const room = roomOf(tenant, "usr_a");
    await open(room, "s", s.send);
    close(room, "s");
    await nudge(tenant, ["usr_a"], "thr_2");
    expect(s.frames).toEqual([]);
  });

  it("a socket on another instance hears it through the shared log", async () => {
    const tenant = randomUUID();
    const room = roomOf(tenant, "usr_remote");
    const heard: Nudge[] = [];
    const remote = new RoomRelay<Nudge>(
      { seq: relaySeq, log: relayLog },
      async () => undefined,
      (_room, _seq, n) => void heard.push(n),
      Date.now,
      false,
    );
    remote.watch(room, (await remote.current(room)) + 1);
    await nudge(tenant, ["usr_remote"], "thr_3");
    await remote.tick();
    expect(heard).toEqual([{ threadId: "thr_3" }]);
    // Delivered once: a second pass finds nothing new.
    await remote.tick();
    expect(heard).toHaveLength(1);
  });

  it("a nudge with no one listening is harmless", async () => {
    await expect(nudge(randomUUID(), ["usr_nobody"], "thr_4")).resolves.toBeUndefined();
  });
});
