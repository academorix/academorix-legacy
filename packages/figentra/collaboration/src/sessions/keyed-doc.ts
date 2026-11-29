import * as Y from "yjs";

/*
 * A JSON document as a Yjs document, keyed so concurrent edits merge at the finest useful
 * grain (criterion 4.3):
 *
 *   doc.getMap("fields")        scalar / whole-value fields          key → JSON (last writer wins)
 *   doc.getMap("c:<name>")      one per element collection           element id → Y.Map
 *     Y.Map per element         one entry per element property       prop → JSON, plus "__o"
 *
 * Two Coaches moving different players, or one moving and one relabelling the same player,
 * both survive; two moving the same player converge on one position. Order inside a
 * collection is a fractional `__o`, so an insert never renumbers its neighbours.
 *
 * The editor keeps working on plain JSON: `writeJson` applies the difference between the JSON
 * it last saw and the JSON it has now as one Yjs transaction; `readJson` reads the merged
 * state back. Nothing here knows what a board is — `BOARD_SHAPE` names its collections.
 */

export interface DocShape {
  /** Arrays of `{ id: string, … }` objects. */
  collections: readonly string[];
  /** Everything else at the top level, each replaced as one value. */
  fields: readonly string[];
}

/** Coach Studio boards (`BoardContent` in `@academorix/domain`, schemaVersion 1). */
export const BOARD_SHAPE: DocShape = {
  collections: ["layers", "tokens", "arrows", "zones", "equipment", "notes", "frames"],
  fields: [
    "schemaVersion",
    "mode",
    "surfaceId",
    "formationId",
    "formations",
    "swim",
    "sequence",
    "showCues",
  ],
};

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type JsonObject = { [k: string]: Json };
type Element = JsonObject & { id: string };

const ORDER = "__o";

export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => jsonEqual(v, bb[i]));
  }
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    jsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

const elements = (v: unknown): Element[] =>
  Array.isArray(v)
    ? (v.filter(
        (e) => e && typeof e === "object" && typeof (e as { id?: unknown }).id === "string",
      ) as Element[])
    : [];

/** JSON-safe copy (drops `undefined`, which Yjs refuses). */
const clean = (v: unknown): Json =>
  v === undefined ? null : (JSON.parse(JSON.stringify(v)) as Json);

/**
 * Apply `next - prev` to `doc` in one transaction tagged `origin`. With `prev = null` every
 * value in `next` is written (seeding an empty document).
 */
export function writeJson(
  doc: Y.Doc,
  shape: DocShape,
  prev: object | null,
  next: object,
  origin: unknown = null,
): void {
  const p = (prev ?? {}) as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  doc.transact(() => {
    const fields = doc.getMap<Json>("fields");
    for (const f of shape.fields) {
      if (prev && jsonEqual(p[f], n[f])) continue;
      if (n[f] === undefined) fields.delete(f);
      else fields.set(f, clean(n[f]));
    }
    for (const c of shape.collections) {
      const before = elements(p[c]);
      const after = elements(n[c]);
      if (prev && jsonEqual(before, after)) continue;
      writeCollection(doc.getMap<Y.Map<Json>>(`c:${c}`), prev ? before : null, after);
    }
  }, origin);
}

function writeCollection(
  col: Y.Map<Y.Map<Json>>,
  before: Element[] | null,
  after: Element[],
): void {
  const keep = new Set(after.map((e) => e.id));
  const prevById = new Map((before ?? []).map((e) => [e.id, e]));
  // Removed: only what this client saw and dropped (a concurrent remote add is not ours to drop).
  for (const id of before ? prevById.keys() : col.keys()) if (!keep.has(id)) col.delete(id);

  const orderOf = (id: string): number | null => {
    const m = col.get(id);
    const o = m?.get(ORDER);
    return typeof o === "number" ? o : null;
  };
  if (before) return writeDiff(col, prevById, after, orderOf);

  // Seeding (no `before`): keep an element's `__o` while it stays increasing, else place it
  // between neighbours.
  let last = -Infinity;
  after.forEach((el, i) => {
    let o = orderOf(el.id);
    if (o === null || o <= last) {
      let upper: number | null = null;
      for (let j = i + 1; j < after.length; j++) {
        const u = orderOf(after[j]!.id);
        if (u !== null && u > last) {
          upper = u;
          break;
        }
      }
      o =
        last === -Infinity
          ? upper === null
            ? 0
            : upper - 1
          : upper === null
            ? last + 1
            : (last + upper) / 2;
    }
    last = o;

    let m = col.get(el.id);
    if (!m) {
      m = new Y.Map<Json>();
      col.set(el.id, m);
    }
    const old = prevById.get(el.id);
    if (m.get(ORDER) !== o) m.set(ORDER, o);
    for (const [k, v] of Object.entries(el)) {
      if (v === undefined) continue;
      if (old && jsonEqual(old[k], v) && m.has(k)) continue;
      if (!jsonEqual(m.get(k), v)) m.set(k, clean(v));
    }
    for (const k of old ? Object.keys(old) : [...m.keys()])
      if (k !== ORDER && !(k in el) && m.has(k)) m.delete(k);
  });
}

/**
 * `before → after` for one collection, touching only what this client changed:
 *
 *   - an element another client deleted that this client left alone stays deleted (it is not
 *     rebuilt from the stale copy); one this client edited meanwhile is written back (its edit)
 *   - `__o` is written only for elements this client added or reordered — the longest run of
 *     elements that kept their relative order stays put — so a remote reorder survives a local
 *     edit elsewhere in the collection
 *   - only the properties that differ from `before` are written
 */
function writeDiff(
  col: Y.Map<Y.Map<Json>>,
  prevById: ReadonlyMap<string, Element>,
  after: Element[],
  orderOf: (id: string) => number | null,
): void {
  const live = after.filter((el) => {
    const old = prevById.get(el.id);
    return !(old && !col.has(el.id) && jsonEqual(old, el));
  });

  // Elements seen before and still here: which kept their relative order (in `before`)?
  const beforeIndex = new Map([...prevById.keys()].map((id, i) => [id, i]));
  const common = live.filter((el) => beforeIndex.has(el.id) && col.has(el.id));
  const stay = longestIncreasing(common.map((el) => beforeIndex.get(el.id)!)).map(
    (k) => common[k]!.id,
  );
  const stays = new Set(stay);
  const place = (id: string) => !stays.has(id) || orderOf(id) === null;

  // A placed element goes after everything before it in `after` (the highest order so far) and
  // before the next element that keeps its order.
  let lower = -Infinity;
  live.forEach((el, i) => {
    let m = col.get(el.id);
    if (!m) {
      m = new Y.Map<Json>();
      col.set(el.id, m);
    }
    if (place(el.id)) {
      let upper: number | null = null;
      for (let j = i + 1; j < live.length; j++) {
        const id = live[j]!.id;
        const u = orderOf(id);
        if (!place(id) && u !== null && u > lower) {
          upper = u;
          break;
        }
      }
      const o =
        lower === -Infinity
          ? upper === null
            ? 0
            : upper - 1
          : upper === null
            ? lower + 1
            : (lower + upper) / 2;
      if (m.get(ORDER) !== o) m.set(ORDER, o);
    }
    lower = Math.max(lower, orderOf(el.id) ?? -Infinity);
    const old = prevById.get(el.id);
    for (const [k, v] of Object.entries(el)) {
      if (v === undefined) continue;
      if (old && jsonEqual(old[k], v) && m.has(k)) continue;
      if (!jsonEqual(m.get(k), v)) m.set(k, clean(v));
    }
    for (const k of old ? Object.keys(old) : [...m.keys()])
      if (k !== ORDER && !(k in el) && m.has(k)) m.delete(k);
  });
}

/** Indices (into `seq`) of one longest strictly increasing subsequence. */
function longestIncreasing(seq: readonly number[]): number[] {
  const tails: number[] = []; // index into seq of the smallest tail of each length
  const prev: number[] = Array.from({ length: seq.length }, () => -1);
  seq.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]!]! < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  });
  const out: number[] = [];
  for (let k = tails.length ? tails[tails.length - 1]! : -1; k >= 0; k = prev[k]!) out.push(k);
  return out.reverse();
}

/** The merged document as JSON (collections ordered by `__o`, then id). */
export function readJson<T = Record<string, unknown>>(doc: Y.Doc, shape: DocShape): T {
  const out: Record<string, unknown> = {};
  const fields = doc.getMap<Json>("fields");
  for (const f of shape.fields) if (fields.has(f)) out[f] = fields.get(f);
  for (const c of shape.collections) {
    const col = doc.getMap<Y.Map<Json>>(`c:${c}`);
    const rows: { o: number; id: string; v: JsonObject }[] = [];
    col.forEach((m, id) => {
      const v: JsonObject = {};
      m.forEach((val, k) => {
        if (k !== ORDER) v[k] = val;
      });
      v["id"] = id;
      const o = m.get(ORDER);
      rows.push({ o: typeof o === "number" ? o : 0, id, v });
    });
    rows.sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    out[c] = rows.map((r) => r.v);
  }
  return out as T;
}

/** True when the document holds nothing yet (never seeded). */
export function isEmptyDoc(doc: Y.Doc): boolean {
  return doc.getMap("fields").size === 0;
}

/** A fresh document holding `json`. */
export function docFromJson(shape: DocShape, json: object): Y.Doc {
  const d = new Y.Doc();
  writeJson(d, shape, null, json);
  return d;
}

export { Y };
