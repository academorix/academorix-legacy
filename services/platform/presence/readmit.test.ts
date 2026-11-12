import { randomUUID } from "node:crypto";

import { isContentFree, parseRoom, type RoomId } from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay } from "../../lib/realtime/relay";
import { admitter } from "./admission";
import { participants, relayLog, relaySeq, roomMembers } from "./cache";
import { PresenceHub, READMIT_MS, type PresenceOutFrame, type RoomEvent } from "./hub";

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
