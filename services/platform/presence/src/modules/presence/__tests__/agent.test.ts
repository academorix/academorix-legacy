import { randomUUID } from "node:crypto";

import { isContentFree, type RoomId } from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay, type RelayMessage } from "#lib/realtime/relay";
import { participants, relayLog, relaySeq, roomMembers } from "../../../infra/cache";
import {
  PresenceHub,
  agentMemberId,
  type PresenceOutFrame,
  type RoomEvent,
} from "../services/hub.service";

/*
 * Academorix AI as a Live Board participant (ADR 0039, `ai.studio.liveParticipant`): the
 * member's AI is admitted only on a connection that already joined the board Room, only while
 * the flag is on, is kept under its own cache key, leaves with the member (leave, socket, Stop),
 * and every event stays content-free with `agent`.
 */

const ROOM = "board:brd_01JAGENTROOM0" as RoomId;

interface Inst {
  hub: PresenceHub;
  relay: RoomRelay<RoomEvent>;
  outbox: RelayMessage[];
}

function instance(agentAllowed = true): Inst {
  const inst = { outbox: [] as RelayMessage[] } as Inst;
  inst.relay = new RoomRelay<RoomEvent>(
    { seq: relaySeq, log: relayLog },
    async (m) => {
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
    admit: async () => true,
    agentAllowed: async () => agentAllowed,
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

describe("presence: the member's AI participant", () => {
  it("refuses the agent frame before the member joined the room (not_found)", async () => {
    const T = tenant();
    const A = instance();
    const sara = conn(T, "usr_sara", "Sara");
    A.hub.open(sara);
    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "working" });
    expect(of(sara.frames, "error")).toEqual([{ t: "error", room: ROOM, code: "not_found" }]);
    expect(
      await participants.get({ tenant: T, room: ROOM, user: agentMemberId("usr_sara") }),
    ).toBeFalsy();
    await A.hub.close(sara.id);
  });

  it("flag off: the agent frame is refused and no AI participant appears", async () => {
    const T = tenant();
    const A = instance(false);
    const sara = conn(T, "usr_sara", "Sara");
    const omar = conn(T, "usr_omar", "Omar");
    A.hub.open(sara);
    A.hub.open(omar);
    await A.hub.handle(sara.id, { t: "join", room: ROOM });
    await A.hub.handle(omar.id, { t: "join", room: ROOM });
    await fanout(A);
    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "working" });
    await fanout(A);
    expect(of(sara.frames, "error")).toEqual([{ t: "error", room: ROOM, code: "not_found" }]);
    const all = [...sara.frames, ...omar.frames];
    expect(all.some((f) => f.participant?.agent || f.participants?.some((p) => p.agent))).toBe(
      false,
    );
    expect(await roomMembers.items({ tenant: T, room: ROOM })).not.toContain(
      agentMemberId("usr_sara"),
    );
    await A.hub.close(sara.id);
    await A.hub.close(omar.id);
  });

  it("only on a board room", async () => {
    const T = tenant();
    const A = instance();
    const sara = conn(T, "usr_sara", "Sara");
    A.hub.open(sara);
    const plan = "plan:pln_01JAGENTPLAN0" as RoomId;
    await A.hub.handle(sara.id, { t: "join", room: plan });
    await A.hub.handle(sara.id, { t: "agent", room: plan, state: "working" });
    expect(of(sara.frames, "error")).toEqual([{ t: "error", room: plan, code: "not_found" }]);
    await A.hub.close(sara.id);
  });

  it("joins under its own key, reaches the other instance, and leaves with the member", async () => {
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
    await fanout(A, B);

    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "working" });
    await fanout(A, B);
    const joined = of(omar.frames, "joined").map((f) => f.participant!);
    expect(joined).toContainEqual(
      expect.objectContaining({ userId: "usr_sara", name: "Sara", agent: true, state: "editing" }),
    );
    // The member's own entry is untouched; the AI has its own key.
    expect(await participants.get({ tenant: T, room: ROOM, user: "usr_sara" })).toMatchObject({
      agent: false,
    });
    expect(
      await participants.get({ tenant: T, room: ROOM, user: agentMemberId("usr_sara") }),
    ).toMatchObject({ agent: true });

    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "idle" });
    await fanout(A, B);
    expect(of(omar.frames, "state").at(-1)!.participant).toMatchObject({
      agent: true,
      state: "viewing",
    });

    // The heartbeat refreshes the AI's key too.
    await participants.delete({ tenant: T, room: ROOM, user: agentMemberId("usr_sara") });
    await A.hub.handle(sara.id, { t: "heartbeat" });
    expect(
      await participants.get({ tenant: T, room: ROOM, user: agentMemberId("usr_sara") }),
    ).toMatchObject({ agent: true });

    // A late joiner's snapshot lists both.
    const late = conn(T, "usr_late", "Late");
    B.hub.open(late);
    await B.hub.handle(late.id, { t: "join", room: ROOM });
    const snap = of(late.frames, "snapshot")[0]!.participants!;
    expect(snap.filter((p) => p.userId === "usr_sara").map((p) => p.agent)).toEqual([false, true]);

    await A.hub.handle(sara.id, { t: "leave", room: ROOM });
    await fanout(A, B);
    const left = of(omar.frames, "left").map((f) => f.participant!);
    expect(left).toEqual([
      expect.objectContaining({ userId: "usr_sara", agent: true }),
      expect.objectContaining({ userId: "usr_sara", agent: false }),
    ]);
    expect(await roomMembers.items({ tenant: T, room: ROOM })).not.toContain(
      agentMemberId("usr_sara"),
    );

    for (const f of [...omar.frames, ...sara.frames, ...late.frames])
      expect(isContentFree(f)).toBe(true);
    await A.hub.close(sara.id);
    await B.hub.close(omar.id);
    await B.hub.close(late.id);
  });

  it("Stop (off) and a closed socket both remove the AI", async () => {
    const T = tenant();
    const A = instance();
    const sara = conn(T, "usr_sara", "Sara");
    const omar = conn(T, "usr_omar", "Omar");
    A.hub.open(sara);
    A.hub.open(omar);
    await A.hub.handle(sara.id, { t: "join", room: ROOM });
    await A.hub.handle(omar.id, { t: "join", room: ROOM });
    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "working" });
    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "off" });
    await fanout(A);
    expect(of(omar.frames, "left").map((f) => f.participant!.agent)).toEqual([true]);

    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "working" });
    await A.hub.close(sara.id);
    await fanout(A);
    expect(of(omar.frames, "left").map((f) => f.participant!.agent)).toEqual([true, true, false]);
    expect(await roomMembers.items({ tenant: T, room: ROOM })).toEqual(["usr_omar"]);
    await A.hub.close(omar.id);
  });

  it("a lapsed AI key is swept and reported as the AI", async () => {
    const T = tenant();
    const A = instance();
    const sara = conn(T, "usr_sara", "Sara");
    const omar = conn(T, "usr_omar", "Omar");
    A.hub.open(sara);
    A.hub.open(omar);
    await A.hub.handle(sara.id, { t: "join", room: ROOM });
    await A.hub.handle(omar.id, { t: "join", room: ROOM });
    await A.hub.handle(sara.id, { t: "agent", room: ROOM, state: "working" });
    await fanout(A);
    await participants.delete({ tenant: T, room: ROOM, user: agentMemberId("usr_sara") });
    await A.hub.sweep();
    await fanout(A);
    expect(of(omar.frames, "left").at(-1)!.participant).toMatchObject({
      userId: "usr_sara",
      name: "Sara",
      agent: true,
    });
    await A.hub.close(sara.id);
    await A.hub.close(omar.id);
  });
});
