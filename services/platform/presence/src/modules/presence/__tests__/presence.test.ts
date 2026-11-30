import { randomUUID } from "node:crypto";

import { isContentFree, type RoomId } from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { RoomRelay, type RelayMessage } from "#lib/realtime/relay";
import { participants, relayLog, relaySeq, roomMembers } from "../../../infra/cache";
import {
  PresenceHub,
  roomKey,
  type PresenceOutFrame,
  type RoomEvent,
} from "../services/hub.service";

/*
 * Spec 047 Phase 1 against the real cache: two hubs with their own relays stand in for two
 * instances. The topic hop is played by hand — an instance's publish is materialised into the
 * shared log (what the `presence-fanout-log` subscription does on whichever instance receives
 * it) and the other instance's tail pass delivers it.
 */

const ROOM = "board:brd_01JTESTBOARD0" as RoomId;

interface Inst {
  hub: PresenceHub;
  relay: RoomRelay<RoomEvent>;
  outbox: RelayMessage[];
  failPublish: boolean;
}

function instance(admit: (type: string, id: string) => boolean = () => true): Inst {
  const inst = { outbox: [] as RelayMessage[], failPublish: false } as Inst;
  inst.relay = new RoomRelay<RoomEvent>(
    { seq: relaySeq, log: relayLog },
    async (m) => {
      if (inst.failPublish) throw new Error("topic down");
      inst.outbox.push(m);
    },
    (room, seq, ev) => inst.hub.deliver(room, seq, ev),
    Date.now,
    false,
  );
  inst.hub = new PresenceHub({
    relay: inst.relay,
    participants,
    members: roomMembers,
    admit: async (t, id) => admit(t, id),
  });
  return inst;
}

/** The topic hop: materialise everything published so far, then let every instance tail. */
async function fanout(...insts: Inst[]) {
  for (const i of insts) for (const m of i.outbox.splice(0)) await i.relay.materialize(m);
  for (const i of insts) await i.relay.tick();
}

function conn(tenantId: string, userId: string, name: string) {
  const frames: PresenceOutFrame[] = [];
  return {
    id: randomUUID(),
    tenantId,
    userId,
    name,
    send: (m: PresenceOutFrame) => frames.push(m),
    frames,
  };
}

const tenant = () => `ten_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
const of = (frames: PresenceOutFrame[], t: string) => frames.filter((f) => f.t === t);

describe("presence hub", () => {
  it("1.2 / 3.2: a join on instance B reaches a socket on instance A; leave too", async () => {
    const T = tenant();
    const A = instance();
    const B = instance();
    const sara = conn(T, "usr_sara", "Sara");
    const omar = conn(T, "usr_omar", "Omar");
    A.hub.open(sara);
    B.hub.open(omar);
    await A.hub.handle(sara.id, { t: "join", room: ROOM });
    await fanout(A, B);
    await B.hub.handle(omar.id, { t: "join", room: ROOM });

    expect(of(omar.frames, "hello")).toEqual([{ t: "hello", userId: "usr_omar" }]);
    const snap = of(omar.frames, "snapshot")[0]!;
    expect(snap.participants!.map((p) => p.name)).toEqual(["Omar", "Sara"]);

    await fanout(A, B);
    expect(of(sara.frames, "joined").map((f) => f.participant!.name)).toEqual(["Omar"]);

    await B.hub.handle(omar.id, { t: "state", room: ROOM, state: "editing" });
    await fanout(A, B);
    expect(of(sara.frames, "state")[0]).toMatchObject({
      participant: { userId: "usr_omar", state: "editing" },
    });

    await B.hub.close(omar.id);
    await fanout(A, B);
    expect(of(sara.frames, "left").map((f) => f.participant!.userId)).toEqual(["usr_omar"]);

    // Property 4: strictly increasing seq per room on every socket.
    const seqs = sara.frames.filter((f) => f.seq !== undefined).map((f) => f.seq!);
    expect([...seqs].sort((x, y) => x - y)).toEqual(seqs);
    expect(new Set(seqs).size).toBe(seqs.length);
    // Property 5: no frame carries anything but identity, state, room, version.
    for (const f of [...sara.frames, ...omar.frames]) expect(isContentFree(f)).toBe(true);
    await A.hub.close(sara.id);
  });

  it("1.6 / 5.3: refused admission is not_found; rooms are keyed by the tenant", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const A = instance((_t, id) => id !== "brd_01JNOTYOURS0");
    const a = conn(T1, "usr_a", "A");
    const b = conn(T2, "usr_b", "B");
    A.hub.open(a);
    A.hub.open(b);
    await A.hub.handle(a.id, { t: "join", room: "board:brd_01JNOTYOURS0" as RoomId });
    expect(of(a.frames, "error")).toEqual([
      { t: "error", room: "board:brd_01JNOTYOURS0", code: "not_found" },
    ]);
    // Same room id, two tenants: neither sees the other.
    await A.hub.handle(a.id, { t: "join", room: ROOM });
    await A.hub.handle(b.id, { t: "join", room: ROOM });
    await fanout(A);
    expect(of(b.frames, "snapshot")[0]!.participants!.map((p) => p.userId)).toEqual(["usr_b"]);
    expect(of(a.frames, "joined")).toEqual([]);
    expect(roomKey(T1, ROOM)).not.toBe(roomKey(T2, ROOM));
    await A.hub.close(a.id);
    await A.hub.close(b.id);
  });

  it("thread: admission mirrors member rule; non-member receives not_found", async () => {
    const T = tenant();
    const admit = (type: string) => type === "thread";
    const A = instance(admit);
    const B = instance((_t) => false); // Non-member sees not_found
    const member = conn(T, "usr_member", "Member");
    const nonMember = conn(T, "usr_other", "Other");
    A.hub.open(member);
    B.hub.open(nonMember);
    await A.hub.handle(member.id, { t: "join", room: "thread:thr_01JTESTTHREAD0" as RoomId });
    await fanout(A, B);
    expect(of(member.frames, "snapshot")).toHaveLength(1);
    await B.hub.handle(nonMember.id, { t: "join", room: "thread:thr_01JTESTTHREAD0" as RoomId });
    await fanout(A, B);
    expect(of(nonMember.frames, "error")).toEqual([
      { t: "error", room: "thread:thr_01JTESTTHREAD0", code: "not_found" },
    ]);
    expect(of(member.frames, "joined")).toHaveLength(0); // Non-member never joined
    await A.hub.close(member.id);
    await B.hub.close(nonMember.id);
  });

  it("1.5: a participant whose heartbeat lapsed is swept and reported once", async () => {
    const T = tenant();
    const A = instance();
    const B = instance();
    const sara = conn(T, "usr_sara", "Sara");
    const khalid = conn(T, "usr_khalid", "Khalid");
    A.hub.open(sara);
    B.hub.open(khalid);
    await A.hub.handle(sara.id, { t: "join", room: ROOM });
    await B.hub.handle(khalid.id, { t: "join", room: ROOM });
    await fanout(A, B);
    // Khalid's instance died: no leave, and his key expires (TTL 30 s, simulated).
    await participants.delete({ tenant: T, room: ROOM, user: "usr_khalid" });
    await Promise.all([A.hub.sweep(), B.hub.sweep()]);
    await fanout(A, B);
    expect(of(sara.frames, "left")).toHaveLength(1);
    expect(of(sara.frames, "left")[0]!.participant).toMatchObject({
      userId: "usr_khalid",
      name: "Khalid",
    });
    await A.hub.close(sara.id);
  });

  it("3.4: with the topic down, same-instance sockets still hear each other and see partial", async () => {
    const T = tenant();
    const A = instance();
    const x = conn(T, "usr_x", "X");
    const y = conn(T, "usr_y", "Y");
    A.hub.open(x);
    A.hub.open(y);
    await A.hub.handle(x.id, { t: "join", room: ROOM });
    A.failPublish = true;
    await A.hub.handle(y.id, { t: "join", room: ROOM });
    expect(of(x.frames, "joined").map((f) => f.participant!.userId)).toEqual(["usr_y"]);
    expect(of(x.frames, "degraded")).toEqual([{ t: "degraded", mode: "partial" }]);
    await A.hub.close(x.id);
    await A.hub.close(y.id);
  });

  it("3.6: state floods are coalesced to the latest once per second", async () => {
    const T = tenant();
    let now = 1_000_000;
    const A = instance();
    const hub = new PresenceHub({
      relay: A.relay,
      participants,
      members: roomMembers,
      admit: async () => true,
      now: () => now,
    });
    A.hub = hub;
    const x = conn(T, "usr_x", "X");
    const y = conn(T, "usr_y", "Y");
    hub.open(x);
    hub.open(y);
    await hub.handle(x.id, { t: "join", room: ROOM });
    await hub.handle(y.id, { t: "join", room: ROOM });
    for (let i = 0; i < 30; i++)
      await hub.handle(y.id, {
        t: "state",
        room: ROOM,
        state: i % 2 ? "editing" : "viewing",
      });
    expect(of(x.frames, "state").length).toBeLessThanOrEqual(10);
    now += 1_000;
    await new Promise((r) => setTimeout(r, 1_100));
    const states = of(x.frames, "state");
    expect(states.at(-1)!.participant!.state).toBe("editing");
    await hub.close(x.id);
    await hub.close(y.id);
  });

  it("2.6: an owner's record change reaches the Room", async () => {
    const T = tenant();
    const A = instance();
    const x = conn(T, "usr_x", "X");
    A.hub.open(x);
    await A.hub.handle(x.id, { t: "join", room: ROOM });
    await A.hub.recordChanged(T, ROOM, 8, "Sara");
    expect(of(x.frames, "record_changed")).toEqual([
      expect.objectContaining({ room: ROOM, version: 8, by: "Sara" }),
    ]);
    await A.hub.close(x.id);
  });

  it("7.2: a room over 50 participants snapshots the first five plus the total", async () => {
    const T = tenant();
    const A = instance();
    const conns = Array.from({ length: 52 }, (_, i) =>
      conn(T, `usr_${String(i).padStart(3, "0")}`, `P${String(i).padStart(3, "0")}`),
    );
    const last = conns.at(-1)!;
    // A participant key lives 30 s (PARTICIPANT_TTL_MS): on a loaded machine 52 joins one after
    // another can outlast it and the last snapshot would count fewer. So after the joins every
    // socket heartbeats (what a live client does), and the last snapshot is taken only once all 51
    // are in the cache.
    for (const c of conns.slice(0, -1)) {
      A.hub.open(c);
      await A.hub.handle(c.id, { t: "join", room: ROOM });
    }
    await Promise.all(conns.slice(0, -1).map((c) => A.hub.handle(c.id, { t: "heartbeat" })));
    await vi.waitFor(
      async () => expect(await roomMembers.items({ tenant: T, room: ROOM })).toHaveLength(51),
      { timeout: 5_000 },
    );
    A.hub.open(last);
    await A.hub.handle(last.id, { t: "join", room: ROOM });
    // Wait for the hub's own state (the last socket's snapshot), not for a fixed time.
    await vi.waitFor(() => expect(of(last.frames, "snapshot")).toHaveLength(1), { timeout: 5_000 });
    const snap = of(last.frames, "snapshot")[0]!;
    expect(snap).toMatchObject({ truncated: true, total: 52 });
    expect(snap.participants).toHaveLength(5);
    // State events keep flowing: wait until the last socket has the frame the hub delivers.
    await A.hub.handle(conns[0]!.id, { t: "state", room: ROOM, state: "editing" });
    await vi.waitFor(() => expect(of(last.frames, "state")).toHaveLength(1), { timeout: 5_000 });
    for (const c of conns) await A.hub.close(c.id);
  });
});
