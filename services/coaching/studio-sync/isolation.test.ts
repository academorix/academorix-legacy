import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import {
  BOARD_SHAPE,
  Y,
  docFromJson,
  fromBase64,
  readJson,
  toBase64,
  writeJson,
} from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { relayLog, relaySeq } from "./cache";
import { BoardHub, docKey, type BoardEvent, type DocOutFrame } from "./hub";

/*
 * Tenant isolation for Live Boards (spec 047 criterion 5.3), against the real cache.
 * studio-sync has no database: a document's rows live in studio (`studio.board_documents`,
 * RLS-checked in studio's own isolation test) and the tenant is always AuthData's. What this
 * service owns is the in-memory document map and the shared fan-out log, both keyed
 * `<tenant>/<boardId>`. Here two tenants use the SAME board id on the same instances, and
 * neither may see the other's edits, cursors or persisted state.
 */

const BOARD = "brd_01JISOLATEDBOARD";

const emptyBoard = {
  schemaVersion: 2,
  mode: "field",
  surfaceId: "football-11",
  formation: null as null | { name: string },
  layers: [{ id: "players", name: "Players", visible: true, locked: false }],
  tokens: [] as unknown[],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
};
type BoardJson = typeof emptyBoard;

/** A studio stand-in that, like the real endpoints, answers for the tenant on the call. */
function studioStore() {
  const docs = new Map<string, Uint8Array>();
  const saves = new Map<string, number>();
  let tenant = "";
  const seed = () => Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, emptyBoard));
  return {
    as: (t: string) => (tenant = t),
    saves: (t: string) => saves.get(t) ?? 0,
    json: (t: string) => {
      const d = new Y.Doc();
      Y.applyUpdate(d, docs.get(t) ?? seed());
      return readJson<BoardJson>(d, BOARD_SHAPE);
    },
    impl: {
      load: async (id: string) => {
        if (id !== BOARD) throw Object.assign(new Error("nf"), { code: "not_found" });
        if (!docs.has(tenant)) docs.set(tenant, seed());
        return { state: toBase64(docs.get(tenant)!), canEdit: true };
      },
      save: async (_id: string, s: string) => {
        docs.set(tenant, Y.mergeUpdates([docs.get(tenant) ?? seed(), fromBase64(s)]));
        saves.set(tenant, (saves.get(tenant) ?? 0) + 1);
      },
    },
  };
}

function instance(st: ReturnType<typeof studioStore>) {
  const outbox: RelayMessage[] = [];
  const ref: { hub?: BoardHub } = {};
  const relay = new RoomRelay<BoardEvent>(
    { seq: relaySeq, log: relayLog },
    async (m) => void outbox.push(m),
    (room, seq, ev) => ref.hub!.deliver(room, seq, ev),
    Date.now,
    false,
  );
  const hub = (ref.hub = new BoardHub(relay, st.impl));
  return { hub, relay, outbox };
}
type Inst = ReturnType<typeof instance>;

async function fanout(...insts: Inst[]) {
  for (const i of insts) for (const m of i.outbox.splice(0)) await i.relay.materialize(m);
  for (const i of insts) await i.relay.tick();
}

function client(tenantId: string, userId: string) {
  const frames: DocOutFrame[] = [];
  const doc = new Y.Doc();
  const conn = {
    key: randomUUID(),
    tenantId,
    userId,
    name: userId,
    send: (m: DocOutFrame) => {
      frames.push(m);
      if ((m.t === "update" || m.t === "sync2") && m.update)
        Y.applyUpdate(doc, fromBase64(m.update), "remote");
    },
  };
  return { conn, frames, doc };
}

const edit = (doc: Y.Doc, f: (b: BoardJson) => BoardJson): string => {
  const sv = Y.encodeStateVector(doc);
  const j = readJson<BoardJson>(doc, BOARD_SHAPE);
  writeJson(doc, BOARD_SHAPE, j, f(j));
  return toBase64(Y.encodeStateAsUpdate(doc, sv));
};

const tenant = () => `ten_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
const sync = (
  st: ReturnType<typeof studioStore>,
  t: string,
  i: Inst,
  c: ReturnType<typeof client>,
) => {
  st.as(t);
  return i.hub.handle(c.conn, BOARD, { t: "sync1", sv: toBase64(Y.encodeStateVector(c.doc)) });
};

describe("studio-sync isolation", () => {
  it("the same board id in two tenants is two documents, on one instance and across instances", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const st = studioStore();
    const A = instance(st);
    const B = instance(st);
    const a1 = client(T1, "usr_a1"); // tenant 1 on instance A
    const a2 = client(T2, "usr_a2"); // tenant 2 on instance A
    const b2 = client(T2, "usr_b2"); // tenant 2 on instance B
    const b1 = client(T1, "usr_b1"); // tenant 1 on instance B

    st.as(T1);
    expect(await A.hub.open(a1.conn, BOARD)).toBe(true);
    st.as(T2);
    expect(await A.hub.open(a2.conn, BOARD)).toBe(true);
    expect(await B.hub.open(b2.conn, BOARD)).toBe(true);
    st.as(T1);
    expect(await B.hub.open(b1.conn, BOARD)).toBe(true);
    expect(A.hub.openDocs().sort()).toEqual([docKey(T1, BOARD), docKey(T2, BOARD)].sort());
    expect(docKey(T1, BOARD)).not.toBe(docKey(T2, BOARD));

    await sync(st, T1, A, a1);
    await sync(st, T2, A, a2);
    await sync(st, T2, B, b2);
    await sync(st, T1, B, b1);

    // Tenant 1 edits on instance A.
    st.as(T1);
    await A.hub.handle(a1.conn, BOARD, {
      t: "update",
      update: edit(a1.doc, (j) => ({ ...j, formation: { name: "tenant-1 shape" } })),
    });
    await A.hub.handle(a1.conn, BOARD, { t: "aware", cursor: { x: 1, y: 2 }, selection: ["t1"] });
    await fanout(A, B);

    // Its own tenant hears it on the other instance …
    expect(readJson<BoardJson>(b1.doc, BOARD_SHAPE).formation).toEqual({ name: "tenant-1 shape" });
    expect(b1.frames.some((f) => f.t === "aware")).toBe(true);
    // … tenant 2 hears nothing, on the same instance or the other.
    for (const other of [a2, b2]) {
      expect(readJson<BoardJson>(other.doc, BOARD_SHAPE).formation).toBeNull();
      expect(other.frames.filter((f) => f.t === "update" || f.t === "aware")).toEqual([]);
    }

    // Tenant 2 edits; tenant 1's documents stay as they were.
    st.as(T2);
    await B.hub.handle(b2.conn, BOARD, {
      t: "update",
      update: edit(b2.doc, (j) => ({ ...j, formation: { name: "tenant-2 shape" } })),
    });
    await fanout(A, B);
    expect(readJson<BoardJson>(a2.doc, BOARD_SHAPE).formation).toEqual({ name: "tenant-2 shape" });
    expect(readJson<BoardJson>(a1.doc, BOARD_SHAPE).formation).toEqual({ name: "tenant-1 shape" });
    expect(readJson<BoardJson>(b1.doc, BOARD_SHAPE).formation).toEqual({ name: "tenant-1 shape" });

    // The shared log is keyed by tenant: each room has its own sequence.
    expect(await A.relay.current(docKey(T1, BOARD))).toBeGreaterThan(0);
    expect(await A.relay.current(docKey(T2, BOARD))).toBeGreaterThan(0);
    expect(await A.relay.current(docKey(tenant(), BOARD))).toBe(0);

    // Persistence goes through the leaving Member's call: each tenant's store gets only its own.
    st.as(T1);
    await A.hub.close(a1.conn, BOARD);
    await B.hub.close(b1.conn, BOARD);
    st.as(T2);
    await A.hub.close(a2.conn, BOARD);
    await B.hub.close(b2.conn, BOARD);
    expect(st.json(T1).formation).toEqual({ name: "tenant-1 shape" });
    expect(st.json(T2).formation).toEqual({ name: "tenant-2 shape" });
    expect(A.hub.openDocs()).toEqual([]);
    expect(B.hub.openDocs()).toEqual([]);
  });

  it("a board the tenant cannot read is not_found and never creates a room", async () => {
    const T = tenant();
    const st = studioStore();
    const A = instance(st);
    const c = client(T, "usr_x");
    st.as(T);
    expect(await A.hub.open(c.conn, "brd_01JOTHERTENANT0")).toBe(false);
    expect(c.frames).toEqual([{ t: "error", code: "not_found" }]);
    expect(A.hub.openDocs()).toEqual([]);
    expect(A.relay.watched()).toEqual([]);
  });

  it("a connection cannot act on another tenant's open document by naming the same board", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const st = studioStore();
    const A = instance(st);
    const owner = client(T1, "usr_owner");
    st.as(T1);
    await A.hub.open(owner.conn, BOARD);

    // A tenant-2 connection that never opened the board: its frames find no document.
    const stranger = client(T2, "usr_stranger");
    st.as(T2);
    await A.hub.handle(stranger.conn, BOARD, {
      t: "update",
      update: edit(docFromJson(BOARD_SHAPE, emptyBoard), (j) => ({
        ...j,
        formation: { name: "injected" },
      })),
    });
    await A.hub.handle(stranger.conn, BOARD, { t: "aware", cursor: { x: 9, y: 9 }, selection: [] });
    await fanout(A);
    expect(stranger.frames).toEqual([]);
    expect(owner.frames.filter((f) => f.t === "update" || f.t === "aware")).toEqual([]);

    st.as(T1);
    await A.hub.close(owner.conn, BOARD);
    expect(st.json(T1).formation).toBeNull();
    expect(st.saves(T2)).toBe(0);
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
