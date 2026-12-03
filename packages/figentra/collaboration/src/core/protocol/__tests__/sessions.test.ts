import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { fromBase64, toBase64 } from "../base64";
import { LiveDocSession } from "../../doc-session";
import {
  BOARD_SHAPE,
  docFromJson,
  readJson,
  writeJson,
  type DocShape,
} from "../../sessions/keyed-doc";
import { PresenceSession, type RoomView } from "../../sessions/presence-session";
import type { RoomId } from "../protocol";
import type { SocketHandlers, SocketOpener } from "../socket";

/** An in-memory socket: records what the client sent and lets the test play the server. */
function fakeServer() {
  const sockets: { path: string; h: SocketHandlers; sent: object[]; open: boolean }[] = [];
  const opener: SocketOpener = (path, h) => {
    const s = { path, h, sent: [] as object[], open: false };
    sockets.push(s);
    queueMicrotask(() => {
      s.open = true;
      h.onOpen();
    });
    return {
      send: (m) => s.sent.push(m),
      close: () => (s.open = false),
    };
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
const part = (userId: string, name: string, state: "viewing" | "editing" = "viewing") => ({
  userId,
  name,
  avatarRef: null,
  colour: 1,
  state,
  agent: false,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PresenceSession", () => {
  it("joins, filters itself out, applies events once, and heartbeats every 10 s", async () => {
    const srv = fakeServer();
    const s = new PresenceSession(srv.opener);
    let view: RoomView | null = null;
    s.join(ROOM, (v) => (view = v));
    expect(view!.status).toBe("unknown");
    await vi.advanceTimersByTimeAsync(0);
    expect(srv.last.sent).toContainEqual({ t: "join", room: ROOM });

    const h = srv.last.h;
    h.onMessage({ t: "hello", userId: "usr_me" });
    h.onMessage({
      t: "snapshot",
      room: ROOM,
      seq: 3,
      participants: [part("usr_me", "Me"), part("usr_sara", "Sara")],
      truncated: false,
      total: 2,
    });
    expect(view!.status).toBe("live");
    expect(view!.others.map((p) => p.name)).toEqual(["Sara"]);

    h.onMessage({ t: "joined", room: ROOM, seq: 4, participant: part("usr_k", "Khalid") });
    h.onMessage({ t: "joined", room: ROOM, seq: 4, participant: part("usr_k", "Khalid") });
    h.onMessage({
      t: "state",
      room: ROOM,
      seq: 5,
      participant: part("usr_sara", "Sara", "editing"),
    });
    expect(view!.others.map((p) => `${p.name}:${p.state}`)).toEqual([
      "Sara:editing",
      "Khalid:viewing",
    ]);
    expect(view!.lastEvent).toMatchObject({ kind: "joined", name: "Khalid" });

    h.onMessage({ t: "record_changed", room: ROOM, seq: 6, version: 8, by: "Sara" });
    expect(view!.lastChange).toEqual({ version: 8, by: "Sara", seq: 6 });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(srv.last.sent).toContainEqual({ t: "heartbeat" });
  });

  it("sends editing once, re-joins after a drop with backoff, and shows unknown meanwhile", async () => {
    const srv = fakeServer();
    const s = new PresenceSession(srv.opener);
    let view: RoomView | null = null;
    s.join(ROOM, (v) => (view = v));
    await vi.advanceTimersByTimeAsync(0);
    s.setState(ROOM, "editing");
    s.setState(ROOM, "editing");
    expect(srv.last.sent.filter((m) => (m as { t: string }).t === "state")).toHaveLength(1);
    srv.last.h.onMessage({
      t: "snapshot",
      room: ROOM,
      seq: 1,
      participants: [],
      truncated: false,
      total: 1,
    });
    expect(view!.status).toBe("live");

    srv.last.h.onClose({ final: false });
    expect(view!.status).toBe("unknown");
    expect(srv.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(srv.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(srv.sockets).toHaveLength(2);
    // second drop before it was stable: 2 s
    srv.last.h.onClose({ final: false });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(srv.sockets).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(srv.sockets).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(srv.last.sent).toEqual(
      expect.arrayContaining([
        { t: "join", room: ROOM },
        { t: "state", room: ROOM, state: "editing" },
      ]),
    );
  });

  it("degraded marks live rooms partial; error not_found marks the room unavailable", async () => {
    const srv = fakeServer();
    const s = new PresenceSession(srv.opener);
    let a: RoomView | null = null;
    let b: RoomView | null = null;
    const B = "plan:spl_01JBBBBBBBBB" as RoomId;
    s.join(ROOM, (v) => (a = v));
    s.join(B, (v) => (b = v));
    await vi.advanceTimersByTimeAsync(0);
    srv.last.h.onMessage({
      t: "snapshot",
      room: ROOM,
      seq: 1,
      participants: [],
      truncated: false,
      total: 1,
    });
    srv.last.h.onMessage({ t: "degraded", mode: "partial" });
    srv.last.h.onMessage({ t: "error", room: B, code: "not_found" });
    expect(a!.status).toBe("partial");
    expect(b!.status).toBe("unavailable");
  });

  it("leaves when the last subscriber goes", async () => {
    const srv = fakeServer();
    const s = new PresenceSession(srv.opener);
    const off1 = s.join(ROOM, () => {});
    const off2 = s.join(ROOM, () => {});
    await vi.advanceTimersByTimeAsync(0);
    off1();
    expect(srv.last.sent).not.toContainEqual({ t: "leave", room: ROOM });
    off2();
    expect(srv.last.sent).toContainEqual({ t: "leave", room: ROOM });
  });
});

describe("LiveDocSession", () => {
  const SHAPE: DocShape = BOARD_SHAPE;
  const board = {
    schemaVersion: 1,
    mode: "field",
    surfaceId: "football-11",
    formationId: null,
    layers: [{ id: "players", name: "Players", visible: true, locked: false }],
    tokens: [{ id: "p1", layerId: "players", x: 1, y: 1 }],
    arrows: [],
    zones: [],
    equipment: [],
    notes: [],
    frames: [],
    swim: null,
    sequence: null,
  };

  /** A tiny server: one authoritative doc, relays updates between connected clients. */
  function docServer() {
    const server = docFromJson(SHAPE, board);
    const srv = fakeServer();
    const live = new Set<SocketHandlers>();
    const handle = (i: number) => {
      const s = srv.sockets[i]!;
      for (const m of s.sent.splice(0) as { t: string; sv?: string; update?: string }[]) {
        if (m.t === "sync1") {
          s.h.onMessage({ t: "hello", self: `c${i}`, canEdit: true, colour: 0 });
          s.h.onMessage({
            t: "sync2",
            update: toBase64(Y.encodeStateAsUpdate(server, fromBase64(m.sv!))),
            sv: toBase64(Y.encodeStateVector(server)),
          });
          live.add(s.h);
        } else if (m.t === "sync2" || m.t === "update") {
          Y.applyUpdate(server, fromBase64(m.update!));
          for (const o of live) if (o !== s.h) o.onMessage({ t: "update", update: m.update });
        }
      }
    };
    const pump = async () => {
      for (let k = 0; k < 4; k++) {
        await vi.advanceTimersByTimeAsync(0);
        srv.sockets.forEach((s, i) => s.open && handle(i));
      }
    };
    return { server, srv, live, pump };
  }

  it("an update the server refuses is reported as a lost change (it also ends the connection)", async () => {
    const { srv, pump } = docServer();
    const a = new LiveDocSession(srv.opener, "/website/sync").start();
    await pump();
    expect(a.snapshot.lostChange).toBeNull();
    for (const code of ["too_large", "invalid", "rate_limited"] as const) {
      srv.sockets[0]!.h.onMessage({ t: "error", code });
      expect(a.snapshot.lostChange).toBe(code);
    }
    // Not a lost change: a refused document or a missing right.
    const b = new LiveDocSession(srv.opener, "/website/sync").start();
    await pump();
    srv.sockets[1]!.h.onMessage({ t: "error", code: "unavailable" });
    expect(b.snapshot.lostChange).toBeNull();
  });

  it("two clients converge; offline edits merge on reconnect without conflict (4.3, 4.6)", async () => {
    const { server, srv, live, pump } = docServer();
    const a = new LiveDocSession(srv.opener, "/studio/sync/brd_1").start();
    const b = new LiveDocSession(srv.opener, "/studio/sync/brd_2").start();
    await pump();
    expect(a.snapshot).toMatchObject({ status: "live", synced: true, canEdit: true });
    expect(readJson(a.doc, SHAPE)).toEqual(readJson(server, SHAPE));

    // a goes offline and edits; b edits online.
    const aSock = srv.sockets[0]!;
    live.delete(aSock.h);
    aSock.open = false;
    aSock.h.onClose({ final: false });
    expect(a.snapshot.status).toBe("reconnecting");
    const ja = readJson<typeof board>(a.doc, SHAPE);
    writeJson(a.doc, SHAPE, ja, {
      ...ja,
      tokens: [...ja.tokens, { id: "pa-1", layerId: "players", x: 5, y: 5 }],
    });
    const jb = readJson<typeof board>(b.doc, SHAPE);
    writeJson(b.doc, SHAPE, jb, { ...jb, formationId: "4-3-3" });
    await pump();

    await vi.advanceTimersByTimeAsync(1_000); // backoff
    await pump();
    expect(a.snapshot.status).toBe("live");
    const final = readJson(server, SHAPE);
    expect(readJson(a.doc, SHAPE)).toEqual(final);
    expect(readJson(b.doc, SHAPE)).toEqual(final);
    expect(final).toMatchObject({ formationId: "4-3-3" });
    expect((final as typeof board).tokens.map((t) => t.id)).toEqual(["p1", "pa-1"]);
  });

  it("tracks peers' cursors and drops them on peer_left; stops on not_found", async () => {
    const srv = fakeServer();
    const s = new LiveDocSession(srv.opener, "/studio/sync/brd_x").start();
    await vi.advanceTimersByTimeAsync(0);
    const h = srv.last.h;
    h.onMessage({ t: "hello", self: "me", canEdit: false, colour: 2 });
    h.onMessage({
      t: "aware",
      peer: { key: "k1", userId: "usr_k", name: "Khalid", colour: 3 },
      cursor: { x: 10, y: 20 },
      selection: ["p1"],
    });
    h.onMessage({
      t: "aware",
      peer: { key: "me", userId: "usr_me", name: "Me", colour: 2 },
      cursor: null,
      selection: [],
    });
    expect(s.snapshot.peers.map((p) => p.name)).toEqual(["Khalid"]);
    h.onMessage({ t: "peer_left", key: "k1" });
    expect(s.snapshot.peers).toEqual([]);
    s.setAwareness({ x: 1, y: 2 }, []);
    s.setAwareness({ x: 3, y: 4 }, ["p1"]);
    await vi.advanceTimersByTimeAsync(60);
    expect(srv.last.sent.filter((m) => (m as { t: string }).t === "aware")).toEqual([
      { t: "aware", cursor: { x: 3, y: 4 }, selection: ["p1"] },
    ]);
    h.onMessage({ t: "error", code: "not_found" });
    expect(s.snapshot.status).toBe("unavailable");
  });

  it("signed_out (ACA-2769) is final like a sign-out: unavailable, and no reconnect", async () => {
    const srv = fakeServer();
    const s = new LiveDocSession(srv.opener, "/studio/sync/brd_x").start();
    await vi.advanceTimersByTimeAsync(0);
    const h = srv.last.h;
    h.onMessage({ t: "hello", self: "me", canEdit: true, colour: 1 });
    h.onMessage({ t: "error", code: "signed_out" });
    expect(s.snapshot.status).toBe("unavailable");
    expect(s.snapshot.error).toBe("signed_out");
    // The server closes the socket after the frame: nothing opens again.
    h.onClose({ final: false });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(srv.sockets).toHaveLength(1);
    expect(s.snapshot.status).toBe("unavailable");
  });

  it("a plain close (the 30-minute lifetime) reconnects", async () => {
    const srv = fakeServer();
    const s = new LiveDocSession(srv.opener, "/studio/sync/brd_x").start();
    await vi.advanceTimersByTimeAsync(0);
    srv.last.h.onMessage({ t: "hello", self: "me", canEdit: true, colour: 1 });
    srv.last.h.onClose({ final: false });
    expect(s.snapshot.status).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(srv.sockets).toHaveLength(2);
  });

  it("shares the step and viewport to follow, keeps them with the pointer, and reads peers' views", async () => {
    const srv = fakeServer();
    const s = new LiveDocSession(srv.opener, "/studio/sync/brd_x").start();
    await vi.advanceTimersByTimeAsync(0);
    const h = srv.last.h;
    h.onMessage({ t: "hello", self: "me", canEdit: true, colour: 2 });
    const view = { step: 2, viewport: { x: 0, y: 0, w: 52.5, h: 68 } };
    h.onMessage({
      t: "aware",
      peer: { key: "k1", userId: "usr_k", name: "Sara", colour: 3 },
      cursor: null,
      selection: [],
      view,
    });
    expect(s.snapshot.peers[0]?.view).toEqual(view);
    s.setView(view);
    await vi.advanceTimersByTimeAsync(60);
    s.setAwareness({ x: 5, y: 6 }, ["p1"]);
    await vi.advanceTimersByTimeAsync(60);
    const sent = srv.last.sent.filter((m) => (m as { t: string }).t === "aware");
    expect(sent.at(-2)).toEqual({ t: "aware", cursor: null, selection: [], view });
    // Moving the pointer keeps the view; null stops sharing it.
    expect(sent.at(-1)).toEqual({ t: "aware", cursor: { x: 5, y: 6 }, selection: ["p1"], view });
    s.setView(null);
    await vi.advanceTimersByTimeAsync(60);
    expect(srv.last.sent.at(-1)).toEqual({ t: "aware", cursor: { x: 5, y: 6 }, selection: ["p1"] });
  });
});
