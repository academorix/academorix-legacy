import { randomUUID } from "node:crypto";

import {
  BOARD_SHAPE,
  Y,
  docFromJson,
  fromBase64,
  parseDocClientMessage,
  readJson,
  toBase64,
  writeJson,
} from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { RoomRelay, type RelayMessage } from "#lib/realtime/relay";
import {
  ConnectionGuard,
  MAX_LIFETIME_MS,
  REVALIDATE_MS,
  serveGuarded,
  type ConnectionVerdict,
} from "../../../../../../platform/service-kit/realtime/sync-socket";
import { relayLog, relaySeq } from "../../../infra/cache";
import { BoardHub, type BoardEvent, type DocOutFrame } from "../services/hub.service";

/*
 * Spec 047 Phase 2 against the real cache: two hubs (two instances) on one board, a fake
 * studio store that merges like studio does. Covers convergence across instances (4.3),
 * persistence on the last leave (4.4), read-only viewers, the frame / document caps and the
 * rate limit, and cursors (4.1).
 */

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

function store(canEdit = (_user: string) => true) {
  let state = Y.encodeStateAsUpdate(docFromJson(BOARD_SHAPE, board));
  const saves: number[] = [];
  let current = "";
  return {
    as: (user: string) => (current = user),
    saves,
    get json() {
      const d = new Y.Doc();
      Y.applyUpdate(d, state);
      return readJson<typeof board>(d, BOARD_SHAPE);
    },
    impl: {
      load: async (id: string) => {
        if (id !== "brd_01JLIVEBOARD") throw Object.assign(new Error("nf"), { code: "not_found" });
        return { state: toBase64(state), canEdit: canEdit(current) };
      },
      save: async (_id: string, s: string) => {
        state = Y.mergeUpdates([state, fromBase64(s)]);
        saves.push(Date.now());
      },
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

const ID = "brd_01JLIVEBOARD";

/** A client: its own Y.Doc wired to a hub connection. */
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

describe("studio-sync hub", () => {
  it("two instances converge and the last leave persists (4.3, 4.4)", async () => {
    const T = `ten_${randomUUID().slice(0, 8)}`;
    const st = store();
    const A = instance(st);
    const B = instance(st);
    const a = client(T, "usr_a");
    const b = client(T, "usr_b");
    expect(await A.hub.open(a.conn, ID)).toBe(true);
    expect(await B.hub.open(b.conn, ID)).toBe(true);
    expect(a.frames[0]).toMatchObject({ t: "hello", canEdit: true });
    await A.hub.handle(a.conn, ID, { t: "sync1", sv: toBase64(Y.encodeStateVector(a.doc)) });
    await B.hub.handle(b.conn, ID, { t: "sync1", sv: toBase64(Y.encodeStateVector(b.doc)) });
    expect(readJson(a.doc, BOARD_SHAPE)).toEqual(readJson(b.doc, BOARD_SHAPE));

    await A.hub.handle(a.conn, ID, {
      t: "update",
      update: edit(a.doc, (j) => ({ ...j, tokens: [tok("pa-1")] })),
    });
    await B.hub.handle(b.conn, ID, {
      t: "update",
      update: edit(b.doc, (j) => ({ ...j, formationId: "4-4-2" as never })),
    });
    await fanout(A, B);
    expect(readJson(a.doc, BOARD_SHAPE)).toEqual(readJson(b.doc, BOARD_SHAPE));
    expect(readJson<typeof board>(a.doc, BOARD_SHAPE)).toMatchObject({
      formationId: "4-4-2",
      tokens: [{ id: "pa-1" }],
    });

    // Cursors reach the other instance, never echo to their sender.
    await A.hub.handle(a.conn, ID, { t: "aware", cursor: { x: 3, y: 4 }, selection: ["pa-1"] });
    await fanout(A, B);
    expect(b.frames.filter((f) => f.t === "aware")).toEqual([
      expect.objectContaining({
        peer: expect.objectContaining({ userId: "usr_a" }),
        cursor: { x: 3, y: 4 },
      }),
    ]);
    expect(a.frames.filter((f) => f.t === "aware")).toEqual([]);

    await A.hub.close(a.conn, ID);
    await B.hub.close(b.conn, ID);
    expect(st.saves.length).toBeGreaterThanOrEqual(2);
    expect(st.json).toMatchObject({ formationId: "4-4-2", tokens: [{ id: "pa-1" }] });
    expect(A.hub.openDocs()).toEqual([]);
  });

  it("not_found boards, read-only viewers, caps and the rate limit", async () => {
    const T = `ten_${randomUUID().slice(0, 8)}`;
    const st = store((u) => u !== "usr_viewer");
    const A = instance(st);
    const nf = client(T, "usr_x");
    expect(await A.hub.open(nf.conn, "brd_01JSOMEONEELS")).toBe(false);
    expect(nf.frames).toEqual([{ t: "error", code: "not_found" }]);

    st.as("usr_viewer");
    const v = client(T, "usr_viewer");
    await A.hub.open(v.conn, ID);
    expect(v.frames[0]).toMatchObject({ t: "hello", canEdit: false });
    await A.hub.handle(v.conn, ID, {
      t: "update",
      update: edit(v.doc, (j) => ({ ...j, tokens: [tok("pv")] })),
    });
    expect(v.frames.at(-1)).toEqual({ t: "error", code: "read_only" });

    st.as("usr_e");
    const e = client(T, "usr_e");
    await A.hub.open(e.conn, ID);
    await A.hub.handle(e.conn, ID, { t: "update", update: toBase64(new Uint8Array(70 * 1024)) });
    expect(e.frames.at(-1)).toEqual({ t: "error", code: "too_large" });
    await A.hub.handle(e.conn, ID, { t: "update", update: "/////w==" });
    expect(e.frames.at(-1)).toEqual({ t: "error", code: "invalid" });
    const codes: string[] = [];
    for (let i = 0; i < 70; i++) {
      await A.hub.handle(e.conn, ID, {
        t: "update",
        update: edit(e.doc, (j) => ({ ...j, formationId: `f${i}` as never })),
      });
      const last = e.frames.at(-1)!;
      if (last.t === "error") codes.push(last.code!);
    }
    expect(codes).toContain("rate_limited");
    await A.hub.close(v.conn, ID);
    await A.hub.close(e.conn, ID);
  });
});

/*
 * ACA-2769: the socket's credential, judged after the handshake, through the same guard the
 * stream handler runs (lib/realtime/sync-socket.ts `serveGuarded`). identity is faked here, per
 * trigger: platform/identity/connection-live.test.ts proves each trigger (account deletion, key
 * revocation, sign-out, member removal) turns identity's answer to `revoked` against the real
 * database. Studio keeps admitting the Member, so only the guard can stop the writes.
 */
describe("studio-sync: the socket's credential (ACA-2769)", () => {
  type Frame = { t: string; update?: string; sv?: string };

  /** A client's inbound frames, pushed one at a time; ends when the socket closes. */
  function inbound() {
    const queue: Frame[] = [];
    const waiting: ((r: IteratorResult<Frame>) => void)[] = [];
    let ended = false;
    const flush = () => {
      // Answer each waiting read with a frame, or with the end once the socket ended.
      for (let w = waiting.shift(); w; w = waiting.shift()) {
        if (queue.length) w({ done: false, value: queue.shift()! });
        else if (ended) w({ done: true, value: undefined });
        else {
          waiting.unshift(w);
          return;
        }
      }
    };
    return {
      frames: {
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise<IteratorResult<Frame>>((r) => {
              waiting.push(r);
              flush();
            }),
        }),
      },
      push: (f: Frame) => {
        queue.push(f);
        flush();
      },
      end: () => {
        ended = true;
        flush();
      },
    };
  }

  const tokenIds = (doc: Y.Doc) =>
    (readJson<typeof board>(doc, BOARD_SHAPE).tokens as { id: string }[]).map((t) => t.id);

  async function open(lifetimeMs?: number) {
    const T = `ten_${randomUUID().slice(0, 8)}`;
    const st = store();
    const A = instance(st);
    const coach = client(T, "usr_coach");
    const watcher = client(T, "usr_watch");
    for (const c of [coach, watcher]) {
      expect(await A.hub.open(c.conn, ID)).toBe(true);
      await A.hub.handle(c.conn, ID, { t: "sync1", sv: toBase64(Y.encodeStateVector(c.doc)) });
    }
    const clock = { now: Date.now() };
    let verdict: ConnectionVerdict = "live";
    let asked = 0;
    const guard = new ConnectionGuard(
      async () => {
        asked++;
        return verdict;
      },
      () => clock.now,
    );
    const io = inbound();
    let closed = false;
    let handled = 0;
    const run = serveGuarded(
      {
        frames: io.frames,
        refuse: (code) => coach.conn.send({ t: "error", code }),
        close: () => {
          closed = true;
          io.end();
        },
      },
      guard,
      async (frame) => {
        const m = parseDocClientMessage(frame);
        if (m) await A.hub.handle(coach.conn, ID, m);
        await fanout(A);
        handled++;
      },
      // The quiet check runs on real timers; the window here is moved by the test's clock.
      { quietCheckMs: MAX_LIFETIME_MS, ...(lifetimeMs ? { lifetimeMs } : {}) },
    );
    return {
      A,
      coach,
      watcher,
      clock,
      io,
      run,
      closed: () => closed,
      revoke: () => (verdict = "revoked"),
      asked: () => asked,
      handled: () => handled,
    };
  }

  const tokenFrame = (doc: Y.Doc, id: string): Frame => ({
    t: "update",
    update: edit(doc, (j) => ({ ...j, tokens: [...j.tokens, tok(id)] })),
  });

  it.each(["account deletion", "key revocation", "sign-out", "member removal"])(
    "%s: the next write after ≤ 60 s is refused and the socket closes with signed_out",
    async () => {
      const s = await open();
      s.io.push(tokenFrame(s.coach.doc, "before"));
      await vi.waitFor(() => expect(s.handled()).toBe(1));
      expect(tokenIds(s.watcher.doc)).toContain("before");

      // The trigger: identity answers `revoked` from now on; the cached answer lasts ≤ 60 s.
      s.revoke();
      s.clock.now += REVALIDATE_MS;
      s.io.push(tokenFrame(s.coach.doc, "after"));
      expect(await s.run).toBe("signed_out");
      expect(s.handled()).toBe(1);
      expect(s.coach.frames.at(-1)).toEqual({ t: "error", code: "signed_out" });
      expect(s.closed()).toBe(true);
      await fanout(s.A);
      expect(tokenIds(s.watcher.doc)).not.toContain("after");
      await s.A.hub.close(s.coach.conn, ID);
      await s.A.hub.close(s.watcher.conn, ID);
    },
  );

  it("a valid Member's writes keep working across the cache window", async () => {
    const s = await open();
    for (let n = 1; n <= 4; n++) {
      s.io.push(tokenFrame(s.coach.doc, `t${n}`));
      await vi.waitFor(() => expect(s.handled()).toBe(n));
      s.clock.now += 45_000;
    }
    expect(tokenIds(s.watcher.doc)).toEqual(expect.arrayContaining(["t1", "t2", "t3", "t4"]));
    expect(s.asked()).toBeGreaterThanOrEqual(2);
    expect(s.coach.frames.some((f) => f.t === "error")).toBe(false);
    s.io.end();
    expect(await s.run).toBe("closed");
    await s.A.hub.close(s.coach.conn, ID);
    await s.A.hub.close(s.watcher.conn, ID);
  });

  it("closes at its lifetime with no error frame", async () => {
    const s = await open(30);
    expect(await s.run).toBe("lifetime");
    expect(s.closed()).toBe(true);
    expect(s.coach.frames.some((f) => f.t === "error")).toBe(false);
    await s.A.hub.close(s.coach.conn, ID);
    await s.A.hub.close(s.watcher.conn, ID);
  });
});
