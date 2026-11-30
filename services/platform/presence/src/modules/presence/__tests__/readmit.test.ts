import { randomUUID } from "node:crypto";

import { HEARTBEAT_MS, isContentFree, parseRoom, type RoomId } from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay } from "#lib/realtime/relay";
import { admitter } from "../functions/admission.function";
import { participants, relayLog, relaySeq, roomMembers } from "../../../infra/cache";
import {
  PresenceHub,
  READMIT_MS,
  roomKey,
  type PresenceOutFrame,
  type RoomEvent,
} from "../services/hub.service";

/*
 * Re-admission (plan sites-builder-2026-11-12 §3): a joined Room is asked again on the member's
 * heartbeat once a minute, so a removed permission drops them; and the Website editor's
 * `site:<tenant id>` room follows the same owner-decides rule as every other Room.
 */

const tenant = () => `ten_${randomUUID().replace(/-/g, "").slice(0, 26)}`;

function hubWith(admit: (type: string, id: string) => boolean, clock: { now: number }) {
  let hub: PresenceHub | null = null;
  const relay = new RoomRelay<RoomEvent>(
    { seq: relaySeq, log: relayLog },
    async () => undefined,
    (room, seq, ev) => hub?.deliver(room, seq, ev),
    Date.now,
    false,
  );
  hub = new PresenceHub({
    relay,
    participants,
    members: roomMembers,
    admit: async (t, id) => admit(t, id),
    now: () => clock.now,
  });
  return hub;
}

function conn(tenantId: string, userId: string) {
  const frames: PresenceOutFrame[] = [];
  return {
    id: randomUUID(),
    tenantId,
    userId,
    name: "Sara",
    send: (m: PresenceOutFrame) => frames.push(m),
    frames,
  };
}

describe("presence re-admission", () => {
  it("parses the site room: `site:<tenant id>`", () => {
    const t = tenant();
    expect(parseRoom(`site:${t}`)).toEqual({ type: "site", id: t });
    expect(parseRoom("site:home")).toBeNull();
  });

  it("asks the owner again after a minute and drops a member it refuses", async () => {
    const T = tenant();
    const room = `site:${T}` as RoomId;
    const clock = { now: 1_000_000 };
    let allowed = true;
    let asked = 0;
    const hub = hubWith((type, id) => {
      asked++;
      return type === "site" && id === T && allowed;
    }, clock);
    const sara = conn(T, "usr_sara");
    hub.open(sara);
    await hub.handle(sara.id, { t: "join", room });
    expect(sara.frames.filter((f) => f.t === "snapshot")).toHaveLength(1);
    expect(asked).toBe(1);

    // Within the minute a heartbeat only refreshes.
    clock.now += READMIT_MS - 1;
    await hub.handle(sara.id, { t: "heartbeat" });
    expect(asked).toBe(1);

    // Past it, still allowed: stays, asked once more.
    clock.now += 2;
    await hub.handle(sara.id, { t: "heartbeat" });
    expect(asked).toBe(2);
    expect(sara.frames.filter((f) => f.t === "error")).toEqual([]);

    // Permission removed: the next due heartbeat drops her with the join's not_found.
    allowed = false;
    clock.now += READMIT_MS;
    await hub.handle(sara.id, { t: "heartbeat" });
    expect(sara.frames.filter((f) => f.t === "error")).toEqual([
      { t: "error", room, code: "not_found" },
    ]);
    expect(await roomMembers.items({ tenant: T, room })).not.toContain("usr_sara");
    // Gone from the Room: her state frames are ignored, and nothing more is asked.
    await hub.handle(sara.id, { t: "state", room, state: "editing" });
    clock.now += READMIT_MS;
    await hub.handle(sara.id, { t: "heartbeat" });
    expect(asked).toBe(3);
    for (const f of sara.frames) expect(isContentFree(f)).toBe(true);
    await hub.close(sara.id);
  });

  it("an owner check that fails is a refusal (fail closed)", async () => {
    const T = tenant();
    const room = `site:${T}` as RoomId;
    const clock = { now: 5_000_000 };
    let broken = false;
    const hub = hubWith(() => {
      if (broken) throw new Error("owner down");
      return true;
    }, clock);
    const omar = conn(T, "usr_omar");
    hub.open(omar);
    await hub.handle(omar.id, { t: "join", room });
    broken = true;
    clock.now += READMIT_MS;
    await hub.handle(omar.id, { t: "heartbeat" });
    expect(omar.frames.filter((f) => f.t === "error")).toEqual([
      { t: "error", room, code: "not_found" },
    ]);
    await hub.close(omar.id);
  });

  it("other Room types keep their join-time admission (flag-off behaviour unchanged)", async () => {
    const T = tenant();
    const room = `thread:thr_${randomUUID().replace(/-/g, "").slice(0, 20)}` as RoomId;
    const clock = { now: 9_000_000 };
    let asked = 0;
    const hub = hubWith(() => {
      asked++;
      return asked === 1;
    }, clock);
    const lea = conn(T, "usr_lea");
    hub.open(lea);
    await hub.handle(lea.id, { t: "join", room });
    expect(lea.frames.filter((f) => f.t === "snapshot")).toHaveLength(1);
    clock.now += READMIT_MS * 3;
    await hub.handle(lea.id, { t: "heartbeat" });
    expect(asked).toBe(1);
    expect(lea.frames.filter((f) => f.t === "error")).toEqual([]);
    await hub.close(lea.id);
  });

  it("the admission map refuses a site room without its owner's check, and follows it with", async () => {
    const T = tenant();
    expect(await admitter({})("site", T)).toBe(false);
    const admit = admitter({ site: async (id) => ({ readable: id === T }) });
    expect(await admit("site", T)).toBe(true);
    expect(await admit("site", tenant())).toBe(false);
  });
});

describe("presence re-admission on every frame, and for silent clients (M4)", () => {
  const stateOf = (room: RoomId): RoomEvent => ({
    t: "state",
    room,
    participant: {
      userId: "usr_omar",
      name: "Omar",
      avatarRef: null,
      colour: 1,
      state: "editing",
      agent: false,
    },
  });

  it("asks the owner on a non-heartbeat frame once a minute has passed", async () => {
    const T = tenant();
    const room = `site:${T}` as RoomId;
    const clock = { now: 2_000_000 };
    let allowed = true;
    const hub = hubWith(() => allowed, clock);
    const sara = conn(T, "usr_sara");
    hub.open(sara);
    await hub.handle(sara.id, { t: "join", room });
    allowed = false;
    clock.now += READMIT_MS + 1;
    // A state frame, no heartbeat: she is asked, refused and dropped all the same.
    await hub.handle(sara.id, { t: "state", room, state: "editing" });
    expect(sara.frames.filter((f) => f.t === "error")).toEqual([
      { t: "error", room, code: "not_found" },
    ]);
    await hub.close(sara.id);
  });

  it("drops a silent client in a site room once its admission is a minute and two heartbeats old", async () => {
    const T = tenant();
    const room = `site:${T}` as RoomId;
    const clock = { now: 3_000_000 };
    const hub = hubWith(() => true, clock);
    const silent = conn(T, "usr_silent");
    hub.open(silent);
    await hub.handle(silent.id, { t: "join", room });
    silent.frames.length = 0;

    // Not yet stale: an event reaches it.
    clock.now += READMIT_MS + 2 * HEARTBEAT_MS - 1;
    hub.deliver(roomKey(T, room), 9_000, stateOf(room));
    expect(silent.frames.map((f) => f.t)).toEqual(["state"]);

    // Stale: it is told not_found and gets nothing more.
    silent.frames.length = 0;
    clock.now += 2;
    hub.deliver(roomKey(T, room), 9_001, stateOf(room));
    expect(silent.frames).toEqual([{ t: "error", room, code: "not_found" }]);
    await new Promise((r) => setTimeout(r, 0));
    silent.frames.length = 0;
    hub.deliver(roomKey(T, room), 9_002, stateOf(room));
    expect(silent.frames).toEqual([]);
    await hub.close(silent.id);
  });

  it("leaves a thread room exactly as before: no drop however old the admission", async () => {
    const T = tenant();
    const room = `thread:thr_${randomUUID().replace(/-/g, "").slice(0, 20)}` as RoomId;
    const clock = { now: 4_000_000 };
    const hub = hubWith(() => true, clock);
    const lea = conn(T, "usr_lea");
    hub.open(lea);
    await hub.handle(lea.id, { t: "join", room });
    lea.frames.length = 0;
    clock.now += READMIT_MS * 10;
    hub.deliver(roomKey(T, room), 9_000, stateOf(room));
    expect(lea.frames.map((f) => f.t)).toEqual(["state"]);
    expect(lea.frames.filter((f) => f.t === "error")).toEqual([]);
    await hub.close(lea.id);
  });
});
