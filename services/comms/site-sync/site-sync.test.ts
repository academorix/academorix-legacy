import { randomUUID } from "node:crypto";

import {
  Y,
  fromBase64,
  readSite,
  siteDocFrom,
  toBase64,
  writeSite,
} from "@academorix/collaboration";
import { describe, expect, it } from "vitest";

import { RoomRelay, type RelayMessage } from "../../lib/realtime/relay";
import { relayLog, relaySeq } from "./cache";
import {
  PERSIST_EVERY_MS,
  READMIT_MS,
  SiteHub,
  type SiteEvent,
  type SiteOutFrame,
  type SiteSave,
} from "./hub";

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
        const lack = toBase64(Y.diffUpdate(merged, Y.encodeStateVectorFromUpdate(incoming)));
        if (refuse) {
          const problem = { code: "invalid_argument", message: refuse };
          refuse = null;
          return { version: versions.get(t)!, saved: false, current: false, problem, sv, lack };
        }
        versions.set(t, versions.get(t)! + 1);
        return { version: versions.get(t)!, saved: true, current: true, problem: null, sv, lack };
      },
      access: async () => admitted(),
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
});
