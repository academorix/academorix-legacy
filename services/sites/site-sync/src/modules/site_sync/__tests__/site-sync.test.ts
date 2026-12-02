import { randomUUID } from "node:crypto";

import {
  HEARTBEAT_MS,
  Y,
  fromBase64,
  parseDocClientMessage,
  readSite,
  siteDocFrom,
  toBase64,
  writeSite,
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
import {
  LIVE_MARK_MS,
  MAX_CONNS_PER_USER,
  MAX_EDITORS,
  PERSIST_EVERY_MS,
  READMIT_MS,
  SiteHub,
  type SiteEvent,
  type SiteOutFrame,
  type SiteSave,
} from "../services/hub.service";

/*
 * The website's shared live draft (plan sites-builder-2026-11-12 §18) against the real cache: two
 * hubs (two instances), a fake marketing that admits per member and flag, and merges like the
 * real one (`marketing/site-live.test.ts` covers marketing's side: the checks, the optimistic
 * version, the fold). Covers convergence across instances, snapshots reported to every member,
 * tenant isolation, refusal without `site.content.edit` or with the flag off (at open and at
 * re-admission), section-level selection only, and the frame / rate caps.
 */

interface Site {
  schema: 2;
  defaultLocale: string;
  locales: string[];
  design: { preset: string; mode: string };
  announcement: null;
  header: { links: unknown[]; button: null };
  footer: { links: unknown[] };
  seo: Record<string, unknown>;
  pages: {
    id: string;
    path: string;
    title: Record<string, string>;
    sections: { id: string; kind: string; body?: Record<string, string> }[];
  }[];
}

const site = (words: string): Site => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "clean", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  seo: {},
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [{ id: "hero", kind: "hero", body: { en: words } }],
    },
  ],
});

const nf = () => Object.assign(new Error("not found"), { code: "not_found" });

/** Marketing, faked: who is admitted, the stored state per academy, and the snapshot answers. */
function marketing() {
  const states = new Map<string, Uint8Array>();
  const versions = new Map<string, number>();
  const editors = new Set<string>();
  let flagOn = true;
  let readOnly = false;
  let who = { tenant: "", user: "" };
  let refuse: string | null = null;
  const saves: string[] = [];
  const admitted = () => flagOn && editors.has(`${who.tenant}/${who.user}`);
  const stateOf = (t: string) => {
    if (!states.has(t)) {
      states.set(t, Y.encodeStateAsUpdate(siteDocFrom(site(`Welcome to ${t}`))));
      versions.set(t, 1);
    }
    return states.get(t)!;
  };
  return {
    /** The member whose request runs next (the real AuthData rides along). */
    as: (tenant: string, user: string) => (who = { tenant, user }),
    allow: (tenant: string, user: string) => editors.add(`${tenant}/${user}`),
    flag: (on: boolean) => (flagOn = on),
    /** The academy's status now (read fresh by marketing on every load and re-admission). */
    readOnly: (on: boolean) => (readOnly = on),
    revoke: (tenant: string, user: string) => editors.delete(`${tenant}/${user}`),
    refuseNext: (problem: string) => (refuse = problem),
    saves,
    json(tenant: string): Site {
      const d = new Y.Doc();
      Y.applyUpdate(d, stateOf(tenant));
      return readSite<Site>(d);
    },
    impl: {
      load: async () => {
        if (!admitted()) throw nf();
        const s = stateOf(who.tenant);
        return {
          state: toBase64(s),
          version: versions.get(who.tenant)!,
          sv: toBase64(Y.encodeStateVectorFromUpdate(s)),
          readOnly,
        };
      },
      save: async (state: string): Promise<SiteSave> => {
        if (!admitted()) throw nf();
        const t = who.tenant;
        const incoming = fromBase64(state);
        const merged = Y.mergeUpdates([stateOf(t), incoming]);
        states.set(t, merged);
        saves.push(t);
        const sv = toBase64(Y.encodeStateVectorFromUpdate(merged));
        // As marketing answers: nothing back when the stored state holds nothing the sender lacks.
        const mine = new Y.Doc();
        const all = new Y.Doc();
        Y.applyUpdate(mine, incoming);
        Y.applyUpdate(all, merged);
        const lack = toBase64(
          Y.equalSnapshots(Y.snapshot(mine), Y.snapshot(all))
            ? Y.encodeStateAsUpdate(new Y.Doc())
            : Y.diffUpdate(merged, Y.encodeStateVectorFromUpdate(incoming)),
        );
        if (refuse) {
          const problem = { code: "invalid_argument", message: refuse };
          refuse = null;
          return { version: versions.get(t)!, saved: false, current: false, problem, sv, lack };
        }
        versions.set(t, versions.get(t)! + 1);
        return { version: versions.get(t)!, saved: true, current: true, problem: null, sv, lack };
      },
      access: async () => ({ readable: admitted(), readOnly }),
    },
  };
}
type Marketing = ReturnType<typeof marketing>;

function instance(mk: Marketing, clock: { now: number }) {
  const outbox: RelayMessage[] = [];
  const ref: { hub?: SiteHub } = {};
  const relay = new RoomRelay<SiteEvent>(
    { seq: relaySeq, log: relayLog },
    async (m) => void outbox.push(m),
    (room, seq, ev) => ref.hub!.deliver(room, seq, ev),
    Date.now,
    false,
  );
  const marks = new Set<string>();
  const hub = (ref.hub = new SiteHub(
    relay,
    mk.impl,
    { held: async (t) => marks.has(t), mark: async (t) => void marks.add(t) },
    () => clock.now,
  ));
  return { hub, relay, outbox };
}
type Inst = ReturnType<typeof instance>;

async function fanout(...insts: Inst[]) {
  for (const i of insts) for (const m of i.outbox.splice(0)) await i.relay.materialize(m);
  for (const i of insts) await i.relay.tick();
}

/** A member's editor: its own Y.Doc wired to a hub connection. */
function member(mk: Marketing, tenantId: string, userId: string) {
  const frames: SiteOutFrame[] = [];
  const doc = new Y.Doc();
  let closed = false;
  const conn = {
    key: randomUUID(),
    tenantId,
    userId,
    name: userId,
    send: (m: SiteOutFrame) => {
      frames.push(m);
      if ((m.t === "update" || m.t === "sync2") && m.update)
        Y.applyUpdate(doc, fromBase64(m.update), "remote");
    },
    close: () => void (closed = true),
  };
  const as = () => mk.as(tenantId, userId);
  return {
    conn,
    frames,
    doc,
    as,
    get closed() {
      return closed;
    },
  };
}
type Member = ReturnType<typeof member>;

const join = async (i: Inst, m: Member) => {
  m.as();
  const ok = await i.hub.open(m.conn);
  if (ok) await i.hub.handle(m.conn, { t: "sync1", sv: toBase64(Y.encodeStateVector(m.doc)) });
  return ok;
};

const send = async (i: Inst, m: Member, f: (s: Site) => Site) => {
  const sv = Y.encodeStateVector(m.doc);
  const now = readSite<Site>(m.doc);
  writeSite(m.doc, now, f(structuredClone(now)), "local");
  m.as();
  await i.hub.handle(m.conn, { t: "update", update: toBase64(Y.encodeStateAsUpdate(m.doc, sv)) });
};

const addSection = (id: string, words: string) => (s: Site) => ({
  ...s,
  pages: s.pages.map((p) => ({
    ...p,
    sections: [...p.sections, { id, kind: "text", body: { en: words } }],
  })),
});

const heartbeat = async (i: Inst, m: Member) => {
  m.as();
  await i.hub.handle(m.conn, { t: "heartbeat" });
};

const leave = async (i: Inst, m: Member) => {
  m.as();
  await i.hub.close(m.conn);
};

const tenant = () => `ten_${randomUUID().slice(0, 8)}`;

describe("site-sync hub", () => {
  it("two instances converge, and a snapshot reaches every member as `saved` (§18.4)", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 1_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const B = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    expect(await join(A, sara)).toBe(true);
    expect(await join(B, nour)).toBe(true);
    expect(sara.frames[0]).toMatchObject({ t: "hello", canEdit: true });
    expect(sara.frames[1]).toMatchObject({ t: "saved", version: 1 });
    expect(readSite(sara.doc)).toEqual(readSite(nour.doc));

    await send(A, sara, addSection("from-sara", "Sara's words"));
    await send(B, nour, addSection("from-nour", "Nour's words"));
    await fanout(A, B);
    expect(readSite(sara.doc)).toEqual(readSite(nour.doc));
    const ids = readSite<Site>(sara.doc).pages[0]!.sections.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["hero", "from-sara", "from-nour"]));

    // Not yet due: nothing persisted. Due: each instance persists its own member's edit.
    await heartbeat(A, sara);
    expect(mk.saves).toEqual([]);
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    await heartbeat(B, nour);
    await fanout(A, B);
    expect(mk.saves).toHaveLength(2);
    const saved = (m: Member) => m.frames.filter((f) => f.t === "saved").map((f) => f.version);
    expect(saved(sara)).toEqual(expect.arrayContaining([2, 3]));
    expect(saved(nour)).toEqual(expect.arrayContaining([2, 3]));
    expect(
      mk
        .json(T)
        .pages[0]!.sections.map((s) => s.id)
        .sort(),
    ).toEqual(["from-nour", "from-sara", "hero"]);

    await leave(A, sara);
    await leave(B, nour);
    expect(A.hub.openDocs()).toEqual([]);
    expect(B.hub.openDocs()).toEqual([]);
  });

  it("the last leave persists what is waiting", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 2_000_000 };
    mk.allow(T, "usr_sara");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara);
    await send(A, sara, addSection("late", "Typed just before leaving"));
    expect(mk.saves).toEqual([]);
    await leave(A, sara);
    expect(mk.saves).toEqual([T]);
    expect(mk.json(T).pages[0]!.sections.map((s) => s.id)).toContain("late");
  });

  it("tenant isolation: two academies on one instance never see each other's draft", async () => {
    const T1 = tenant();
    const T2 = tenant();
    const mk = marketing();
    const clock = { now: 3_000_000 };
    mk.allow(T1, "usr_a");
    mk.allow(T2, "usr_b");
    const A = instance(mk, clock);
    const a = member(mk, T1, "usr_a");
    const b = member(mk, T2, "usr_b");
    await join(A, a);
    await join(A, b);
    expect(A.hub.openDocs().sort()).toEqual([T1, T2].sort());
    await send(A, a, addSection("secret", "T1 only"));
    await fanout(A);
    expect(b.frames.filter((f) => f.t === "update")).toEqual([]);
    expect(JSON.stringify(readSite(b.doc))).not.toContain("T1 only");
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, a);
    expect(JSON.stringify(mk.json(T2))).not.toContain("T1 only");
    expect(JSON.stringify(mk.json(T1))).toContain("T1 only");
    // A member of T2 is not admitted to T1's draft: the tenant is the connection's, never a frame's.
    const intruder = member(mk, T1, "usr_b");
    expect(await join(A, intruder)).toBe(false);
    expect(intruder.frames).toEqual([{ t: "error", code: "not_found" }]);
    await leave(A, a);
    await leave(A, b);
  });

  it("a member without site.content.edit is refused at open", async () => {
    const T = tenant();
    const mk = marketing();
    const A = instance(mk, { now: 4_000_000 });
    const coach = member(mk, T, "usr_coach");
    expect(await join(A, coach)).toBe(false);
    expect(coach.frames).toEqual([{ t: "error", code: "not_found" }]);
    expect(A.hub.openDocs()).toEqual([]);
  });

  it("flag off: refused at open, and a member is dropped at the next re-admission", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 5_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara);
    mk.flag(false);
    const nour = member(mk, T, "usr_nour");
    expect(await join(A, nour)).toBe(false);
    expect(nour.frames).toEqual([{ t: "error", code: "not_found" }]);
    // Within the minute the admission holds; after it, the member is asked again and dropped.
    clock.now += READMIT_MS - 1;
    await heartbeat(A, sara);
    expect(sara.closed).toBe(false);
    clock.now += 1;
    await heartbeat(A, sara);
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "not_found" });
    expect(sara.closed).toBe(true);
    await leave(A, sara);
    expect(A.hub.openDocs()).toEqual([]);
  });

  it("a refused snapshot reaches every member as `refused`; the next edit tries again", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 6_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(A, nour);
    await send(A, sara, addSection("bad", "x"));
    mk.refuseNext("document: larger than 256 KB");
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    await fanout(A);
    for (const m of [sara, nour])
      expect(m.frames.filter((f) => f.t === "refused")).toEqual([
        { t: "refused", code: "invalid_argument", problem: "document: larger than 256 KB" },
      ]);
    // No loop: nothing is retried until someone edits again.
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    expect(mk.saves).toHaveLength(1);
    await send(A, sara, (s) => s);
    await send(A, sara, addSection("fixed", "y"));
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    await fanout(A);
    expect(sara.frames.at(-1)).toMatchObject({ t: "saved" });
    await leave(A, sara);
    await leave(A, nour);
  });

  it("selection is section level only: an id the draft has, never a cursor", async () => {
    const T = tenant();
    const mk = marketing();
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, { now: 7_000_000 });
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(A, nour);
    sara.as();
    await A.hub.handle(sara.conn, {
      t: "aware",
      cursor: { x: 3, y: 4 },
      selection: ["Call Omar on 050 123 4567", "hero"],
    });
    await A.hub.handle(sara.conn, { t: "aware", cursor: null, selection: ["no-such-section"] });
    await fanout(A);
    expect(nour.frames.filter((f) => f.t === "aware")).toEqual([
      expect.objectContaining({ cursor: null, selection: ["hero"] }),
      expect.objectContaining({ cursor: null, selection: [] }),
    ]);
    expect(sara.frames.filter((f) => f.t === "aware")).toEqual([]);
    await leave(A, sara);
    await leave(A, nour);
  });

  it("frame and document caps, malformed updates and the rate limit", async () => {
    const T = tenant();
    const mk = marketing();
    mk.allow(T, "usr_e");
    const A = instance(mk, { now: 8_000_000 });
    const e = member(mk, T, "usr_e");
    await join(A, e);
    e.as();
    await A.hub.handle(e.conn, { t: "update", update: toBase64(new Uint8Array(70 * 1024)) });
    expect(e.frames.at(-1)).toEqual({ t: "error", code: "too_large" });
    // A refused update ends the connection: the client rejoins with a fresh copy.
    expect(e.closed).toBe(true);
    await A.hub.handle(e.conn, { t: "update", update: "/////w==" });
    expect(e.frames.at(-1)).toEqual({ t: "error", code: "invalid" });
    const codes: string[] = [];
    for (let i = 0; i < 70; i++) {
      await send(A, e, (s) => ({ ...s, design: { ...s.design, preset: `p${i}` } }));
      const last = e.frames.at(-1)!;
      if (last.t === "error") codes.push(last.code!);
    }
    expect(codes).toContain("rate_limited");
    await leave(A, e);
  });

  it("a refused update closes the connection, and a rate-limited one is not applied", async () => {
    const T = tenant();
    const mk = marketing();
    mk.allow(T, "usr_e");
    mk.allow(T, "usr_f");
    const A = instance(mk, { now: 8_500_000 });
    const e = member(mk, T, "usr_e");
    const f = member(mk, T, "usr_f");
    await join(A, e);
    await join(A, f);
    for (const code of ["too_large", "invalid"] as const) {
      const x = member(mk, T, "usr_e");
      await join(A, x);
      x.as();
      await A.hub.handle(x.conn, {
        t: "update",
        update: code === "too_large" ? toBase64(new Uint8Array(70 * 1024)) : "/////w==",
      });
      expect(x.frames.at(-1)).toEqual({ t: "error", code });
      expect(x.closed).toBe(true);
      await leave(A, x);
    }
    // sync1 is rate-limited like an update (a join is one sync1).
    const g = member(mk, T, "usr_e");
    await join(A, g);
    g.as();
    for (let i = 0; i < 70; i++)
      await A.hub.handle(g.conn, { t: "sync1", sv: toBase64(Y.encodeStateVector(g.doc)) });
    expect(g.frames.some((x) => x.t === "error" && x.code === "rate_limited")).toBe(true);
    expect(g.closed).toBe(true);
    expect(f.frames.filter((x) => x.t === "update")).toEqual([]);
    await leave(A, e);
    await leave(A, f);
    await leave(A, g);
  });
});

describe("site-sync hub, access that goes away (finding: re-admission on every frame)", () => {
  it("a client that never sends a heartbeat is dropped on its next frame, and its update is not applied", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 9_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(A, nour);
    mk.revoke(T, "usr_sara");
    // Inside the minute the admission holds; after it, any frame asks again.
    clock.now += READMIT_MS;
    await send(A, sara, addSection("sneaky", "Typed after losing access"));
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "not_found" });
    expect(sara.closed).toBe(true);
    expect(nour.frames.filter((f) => f.t === "update")).toEqual([]);
    // Not applied, and the connection is gone from the hub: more frames do nothing.
    await send(A, sara, addSection("again", "Still typing"));
    expect(nour.frames.filter((f) => f.t === "update")).toEqual([]);
    expect(JSON.stringify(readSite(nour.doc))).not.toContain("sneaky");
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, nour);
    expect(mk.saves).toEqual([]);
    await leave(A, sara);
    await leave(A, nour);
  });

  it("a receive-only client is refused when an event is delivered after its admission lapsed", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 9_500_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(A, nour);
    mk.revoke(T, "usr_sara");
    clock.now += READMIT_MS + 2 * HEARTBEAT_MS + 1;
    await send(A, nour, addSection("later", "After sara lost access"));
    await fanout(A);
    expect(sara.frames.filter((f) => f.t === "update")).toEqual([]);
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "not_found" });
    expect(sara.closed).toBe(true);
    expect(nour.closed).toBe(false);
    // The others hear that she left; the room stays open for them.
    expect(A.hub.openDocs()).toEqual([T]);
    await leave(A, sara);
    await leave(A, nour);
  });

  it("the last member refused closes the room", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 9_700_000 };
    mk.allow(T, "usr_sara");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara);
    mk.revoke(T, "usr_sara");
    clock.now += READMIT_MS;
    await heartbeat(A, sara);
    expect(sara.closed).toBe(true);
    expect(A.hub.openDocs()).toEqual([]);
  });
});

describe("site-sync hub, relay, leaves and joins", () => {
  it("delivery resumes after the room's sequence restarted (its key expired)", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 10_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const B = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(B, nour);
    for (const w of ["one", "two", "three"]) {
      await send(B, nour, addSection(`s-${w}`, w));
      await fanout(A, B);
    }
    expect(JSON.stringify(readSite(sara.doc))).toContain("s-three");
    // The sequence key lapses; the next event is number 1 again.
    await relaySeq.delete({ room: T });
    await send(B, nour, addSection("after-restart", "Restarted"));
    await fanout(A, B);
    // A learns of it at its next live mark (or its own next publish).
    clock.now += LIVE_MARK_MS;
    await heartbeat(A, sara);
    await fanout(A, B);
    expect(JSON.stringify(readSite(sara.doc))).toContain("after-restart");
    // And an edit from the instance whose cursor was ahead is delivered to its own members.
    const omar = member(mk, T, "usr_nour");
    await join(B, omar);
    await send(A, sara, addSection("from-sara-2", "Sara again"));
    await fanout(A, B);
    expect(JSON.stringify(readSite(nour.doc))).toContain("from-sara-2");
    await leave(A, sara);
    await leave(B, nour);
    await leave(B, omar);
  });

  it("the last leave persists edits another instance relayed when that instance never did", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 11_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const B = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(B, nour);
    await send(B, nour, addSection("relayed", "Typed on the other instance"));
    await fanout(A, B);
    expect(mk.saves).toEqual([]);
    // Instance B is gone (never persists). Sara's copy is not dirty, but is ahead of the store.
    await leave(A, sara);
    expect(mk.saves).toEqual([T]);
    expect(
      mk
        .json(T)
        .pages[0]!.sections.map((s) => s.id)
        .sort(),
    ).toEqual(["hero", "relayed"]);
  });

  it("a member who joins after a refused snapshot is told it was refused, not just `saved`", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 12_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_omar");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara);
    await send(A, sara, addSection("bad", "x"));
    mk.refuseNext("document: larger than 256 KB");
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    await fanout(A);
    const omar = member(mk, T, "usr_omar");
    await join(A, omar);
    expect(omar.frames.map((f) => f.t)).toEqual(
      expect.arrayContaining(["hello", "saved", "refused"]),
    );
    expect(omar.frames.filter((f) => f.t === "refused")).toEqual([
      { t: "refused", code: "invalid_argument", problem: "document: larger than 256 KB" },
    ]);
    expect(omar.frames.findIndex((f) => f.t === "saved")).toBeLessThan(
      omar.frames.findIndex((f) => f.t === "refused"),
    );
    // A good snapshot clears it for later joiners too.
    await send(A, sara, addSection("good", "y"));
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    await fanout(A);
    const late = member(mk, T, "usr_omar");
    await join(A, late);
    expect(late.frames.some((f) => f.t === "refused")).toBe(false);
    await leave(A, sara);
    await leave(A, omar);
    await leave(A, late);
  });

  it("a join whose stored state brings nothing new tells no one (a bare delete set is not news)", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 13_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara);
    // Add then remove a section: the stored state now carries a delete set.
    await send(A, sara, addSection("gone", "Soon removed"));
    await send(A, sara, (s) => ({
      ...s,
      pages: s.pages.map((p) => ({ ...p, sections: p.sections.filter((x) => x.id !== "gone") })),
    }));
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, sara);
    await fanout(A);
    const nour = member(mk, T, "usr_nour");
    await join(A, nour);
    await fanout(A);
    expect(sara.frames.filter((f) => f.t === "update")).toEqual([]);
    await leave(A, sara);
    await leave(A, nour);
  });
});

describe("site-sync hub, read-only academy (M2)", () => {
  it("hello says canEdit false, and update and sync2 are refused with read_only and not applied", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 14_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    mk.readOnly(true);
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    await join(A, sara);
    await join(A, nour);
    expect(sara.frames[0]).toMatchObject({ t: "hello", canEdit: false });
    await send(A, sara, addSection("ro", "Typed while read-only"));
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "read_only" });
    expect(sara.closed).toBe(true);
    const sv = Y.encodeStateVector(sara.doc);
    sara.as();
    await A.hub.handle(sara.conn, {
      t: "sync2",
      update: toBase64(Y.encodeStateAsUpdate(sara.doc, sv)),
    });
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "read_only" });
    expect(nour.frames.filter((f) => f.t === "update")).toEqual([]);
    clock.now += PERSIST_EVERY_MS;
    await heartbeat(A, nour);
    expect(mk.saves).toEqual([]);
    await leave(A, sara);
    await leave(A, nour);
  });

  it("an academy that turns read-only mid-session stops writes at the next re-admission, no reconnect", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 14_500_000 };
    mk.allow(T, "usr_sara");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara);
    expect(sara.frames[0]).toMatchObject({ t: "hello", canEdit: true });
    await send(A, sara, addSection("before", "Allowed"));
    expect(sara.frames.some((f) => f.t === "error")).toBe(false);
    mk.readOnly(true);
    clock.now += READMIT_MS;
    await send(A, sara, addSection("after", "Refused"));
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "read_only" });
    // Lifted again (a plan chosen): the next connection edits, the status is read fresh.
    mk.readOnly(false);
    const again = member(mk, T, "usr_sara");
    await join(A, again);
    expect(again.frames[0]).toMatchObject({ t: "hello", canEdit: true });
    await leave(A, sara);
    await leave(A, again);
  });
});

describe("site-sync hub, limits (M3, L9, L11)", () => {
  it("sync1 has its own limiter: 2 per 10 s per connection, apart from the update limiter", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 15_000_000 };
    mk.allow(T, "usr_sara");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    await join(A, sara); // the join's sync1 is the first
    const sv = toBase64(Y.encodeStateVector(sara.doc));
    sara.as();
    await A.hub.handle(sara.conn, { t: "sync1", sv }); // the second
    expect(sara.frames.some((f) => f.t === "error")).toBe(false);
    await A.hub.handle(sara.conn, { t: "sync1", sv }); // the third in the window
    expect(sara.frames.at(-1)).toEqual({ t: "error", code: "rate_limited" });
    expect(sara.closed).toBe(true);
    // Updates were never spent by it: a fresh connection edits at once, and sync1 recovers
    // after the window.
    const b = member(mk, T, "usr_sara");
    await join(A, b);
    await send(A, b, addSection("fine", "x"));
    expect(b.frames.some((f) => f.t === "error")).toBe(false);
    clock.now += 10_000;
    await A.hub.handle(b.conn, { t: "sync1", sv });
    expect(b.frames.some((f) => f.t === "error")).toBe(false);
    await leave(A, sara);
    await leave(A, b);
  });

  it("a non-member is told not_found, never that the room is full; a member is told unavailable", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 16_000_000 };
    const A = instance(mk, clock);
    const crowd: Member[] = [];
    for (let i = 0; i < MAX_EDITORS; i++) {
      mk.allow(T, `usr_m${i}`);
      const m = member(mk, T, `usr_m${i}`);
      expect(await join(A, m)).toBe(true);
      crowd.push(m);
    }
    const outsider = member(mk, T, "usr_outsider");
    expect(await join(A, outsider)).toBe(false);
    expect(outsider.frames).toEqual([{ t: "error", code: "not_found" }]);
    mk.allow(T, "usr_late");
    const late = member(mk, T, "usr_late");
    expect(await join(A, late)).toBe(false);
    expect(late.frames).toEqual([{ t: "error", code: "unavailable" }]);
    for (const m of crowd) await leave(A, m);
  });

  it("caps one member's connections on an academy's draft per instance", async () => {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 17_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const tabs: Member[] = [];
    for (let i = 0; i < MAX_CONNS_PER_USER; i++) {
      const m = member(mk, T, "usr_sara");
      expect(await join(A, m)).toBe(true);
      tabs.push(m);
    }
    const extra = member(mk, T, "usr_sara");
    expect(await join(A, extra)).toBe(false);
    expect(extra.frames).toEqual([{ t: "error", code: "unavailable" }]);
    // Someone else is not affected; a closed tab frees a place.
    expect(await join(A, member(mk, T, "usr_nour"))).toBe(true);
    await leave(A, tabs[0]!);
    expect(await join(A, member(mk, T, "usr_sara"))).toBe(true);
  });
});

/*
 * ACA-2769: the socket's credential, judged after the handshake, through the same guard the
 * stream handler runs (lib/realtime/sync-socket.ts `serveGuarded`). identity is faked here, per
 * trigger: platform/identity/connection-live.test.ts proves each trigger (account deletion, key
 * revocation, sign-out, member removal) turns identity's answer to `revoked` against the real
 * database. Marketing keeps admitting the member, so only the guard can stop the writes.
 */
describe("site-sync: the socket's credential (ACA-2769)", () => {
  /** A client's inbound frames, pushed one at a time; ends when the socket closes. */
  function inbound() {
    const queue: { t: string; update?: string; sv?: string }[] = [];
    const waiting: ((r: IteratorResult<{ t: string; update?: string; sv?: string }>) => void)[] =
      [];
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
            new Promise<IteratorResult<{ t: string; update?: string; sv?: string }>>((r) => {
              waiting.push(r);
              flush();
            }),
        }),
      },
      push: (f: { t: string; update?: string; sv?: string }) => {
        queue.push(f);
        flush();
      },
      end: () => {
        ended = true;
        flush();
      },
    };
  }

  /** An edit as the member's editor sends it (one write batch). */
  const edit = (m: Member, f: (s: Site) => Site) => {
    const sv = Y.encodeStateVector(m.doc);
    const now = readSite<Site>(m.doc);
    writeSite(m.doc, now, f(structuredClone(now)), "local");
    return { t: "update", update: toBase64(Y.encodeStateAsUpdate(m.doc, sv)) };
  };

  const sectionIds = (m: Member) =>
    readSite<Site>(m.doc).pages.flatMap((p) => p.sections.map((s) => s.id));

  /** Open a guarded socket for `m` on `i` (identity faked), and a member who watches. */
  async function open(lifetimeMs?: number) {
    const T = tenant();
    const mk = marketing();
    const clock = { now: 30_000_000 };
    mk.allow(T, "usr_sara");
    mk.allow(T, "usr_nour");
    const A = instance(mk, clock);
    const sara = member(mk, T, "usr_sara");
    const nour = member(mk, T, "usr_nour");
    expect(await join(A, sara)).toBe(true);
    expect(await join(A, nour)).toBe(true);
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
    let handled = 0;
    const run = serveGuarded(
      {
        frames: io.frames,
        refuse: (code) => sara.conn.send({ t: "error", code }),
        close: () => {
          sara.conn.close();
          io.end();
        },
      },
      guard,
      async (frame) => {
        const m = parseDocClientMessage(frame);
        sara.as();
        if (m) await A.hub.handle(sara.conn, m);
        await fanout(A);
        handled++;
      },
      // The quiet check runs on real timers; the window here is moved by the hub's clock.
      { quietCheckMs: MAX_LIFETIME_MS, ...(lifetimeMs ? { lifetimeMs } : {}) },
    );
    return {
      A,
      sara,
      nour,
      clock,
      io,
      run,
      revoke: () => (verdict = "revoked"),
      asked: () => asked,
      handled: () => handled,
    };
  }

  it.each(["account deletion", "key revocation", "sign-out", "member removal"])(
    "%s: the next write after ≤ 60 s is refused and the socket closes with signed_out",
    async () => {
      const s = await open();
      s.io.push(edit(s.sara, addSection("before", "kept")));
      await vi.waitFor(() => expect(s.handled()).toBe(1));
      expect(sectionIds(s.nour)).toContain("before");

      // The trigger: identity answers `revoked` from now on; the cached answer lasts ≤ 60 s.
      s.revoke();
      s.clock.now += REVALIDATE_MS;
      s.io.push(edit(s.sara, addSection("after", "refused")));
      expect(await s.run).toBe("signed_out");
      expect(s.handled()).toBe(1);
      expect(s.sara.frames.at(-1)).toEqual({ t: "error", code: "signed_out" });
      expect(s.sara.closed).toBe(true);
      await fanout(s.A);
      expect(sectionIds(s.nour)).not.toContain("after");
      await leave(s.A, s.sara);
      await leave(s.A, s.nour);
    },
  );

  it("a valid member's writes keep working across the cache window", async () => {
    const s = await open();
    for (let n = 1; n <= 4; n++) {
      s.io.push(edit(s.sara, addSection(`s${n}`, `edit ${n}`)));
      await vi.waitFor(() => expect(s.handled()).toBe(n));
      s.clock.now += 45_000;
    }
    expect(sectionIds(s.nour)).toEqual(expect.arrayContaining(["s1", "s2", "s3", "s4"]));
    expect(s.asked()).toBeGreaterThanOrEqual(2);
    expect(s.sara.frames.some((f) => f.t === "error")).toBe(false);
    s.io.end();
    expect(await s.run).toBe("closed");
    await leave(s.A, s.sara);
    await leave(s.A, s.nour);
  });

  it("closes at its lifetime with no error frame; the hub forgets the connection", async () => {
    const s = await open(30);
    expect(await s.run).toBe("lifetime");
    expect(s.sara.closed).toBe(true);
    expect(s.sara.frames.some((f) => f.t === "error")).toBe(false);
    await leave(s.A, s.sara);
    await leave(s.A, s.nour);
    expect(s.A.hub.openDocs()).toEqual([]);
  });

  it("uses the same 30-minute cap as live, messaging and community", () => {
    expect(MAX_LIFETIME_MS).toBe(30 * 60_000);
    expect(REVALIDATE_MS).toBe(60_000);
  });
});
