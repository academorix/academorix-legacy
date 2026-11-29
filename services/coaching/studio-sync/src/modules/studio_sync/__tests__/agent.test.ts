import { randomUUID } from "node:crypto";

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

import { RoomRelay, type RelayMessage } from "../../../../../../lib/realtime/relay";
import { relayLog, relaySeq } from "../../../infra/cache";
import { BoardHub, type BoardEvent, type DocOutFrame } from "../services/hub";

/*
 * Academorix AI on a Live Board (ADR 0039), the sync side: relayed `update` frames carry `from`
 * (the sender's peer key) on every instance, and an editor's `aware` frame may carry an `ai`
 * part — relayed to the others under the same rate limit, dropped for viewers and while
 * `ai.studio.liveParticipant` is off, and never persisted.
 */

const ID = "brd_01JAGENTSYNC";
const board = {
  schemaVersion: 1,
  mode: "field",
  surfaceId: "football-11",
  formationId: null,
  layers: [{ id: "players", name: "Players", visible: true, locked: false }],
  tokens: [],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
};

function store(opts: { aiAllowed?: boolean; viewer?: string } = {}) {
  let state = Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, board));
  const saved: string[] = [];
  let current = "";
  return {
    as: (user: string) => (current = user),
    saved,
    impl: {
      load: async () => ({ state: toBase64(state), canEdit: current !== opts.viewer }),
      save: async (_id: string, s: string) => {
        state = Y.mergeUpdates([state, fromBase64(s)]);
        saved.push(s);
      },
      aiAllowed: async () => opts.aiAllowed ?? true,
    },
  };
}

function instance(st: ReturnType<typeof store>) {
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

const edit = (doc: Y.Doc, f: (b: typeof board) => typeof board): string => {
  const sv = Y.encodeStateVector(doc);
  const j = readJson<typeof board>(doc, BOARD_SHAPE);
  writeJson(doc, BOARD_SHAPE, j, f(j));
  return toBase64(Y.encodeStateAsUpdate(doc, sv));
};
const tok = (id: string) => ({ id, layerId: "players", x: 1, y: 1 }) as never;
const sync = (i: Inst, c: ReturnType<typeof client>) =>
  i.hub.handle(c.conn, ID, { t: "sync1", sv: toBase64(Y.encodeStateVector(c.doc)) });

describe("studio-sync: from + ai (ADR 0039)", () => {
  it("relayed updates carry the sender's peer key on both instances", async () => {
    const T = `ten_${randomUUID().slice(0, 8)}`;
    const st = store();
    const A = instance(st);
    const B = instance(st);
    const a = client(T, "usr_a");
    const b = client(T, "usr_b");
    const c = client(T, "usr_c");
    await A.hub.open(a.conn, ID);
    await A.hub.open(c.conn, ID);
    await B.hub.open(b.conn, ID);
    for (const [i, x] of [
      [A, a],
      [A, c],
      [B, b],
    ] as const)
      await sync(i, x);

    await A.hub.handle(a.conn, ID, {
      t: "update",
      update: edit(a.doc, (j) => ({ ...j, tokens: [tok("p1")] })),
    });
    await fanout(A, B);
    for (const other of [b, c])
      expect(other.frames.filter((f) => f.t === "update")).toEqual([
        expect.objectContaining({ from: a.conn.key }),
      ]);
    expect(a.frames.filter((f) => f.t === "update")).toEqual([]);
    for (const x of [a, b, c]) await (x === b ? B : A).hub.close(x.conn, ID);
  });

  it("an editor's ai part is relayed, rate limited like awareness, and never persisted", async () => {
    const T = `ten_${randomUUID().slice(0, 8)}`;
    const st = store();
    const A = instance(st);
    const B = instance(st);
    const a = client(T, "usr_a");
    const b = client(T, "usr_b");
    await A.hub.open(a.conn, ID);
    await B.hub.open(b.conn, ID);
    await sync(A, a);
    await sync(B, b);
    const before = readJson(a.doc, BOARD_SHAPE);

    const ai = { cursor: { x: 52.5, y: 34 }, drafting: ["p1", "p2"] };
    for (let i = 0; i < 40; i++)
      await A.hub.handle(a.conn, ID, { t: "aware", cursor: null, selection: [], ai });
    await fanout(A, B);
    const got = b.frames.filter((f) => f.t === "aware");
    expect(got.length).toBeGreaterThan(0);
    expect(got.length).toBeLessThanOrEqual(30);
    expect(got[0]).toMatchObject({ peer: { userId: "usr_a" }, ai });

    // A late joiner gets the AI cursor replayed with the person's.
    const late = client(T, "usr_late");
    await B.hub.open(late.conn, ID);
    await sync(B, late);
    expect(late.frames.find((f) => f.t === "aware")).toMatchObject({ ai });

    // Make the board dirty and close: what is persisted is the document only.
    await A.hub.handle(a.conn, ID, {
      t: "update",
      update: edit(a.doc, (j) => ({ ...j, formationId: "433" as never })),
    });
    await A.hub.close(a.conn, ID);
    await B.hub.close(b.conn, ID);
    await B.hub.close(late.conn, ID);
    expect(st.saved.length).toBeGreaterThan(0);
    for (const s of st.saved) {
      const d = new Y.Doc();
      Y.applyUpdate(d, fromBase64(s));
      const j = readJson<Record<string, unknown>>(d, BOARD_SHAPE);
      expect(JSON.stringify(j)).not.toContain("drafting");
      expect(j).toEqual({ ...before, formationId: "433" });
    }
  });

  it("flag off or a viewer: the ai part is dropped, the cursor still travels", async () => {
    const T = `ten_${randomUUID().slice(0, 8)}`;
    for (const st of [store({ aiAllowed: false }), store({ viewer: "usr_v" })]) {
      const A = instance(st);
      st.as("usr_v");
      const v = client(T, "usr_v");
      st.as("usr_o");
      const o = client(T, "usr_o");
      st.as("usr_v");
      await A.hub.open(v.conn, ID);
      st.as("usr_o");
      await A.hub.open(o.conn, ID);
      await A.hub.handle(v.conn, ID, {
        t: "aware",
        cursor: { x: 1, y: 2 },
        selection: [],
        ai: { cursor: { x: 9, y: 9 }, drafting: ["p1"] },
      });
      await fanout(A);
      const got = o.frames.filter((f) => f.t === "aware");
      expect(got).toHaveLength(1);
      expect(got[0]!.cursor).toEqual({ x: 1, y: 2 });
      expect(got[0]!.ai).toBeUndefined();
      await A.hub.close(v.conn, ID);
      await A.hub.close(o.conn, ID);
    }
  });
});
