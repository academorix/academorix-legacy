import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import {
  BOARD_SHAPE,
  docFromJson,
  jsonEqual,
  readJson,
  writeJson,
  type DocShape,
} from "../keyed-doc";

const SHAPE: DocShape = { collections: ["tokens", "arrows"], fields: ["mode", "formationId"] };

interface Tok {
  id: string;
  x: number;
  y: number;
  label: string;
}
interface Doc {
  mode: string;
  formationId: string | null;
  tokens: Tok[];
  arrows: { id: string; points: number[] }[];
}

const base: Doc = {
  mode: "field",
  formationId: null,
  tokens: [
    { id: "p1", x: 1, y: 1, label: "A" },
    { id: "p2", x: 2, y: 2, label: "B" },
    { id: "p3", x: 3, y: 3, label: "C" },
  ],
  arrows: [{ id: "a1", points: [0, 0, 1, 1] }],
};

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe("keyed Yjs codec", () => {
  it("round-trips a document", () => {
    const d = docFromJson(SHAPE, base);
    expect(jsonEqual(readJson(d, SHAPE), base)).toBe(true);
  });

  it("round-trips a real board shape (empty collections, nested values)", () => {
    const board = {
      schemaVersion: 1,
      mode: "sets",
      surfaceId: null,
      formationId: null,
      layers: [{ id: "players", name: "Players", visible: true, locked: false }],
      tokens: [],
      arrows: [],
      zones: [],
      equipment: [],
      notes: [],
      frames: [{ id: "f1", durationMs: 800, positions: { p1: { x: 1, y: 2 } } }],
      swim: { lanes: [{ id: "l1", athleteIds: [] }] },
      sequence: null,
    };
    expect(jsonEqual(readJson(docFromJson(BOARD_SHAPE, board), BOARD_SHAPE), board)).toBe(true);
  });

  it("carries a board's cue setting and a step's cue on a live board", () => {
    const board = {
      schemaVersion: 1,
      mode: "field",
      surfaceId: "football-11",
      formationId: null,
      layers: [{ id: "zones", name: "Zones", visible: true, locked: false }],
      tokens: [],
      arrows: [],
      zones: [
        { id: "z1", instruction: "Cut the inside pass", audience: "players", players: ["p1"] },
      ],
      equipment: [],
      notes: [],
      frames: [{ id: "f1", durationMs: 800, positions: {}, starterTokenId: "o1", cue: "Now" }],
      swim: null,
      sequence: null,
      showCues: false,
    };
    expect(BOARD_SHAPE.fields).toContain("showCues");
    expect(jsonEqual(readJson(docFromJson(BOARD_SHAPE, board), BOARD_SHAPE), board)).toBe(true);
  });

  it("merges concurrent edits to different properties of one element", () => {
    const a = docFromJson(SHAPE, base);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const ja = readJson<Doc>(a, SHAPE);
    writeJson(a, SHAPE, ja, {
      ...ja,
      tokens: ja.tokens.map((t) => (t.id === "p1" ? { ...t, x: 9 } : t)),
    });
    const jb = readJson<Doc>(b, SHAPE);
    writeJson(b, SHAPE, jb, {
      ...jb,
      tokens: jb.tokens.map((t) => (t.id === "p1" ? { ...t, label: "Z" } : t)),
    });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const out = readJson<Doc>(a, SHAPE);
    expect(out).toEqual(readJson(b, SHAPE));
    expect(out.tokens[0]).toMatchObject({ id: "p1", x: 9, label: "Z" });
  });

  it("does not overwrite a remote change to a property this client left alone", () => {
    const a = docFromJson(SHAPE, base);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const stale = readJson<Doc>(b, SHAPE);
    const ja = readJson<Doc>(a, SHAPE);
    writeJson(a, SHAPE, ja, { ...ja, formationId: "4-4-2" });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    // b's editor still holds `stale` and changes something else.
    writeJson(b, SHAPE, stale, { ...stale, mode: "sets" });
    expect(readJson<Doc>(b, SHAPE)).toMatchObject({ formationId: "4-4-2", mode: "sets" });
  });

  it("keeps order across inserts without renumbering neighbours", () => {
    const d = docFromJson(SHAPE, base);
    const j = readJson<Doc>(d, SHAPE);
    const ins = { id: "p9", x: 0, y: 0, label: "N" };
    writeJson(d, SHAPE, j, { ...j, tokens: [j.tokens[0]!, ins, ...j.tokens.slice(1)] });
    expect(readJson<Doc>(d, SHAPE).tokens.map((t) => t.id)).toEqual(["p1", "p9", "p2", "p3"]);
    const j2 = readJson<Doc>(d, SHAPE);
    writeJson(d, SHAPE, j2, { ...j2, tokens: [...j2.tokens].reverse() });
    expect(readJson<Doc>(d, SHAPE).tokens.map((t) => t.id)).toEqual(["p3", "p2", "p9", "p1"]);
  });

  it("does not resurrect an element a remote client deleted that this client left alone", () => {
    const a = docFromJson(SHAPE, base);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    // a's editor holds the board as it opened it (p1, p2, p3) and moves p1 while b deletes p2.
    const stale = readJson<Doc>(a, SHAPE);
    const jb = readJson<Doc>(b, SHAPE);
    writeJson(b, SHAPE, jb, { ...jb, tokens: jb.tokens.filter((t) => t.id !== "p2") });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    writeJson(a, SHAPE, stale, {
      ...stale,
      tokens: stale.tokens.map((t) => (t.id === "p1" ? { ...t, x: 9 } : t)),
    });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    for (const d of [a, b])
      expect(readJson<Doc>(d, SHAPE).tokens).toEqual([
        { id: "p1", x: 9, y: 1, label: "A" },
        { id: "p3", x: 3, y: 3, label: "C" },
      ]);
  });

  it("writes back a remotely deleted element this client edited (its edit is not lost)", () => {
    const a = docFromJson(SHAPE, base);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const stale = readJson<Doc>(a, SHAPE);
    const jb = readJson<Doc>(b, SHAPE);
    writeJson(b, SHAPE, jb, { ...jb, tokens: jb.tokens.filter((t) => t.id !== "p2") });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    writeJson(a, SHAPE, stale, {
      ...stale,
      tokens: stale.tokens.map((t) => (t.id === "p2" ? { ...t, label: "Z" } : t)),
    });
    expect(readJson<Doc>(a, SHAPE).tokens.map((t) => [t.id, t.label])).toEqual([
      ["p1", "A"],
      ["p2", "Z"],
      ["p3", "C"],
    ]);
  });

  it("keeps a remote reorder when this client edits another element from a stale copy", () => {
    const a = docFromJson(SHAPE, base);
    const b = new Y.Doc();
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const stale = readJson<Doc>(a, SHAPE);
    // b brings p3 to the front.
    const jb = readJson<Doc>(b, SHAPE);
    writeJson(b, SHAPE, jb, { ...jb, tokens: [jb.tokens[2]!, jb.tokens[0]!, jb.tokens[1]!] });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    // a, still holding p1 p2 p3, relabels p1 and adds p4 at the end.
    writeJson(a, SHAPE, stale, {
      ...stale,
      tokens: [
        ...stale.tokens.map((t) => (t.id === "p1" ? { ...t, label: "Z" } : t)),
        { id: "p4", x: 4, y: 4, label: "D" },
      ],
    });
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    for (const d of [a, b])
      expect(readJson<Doc>(d, SHAPE).tokens.map((t) => t.id)).toEqual(["p3", "p1", "p2", "p4"]);
    expect(readJson<Doc>(a, SHAPE).tokens[1]).toMatchObject({ id: "p1", label: "Z" });
  });

  it("moves only the element this client reordered", () => {
    const d = docFromJson(SHAPE, base);
    const order = () => readJson<Doc>(d, SHAPE).tokens.map((t) => t.id);
    const orders = () =>
      Object.fromEntries(
        [...d.getMap<Y.Map<unknown>>("c:tokens").entries()].map(([id, m]) => [id, m.get("__o")]),
      );
    const j = readJson<Doc>(d, SHAPE);
    const was = orders();
    // Bring p1 to the front of p2 / p3: p1 moves to the end; p2 and p3 keep their __o.
    writeJson(d, SHAPE, j, { ...j, tokens: [j.tokens[1]!, j.tokens[2]!, j.tokens[0]!] });
    expect(order()).toEqual(["p2", "p3", "p1"]);
    expect(orders()["p2"]).toBe(was["p2"]);
    expect(orders()["p3"]).toBe(was["p3"]);
  });

  it("Property 8: replicas converge under random concurrent edits, partitions and delivery order", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed);
      const n = 2 + Math.floor(r() * 2);
      const origin = docFromJson(SHAPE, base);
      const reps = Array.from({ length: n }, () => {
        const d = new Y.Doc();
        Y.applyUpdate(d, Y.encodeStateAsUpdate(origin));
        return d;
      });
      // Each replica's outbound updates, delivered to the others in random order / later.
      const inbox: { to: number; u: Uint8Array }[] = [];
      reps.forEach((d, i) =>
        d.on("update", (u: Uint8Array, o: unknown) => {
          if (o === "net") return;
          for (let k = 0; k < n; k++) if (k !== i) inbox.push({ to: k, u });
        }),
      );
      const owned = new Map<string, { rep: number; label: string }>();
      for (let step = 0; step < 60; step++) {
        const i = Math.floor(r() * n);
        const d = reps[i]!;
        const j = readJson<Doc>(d, SHAPE);
        const roll = r();
        let next: Doc;
        if (roll < 0.35 && j.tokens.length) {
          const t = j.tokens[Math.floor(r() * j.tokens.length)]!;
          next = {
            ...j,
            tokens: j.tokens.map((x) => (x.id === t.id ? { ...x, x: Math.round(r() * 100) } : x)),
          };
        } else if (roll < 0.6) {
          // Per-client ids (the editor tags ids in live mode), so adds never collide.
          const id = `p-${i}-${step}`;
          const label = `L${step}`;
          owned.set(id, { rep: i, label });
          next = { ...j, tokens: [...j.tokens, { id, x: 0, y: 0, label }] };
        } else if (roll < 0.75 && j.tokens.length > 1) {
          const t = j.tokens[Math.floor(r() * j.tokens.length)]!;
          owned.delete(t.id);
          next = { ...j, tokens: j.tokens.filter((x) => x.id !== t.id) };
        } else if (roll < 0.85) {
          next = { ...j, formationId: r() < 0.5 ? null : `f${step}` };
        } else {
          next = { ...j, arrows: [...j.arrows, { id: `a-${i}-${step}`, points: [step, 0, 0, 0] }] };
        }
        writeJson(d, SHAPE, j, next, "local");
        // Random partial delivery (partitions heal later).
        inbox.sort(() => r() - 0.5);
        const deliver = Math.floor(r() * inbox.length);
        for (const m of inbox.splice(0, deliver)) Y.applyUpdate(reps[m.to]!, m.u, "net");
      }
      for (const m of inbox.splice(0)) Y.applyUpdate(reps[m.to]!, m.u, "net");
      const final = reps.map((d) => readJson<Doc>(d, SHAPE));
      for (const f of final.slice(1)) expect(f).toEqual(final[0]);
      // No lost add: every token added and not deleted by anyone is present with its label.
      const ids = new Map(final[0]!.tokens.map((t) => [t.id, t]));
      for (const [id, o] of owned) {
        expect(ids.get(id)?.label, `${id} from replica ${o.rep}`).toBe(o.label);
      }
    }
  });
});
