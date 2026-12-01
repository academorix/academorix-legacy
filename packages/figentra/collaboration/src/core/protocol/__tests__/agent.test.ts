import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { toBase64 } from "../base64";
import { LiveDocSession } from "#core/doc-session";
import { PresenceSession, type RoomView } from "#core/sessions/presence-session";
import {
  isContentFree,
  parseAiAware,
  parseDocClientMessage,
  parsePresenceClientMessage,
  participantKey,
  type RoomId,
} from "../protocol";
import type { SocketHandlers, SocketOpener } from "../socket";

/*
 * Academorix AI on a Live Board (ADR 0039), client side: the AI participant is keyed apart from
 * its member, the `agent` frame is sent only for a joined Room and replayed after a reconnect,
 * aware frames carry an `ai` part, and a relayed update's `from` is readable inside observers.
 */

function fakeServer() {
  const sockets: { h: SocketHandlers; sent: object[] }[] = [];
  const opener: SocketOpener = (_path, h) => {
    const s = { h, sent: [] as object[] };
    sockets.push(s);
    queueMicrotask(() => h.onOpen());
    return { send: (m) => s.sent.push(m), close: () => undefined };
  };
  return {
    opener,
    sockets,
    get last() {
      return sockets[sockets.length - 1]!;
    },
  };
}

const ROOM = "board:brd_01JAAAAAAAAA" as RoomId;
const person = (userId: string, name: string, agent = false) => ({
  userId,
  name,
  avatarRef: null,
  colour: 1,
  state: agent ? ("editing" as const) : ("viewing" as const),
  agent,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("protocol: the agent participant", () => {
  it("parses the agent frame and refuses bad states", () => {
    expect(parsePresenceClientMessage({ t: "agent", room: ROOM, state: "working" })).toEqual({
      t: "agent",
      room: ROOM,
      state: "working",
    });
    expect(parsePresenceClientMessage({ t: "agent", room: ROOM, state: "drafting" })).toBeNull();
    expect(parsePresenceClientMessage({ t: "agent", room: "nope", state: "off" })).toBeNull();
  });

  it("allow-lists `agent` in a Presence Event, nothing more", () => {
    const p = person("usr_sara", "Sara", true);
    expect(isContentFree({ t: "joined", room: ROOM, seq: 1, participant: p })).toBe(true);
    expect(
      isContentFree({ t: "joined", room: ROOM, seq: 1, participant: { ...p, instruction: "x" } }),
    ).toBe(false);
    expect(isContentFree({ t: "state", room: ROOM, seq: 2, participant: p, draft: [] })).toBe(
      false,
    );
  });

  it("keys a member and their AI apart", () => {
    expect(participantKey(person("usr_a", "A"))).toBe("usr_a");
    expect(participantKey(person("usr_a", "A", true))).toBe("usr_a:ai");
  });

  it("reads the ai part of an aware frame leniently", () => {
    expect(parseAiAware({ cursor: { x: 1, y: 2 }, drafting: ["p1", 3, "x".repeat(41)] })).toEqual({
      cursor: { x: 1, y: 2 },
      drafting: ["p1"],
    });
    expect(parseAiAware("nope")).toBeNull();
    expect(
      parseDocClientMessage({ t: "aware", cursor: null, selection: [], ai: { cursor: null } }),
    ).toEqual({ t: "aware", cursor: null, selection: [], ai: { cursor: null, drafting: [] } });
  });
});

describe("PresenceSession: the member's AI", () => {
  it("sends agent only for a joined Room, lists AI apart from people, and replays it after a drop", async () => {
    const srv = fakeServer();
    const s = new PresenceSession(srv.opener);
    s.setAgent(ROOM, "working"); // not joined: nothing is sent
    let view: RoomView | null = null;
    s.join(ROOM, (v) => (view = v));
    await vi.advanceTimersByTimeAsync(0);
    expect(srv.last.sent.some((m) => (m as { t: string }).t === "agent")).toBe(false);

    s.setAgent(ROOM, "working");
    s.setAgent(ROOM, "working");
    expect(srv.last.sent.filter((m) => (m as { t: string }).t === "agent")).toEqual([
      { t: "agent", room: ROOM, state: "working" },
    ]);

    const h = srv.last.h;
    h.onMessage({ t: "hello", userId: "usr_me" });
    h.onMessage({
      t: "snapshot",
      room: ROOM,
      seq: 1,
      participants: [person("usr_me", "Me"), person("usr_me", "Me", true)],
      truncated: false,
      total: 2,
    });
    expect(view!.others).toEqual([]);
    expect(view!.agents.map((p) => participantKey(p))).toEqual(["usr_me:ai"]);

    h.onMessage({
      t: "joined",
      room: ROOM,
      seq: 2,
      participant: person("usr_sara", "Sara", true),
    });
    expect(view!.lastEvent).toMatchObject({ kind: "joined", name: "Sara", agent: true });
    expect(view!.agents.map((p) => participantKey(p))).toEqual(["usr_me:ai", "usr_sara:ai"]);
    h.onMessage({ t: "left", room: ROOM, seq: 3, participant: person("usr_sara", "Sara", true) });
    expect(view!.agents.map((p) => participantKey(p))).toEqual(["usr_me:ai"]);
    expect(view!.others).toEqual([]);

    h.onClose({ final: false });
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(srv.last.sent).toContainEqual({ t: "agent", room: ROOM, state: "working" });
  });
});

describe("LiveDocSession: from + ai", () => {
  it("names the sender inside an observer and sends the ai part with awareness", async () => {
    const srv = fakeServer();
    const s = new LiveDocSession(srv.opener, "/studio/sync/brd_x").start();
    await vi.advanceTimersByTimeAsync(0);
    const h = srv.last.h;
    h.onMessage({ t: "hello", self: "me", canEdit: true, colour: 2 });
    h.onMessage({
      t: "aware",
      peer: { key: "k1", userId: "usr_k", name: "Khalid", colour: 3 },
      cursor: null,
      selection: [],
      ai: { cursor: { x: 50, y: 30 }, drafting: ["p1"] },
    });
    expect(s.snapshot.peers[0]!.ai).toEqual({ cursor: { x: 50, y: 30 }, drafting: ["p1"] });

    const seen: (string | null)[] = [];
    s.doc.getMap("m").observe(() => seen.push(s.peerName(s.remoteFrom) ?? "someone else"));
    const other = new Y.Doc();
    other.getMap("m").set("a", 1);
    h.onMessage({ t: "update", update: toBase64(Y.encodeStateAsUpdate(other)), from: "k1" });
    other.getMap("m").set("a", 2);
    h.onMessage({ t: "update", update: toBase64(Y.encodeStateAsUpdate(other)) });
    expect(seen).toEqual(["Khalid", "someone else"]);
    expect(s.remoteFrom).toBeNull();

    s.setAwareness(null, [], { cursor: { x: 1, y: 1 }, drafting: ["p2"] });
    await vi.advanceTimersByTimeAsync(60);
    s.setAwareness({ x: 2, y: 2 }, []);
    await vi.advanceTimersByTimeAsync(60);
    s.setAwareness(null, [], null);
    await vi.advanceTimersByTimeAsync(60);
    expect(srv.last.sent.filter((m) => (m as { t: string }).t === "aware")).toEqual([
      { t: "aware", cursor: null, selection: [], ai: { cursor: { x: 1, y: 1 }, drafting: ["p2"] } },
      {
        t: "aware",
        cursor: { x: 2, y: 2 },
        selection: [],
        ai: { cursor: { x: 1, y: 1 }, drafting: ["p2"] },
      },
      { t: "aware", cursor: null, selection: [] },
    ]);
    s.close();
  });
});
