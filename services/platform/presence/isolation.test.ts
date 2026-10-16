import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { type RoomId } from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { participants, relayLog, relaySeq, roomMembers } from "./cache";
import { PresenceHub, roomKey, type PresenceOutFrame, type RoomEvent } from "./hub";

/*
 * Tenant isolation for Presence (spec 047 criterion 5.3), against the real cache. Presence has
 * no database: its state is the participant keys, the member sets and the fan-out log, all
 * keyed by the tenant taken from AuthData. Two tenants use the SAME room id (and the same user
 * id) on the same instances, and neither may see the other's participants, events or sweeps.
 */

const ROOM = "board:brd_01JISOLATEDROOM" as RoomId;

interface Inst {
  hub: PresenceHub;
  relay: RoomRelay<RoomEvent>;
  outbox: RelayMessage[];
}

function instance(admit: (type: string, id: string) => boolean = () => true): Inst {
  const inst = { outbox: [] as RelayMessage[] } as Inst;
  inst.relay = new RoomRelay<RoomEvent>(
    { seq: relaySeq, log: relayLog },
    async (m) => void inst.outbox.push(m),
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
const ROOM_EVENTS = ["joined", "left", "state", "record_changed"];
const events = (frames: PresenceOutFrame[]) => frames.filter((f) => ROOM_EVENTS.includes(f.t));

describe("presence isolation", () => {
  it("the same room id and user id in two tenants are separate participants, across instances", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const A = instance();
    const B = instance();
    // The same user id in both tenants (ids are only unique per tenant by construction).
    const one = conn(T1, "usr_same", "Tenant One Sara");
    const two = conn(T2, "usr_same", "Tenant Two Sara");
    const watcher1 = conn(T1, "usr_w1", "W1");
    const watcher2 = conn(T2, "usr_w2", "W2");
    A.hub.open(one);
    B.hub.open(two);
    A.hub.open(watcher1);
    // Tenant 2's watcher shares instance A with tenant 1's people: one hub, two tenants.
    A.hub.open(watcher2);
    await A.hub.handle(watcher1.id, { t: "join", room: ROOM });
    await A.hub.handle(watcher2.id, { t: "join", room: ROOM });
    await A.hub.handle(one.id, { t: "join", room: ROOM });
    await B.hub.handle(two.id, { t: "join", room: ROOM });
    await fanout(A, B);

    // Each tenant's snapshot holds only its own people.
    expect(of(two.frames, "snapshot")[0]!.participants!.map((p) => p.name)).toEqual([
      "Tenant Two Sara",
      "W2",
    ]);
    expect(of(one.frames, "snapshot")[0]!.participants!.map((p) => p.name)).toEqual([
      "Tenant One Sara",
      "W1",
    ]);
    // A join in tenant 1 reaches tenant 1's watcher only, though tenant 2's shares the hub.
    expect(of(watcher1.frames, "joined").map((f) => f.participant!.name)).toEqual([
      "Tenant One Sara",
    ]);
    expect(of(watcher2.frames, "joined").map((f) => f.participant!.name)).toEqual([
      "Tenant Two Sara",
    ]);

    // The cache holds the two under different keys.
    expect(await participants.get({ tenant: T1, room: ROOM, user: "usr_same" })).toMatchObject({
      name: "Tenant One Sara",
    });
    expect(await participants.get({ tenant: T2, room: ROOM, user: "usr_same" })).toMatchObject({
      name: "Tenant Two Sara",
    });
    expect((await roomMembers.items({ tenant: T1, room: ROOM })).sort()).toEqual([
      "usr_same",
      "usr_w1",
    ]);
    expect((await roomMembers.items({ tenant: T2, room: ROOM })).sort()).toEqual([
      "usr_same",
      "usr_w2",
    ]);
    expect(roomKey(T1, ROOM)).not.toBe(roomKey(T2, ROOM));
    expect(await A.relay.current(roomKey(T1, ROOM))).toBeGreaterThan(0);
    expect(await A.relay.current(roomKey(tenant(), ROOM))).toBe(0);

    // A state change in tenant 1 never reaches tenant 2 on either instance.
    const before = events(watcher2.frames).length;
    await A.hub.handle(one.id, { t: "state", room: ROOM, state: "editing" });
    await fanout(A, B);
    expect(events(watcher2.frames)).toHaveLength(before);
    expect(events(two.frames).every((f) => f.participant?.name !== "Tenant One Sara")).toBe(true);

    // Leaving in tenant 1 removes only tenant 1's participant.
    await A.hub.close(one.id);
    await fanout(A, B);
    expect(await participants.get({ tenant: T1, room: ROOM, user: "usr_same" })).toBeUndefined();
    expect(await participants.get({ tenant: T2, room: ROOM, user: "usr_same" })).toMatchObject({
      name: "Tenant Two Sara",
    });
    expect(of(two.frames, "left")).toEqual([]);
    expect(of(watcher1.frames, "left").map((f) => f.participant!.name)).toEqual([
      "Tenant One Sara",
    ]);

    await B.hub.close(two.id);
    await A.hub.close(watcher1.id);
    await A.hub.close(watcher2.id);
  });

  it("a tenant's lapsed heartbeat is swept in that tenant only", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const A = instance();
    const a1 = conn(T1, "usr_a", "A1");
    const a2 = conn(T2, "usr_a", "A2");
    const gone1 = conn(T1, "usr_gone", "Gone");
    const watch1 = conn(T1, "usr_watch", "Watch1");
    const watch2 = conn(T2, "usr_watch", "Watch2");
    for (const c of [a1, a2, gone1, watch1, watch2]) {
      A.hub.open(c);
      await A.hub.handle(c.id, { t: "join", room: ROOM });
    }
    // gone1's instance died: its participant key expires (TTL simulated).
    await participants.delete({ tenant: T1, room: ROOM, user: "usr_gone" });
    await A.hub.sweep();
    await fanout(A);
    expect(of(watch1.frames, "left").map((f) => f.participant!.userId)).toEqual(["usr_gone"]);
    expect(of(watch2.frames, "left")).toEqual([]);
    expect(of(a2.frames, "left")).toEqual([]);
    expect(await roomMembers.items({ tenant: T2, room: ROOM })).toHaveLength(2);
    for (const c of [a1, a2, gone1, watch1, watch2]) await A.hub.close(c.id);
  });

  it("an owner's record change in one tenant is delivered to that tenant's Room only", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const A = instance();
    const B = instance();
    const x1 = conn(T1, "usr_x", "X1");
    const x2 = conn(T2, "usr_x", "X2");
    A.hub.open(x1);
    B.hub.open(x2);
    await A.hub.handle(x1.id, { t: "join", room: ROOM });
    await B.hub.handle(x2.id, { t: "join", room: ROOM });

    await A.hub.recordChanged(T1, ROOM, 4, "Sara");
    await fanout(A, B);
    expect(of(x1.frames, "record_changed")).toEqual([
      expect.objectContaining({ room: ROOM, version: 4, by: "Sara" }),
    ]);
    expect(of(x2.frames, "record_changed")).toEqual([]);
    await A.hub.close(x1.id);
    await B.hub.close(x2.id);
  });

  it("admission is the owner's call as the Member: a refused board leaves no cache trace", async () => {
    const T = tenant();
    const A = instance(() => false);
    const c = conn(T, "usr_x", "X");
    A.hub.open(c);
    await A.hub.handle(c.id, { t: "join", room: ROOM });
    expect(of(c.frames, "error")).toEqual([{ t: "error", room: ROOM, code: "not_found" }]);
    expect(await participants.get({ tenant: T, room: ROOM, user: "usr_x" })).toBeUndefined();
    expect(await roomMembers.items({ tenant: T, room: ROOM })).toEqual([]);
    expect(A.relay.watched()).toEqual([]);
    await A.hub.close(c.id);
  });

  it("holds no database, so there is no tenant table to isolate and no migration to check", () => {
    const dir = import.meta.dirname;
    const files = readdirSync(dir);
    expect(files).not.toContain("migrations");
    for (const f of files.filter((n) => n.endsWith(".ts") && !n.endsWith(".test.ts")))
      expect(readFileSync(path.join(dir, f), "utf8"), f).not.toMatch(
        /SQLDatabase|defineEntity|MikroORM|withTenant|withGlobal/,
      );
  });
});
