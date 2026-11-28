import * as Y from "yjs";

import { jsonEqual } from "./keyed-doc";

/*
 * The academy website's draft (`SiteDocumentV2` in `@academorix/domain`) as a Yjs document, for
 * the shared live draft (plan sites-builder-2026-11-12 §18.2). The Live Boards codec idea
 * (`keyed-doc.ts`) one level deeper:
 *
 *   doc.getMap("fields")     schema, defaultLocale, locales, design, announcement, header,
 *                            footer, seo, generated, appBanner, betaConfirmed
 *                            each one value, last writer wins
 *   doc.getMap("pages")      page id → Y.Map { __o, path, hidden, seo, title }
 *   doc.getMap("sections")   section id → Y.Map { __p (its page id), __o, kind, …props }
 *
 * Inside a page or a section every property is one value, except the per-language texts
 * (`TEXT_PROPS`), which are a Y.Map of language → string: two members writing the English and the
 * Arabic heading at once both keep their words. Lists inside a section (FAQ items, features,
 * chosen records, links) are one value each.
 *
 * Keys, not Y.Array: Yjs cannot move a shared type inside an array (a reorder is a delete and a
 * re-insert of a copy), so an edit made at the same moment to a moved section would be lost.
 * Here a move changes `__o` (fractional, so an insert never renumbers neighbours), a move to
 * another page changes `__p`, and an edit made meanwhile still lands. Page and section ids are
 * unique across the whole document (the site's safety check), so one flat sections map is safe.
 *
 * The editor keeps working on plain JSON: `writeSite` applies `next - prev` as one transaction,
 * `readSite` reads the merged document back. Nothing here imports the domain: the shape is named
 * by the constants below, and the server checks what it projects (`siteSafetyProblems`).
 */

/** Top-level values of the document (each replaced as one value). */
export const SITE_FIELDS = [
  "schema",
  "defaultLocale",
  "locales",
  "design",
  "announcement",
  "header",
  "footer",
  "seo",
  // The document's other top-level values: a field missing here is dropped by every snapshot of the
  // shared draft (the toggles of the generated pages, the app banner, the Beta confirmation).
  "generated",
  "appBanner",
  "betaConfirmed",
] as const;

/** Page and section properties that hold a text per language (`SiteText`). */
export const SITE_TEXT_PROPS: ReadonlySet<string> = new Set([
  "title",
  "eyebrow",
  "subtitle",
  "body",
  "intro",
  "note",
  "address",
  "city",
  "region",
]);

/** The document's three roots, in this order (the undo manager tracks all three). */
export const SITE_ROOTS = ["fields", "pages", "sections"] as const;

const ORDER = "__o";
const PAGE = "__p";
const LANG = /^[a-z]{2}$/;

type Obj = Record<string, unknown>;

export function siteRoots(doc: Y.Doc): Y.Map<unknown>[] {
  return SITE_ROOTS.map((r) => doc.getMap<unknown>(r));
}

/** JSON-safe copy (drops `undefined`, which Yjs refuses). */
const clean = (v: unknown): unknown =>
  v === undefined ? null : (JSON.parse(JSON.stringify(v)) as unknown);

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

const isText = (k: string, v: unknown): v is Record<string, string> =>
  SITE_TEXT_PROPS.has(k) &&
  isObj(v) &&
  Object.entries(v).every(([l, s]) => LANG.test(l) && typeof s === "string");

const withId = (v: unknown): v is Obj & { id: string } => isObj(v) && typeof v["id"] === "string";

interface Flat {
  pages: (Obj & { id: string })[];
  /** Sections grouped by page, in page order. */
  groups: { page: string; sections: (Obj & { id: string })[] }[];
}

function flatten(d: Obj | null): Flat {
  const pages = (Array.isArray(d?.["pages"]) ? (d["pages"] as unknown[]) : []).filter(withId);
  return {
    pages: pages.map(({ sections: _s, ...rest }) => rest as Obj & { id: string }),
    groups: pages.map((p) => ({
      page: p.id,
      sections: (Array.isArray(p["sections"]) ? (p["sections"] as unknown[]) : []).filter(withId),
    })),
  };
}

/**
 * Apply `next - prev` to `doc` in one transaction tagged `origin`. With `prev = null` every value
 * in `next` is written (seeding an empty document, or folding a draft saved elsewhere into it).
 */
export function writeSite(
  doc: Y.Doc,
  prev: object | null,
  next: object,
  origin: unknown = null,
): void {
  const p = (prev ?? {}) as Obj;
  const n = next as Obj;
  const before = prev ? flatten(p) : null;
  const after = flatten(n);
  doc.transact(() => {
    const fields = doc.getMap<unknown>("fields");
    for (const f of SITE_FIELDS) {
      if (prev && jsonEqual(p[f], n[f])) continue;
      if (n[f] === undefined) {
        if (fields.has(f)) fields.delete(f);
      } else if (!jsonEqual(fields.get(f), n[f])) fields.set(f, clean(n[f]));
    }

    const pages = doc.getMap<Y.Map<unknown>>("pages");
    const prevPages = new Map((before?.pages ?? []).map((e) => [e.id, e]));
    drop(
      pages,
      before ? before.pages.map((e) => e.id) : null,
      after.pages.map((e) => e.id),
    );
    if (!before || !jsonEqual(before.pages, after.pages))
      writeGroup(pages, after.pages, prevPages, {});

    const sections = doc.getMap<Y.Map<unknown>>("sections");
    const prevSections = new Map(
      (before?.groups ?? []).flatMap((g) =>
        g.sections.map((s) => [s.id, { ...s, [PAGE]: g.page }]),
      ),
    );
    drop(
      sections,
      before ? [...prevSections.keys()] : null,
      after.groups.flatMap((g) => g.sections.map((s) => s.id)),
    );
    for (const g of after.groups) {
      const was = before?.groups.find((x) => x.page === g.page);
      if (was && jsonEqual(was.sections, g.sections)) continue;
      writeGroup(sections, g.sections, prevSections, { [PAGE]: g.page });
    }
  }, origin);
}

/** Remove what this client saw and dropped (a concurrent remote add is not ours to drop). */
function drop(col: Y.Map<Y.Map<unknown>>, seen: string[] | null, keep: string[]): void {
  const k = new Set(keep);
  for (const id of seen ?? [...col.keys()]) if (!k.has(id) && col.has(id)) col.delete(id);
}

function writeGroup(
  col: Y.Map<Y.Map<unknown>>,
  list: (Obj & { id: string })[],
  prevById: Map<string, Obj>,
  extra: Obj,
): void {
  // Order: keep an element's `__o` while it stays increasing, else place it between neighbours.
  const orderOf = (id: string): number | null => {
    const o = col.get(id)?.get(ORDER);
    return typeof o === "number" ? o : null;
  };
  let last = -Infinity;
  list.forEach((el, i) => {
    let o = orderOf(el.id);
    const m0 = col.get(el.id);
    const moved = m0 && extra[PAGE] !== undefined && m0.get(PAGE) !== extra[PAGE];
    if (o === null || o <= last || moved) {
      let upper: number | null = null;
      for (let j = i + 1; j < list.length; j++) {
        const u = orderOf(list[j]!.id);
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
      m = new Y.Map<unknown>();
      col.set(el.id, m);
    }
    const old = prevById.get(el.id);
    if (m.get(ORDER) !== o) m.set(ORDER, o);
    for (const [k, v] of Object.entries(extra)) if (m.get(k) !== v) m.set(k, v);
    for (const [k, v] of Object.entries(el)) {
      if (k === "id" || v === undefined) continue;
      if (old && jsonEqual(old[k], v) && m.has(k)) continue;
      writeProp(m, k, v, old?.[k]);
    }
    for (const k of old ? Object.keys(old) : [...m.keys()])
      if (k !== ORDER && k !== PAGE && k !== "id" && el[k] === undefined && m.has(k)) m.delete(k);
  });
}

function writeProp(m: Y.Map<unknown>, k: string, v: unknown, old: unknown): void {
  if (isText(k, v)) {
    let t = m.get(k);
    if (!(t instanceof Y.Map)) {
      t = new Y.Map<string>();
      m.set(k, t);
    }
    const text = t as Y.Map<string>;
    for (const [lang, s] of Object.entries(v)) if (text.get(lang) !== s) text.set(lang, s);
    // Drop only the languages this client saw and emptied.
    const seen = isText(k, old) ? Object.keys(old) : [...text.keys()];
    for (const lang of seen) if (!(lang in v) && text.has(lang)) text.delete(lang);
    return;
  }
  const cur = m.get(k);
  if (cur instanceof Y.Map || !jsonEqual(cur, v)) m.set(k, clean(v));
}

const plain = (v: unknown): unknown => (v instanceof Y.Map ? (v.toJSON() as unknown) : v);

/** The element's properties as JSON (keys sorted, `id` first), without the codec's own keys. */
function element(id: string, m: Y.Map<unknown>): Obj {
  const out: Obj = { id };
  for (const k of [...m.keys()].sort())
    if (k !== ORDER && k !== PAGE && k !== "id") out[k] = plain(m.get(k));
  return out;
}

function ordered(col: Y.Map<Y.Map<unknown>>): { id: string; m: Y.Map<unknown> }[] {
  const rows: { o: number; id: string; m: Y.Map<unknown> }[] = [];
  col.forEach((m, id) => {
    const o = m.get(ORDER);
    rows.push({ o: typeof o === "number" ? o : 0, id, m });
  });
  rows.sort((a, b) => a.o - b.o || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return rows;
}

/**
 * The merged document as JSON: pages by `__o`, each page's sections by `__o`. A section whose page
 * is gone (removed by someone else while it was being added) is not part of the document.
 */
export function readSite<T = Obj>(doc: Y.Doc): T {
  const out: Obj = {};
  const fields = doc.getMap<unknown>("fields");
  for (const f of SITE_FIELDS) if (fields.has(f)) out[f] = fields.get(f);
  const byPage = new Map<string, Obj[]>();
  for (const { id, m } of ordered(doc.getMap<Y.Map<unknown>>("sections"))) {
    const page = m.get(PAGE);
    if (typeof page !== "string") continue;
    const list = byPage.get(page) ?? [];
    list.push(element(id, m));
    byPage.set(page, list);
  }
  out["pages"] = ordered(doc.getMap<Y.Map<unknown>>("pages")).map(({ id, m }) => ({
    ...element(id, m),
    sections: byPage.get(id) ?? [],
  }));
  return out as T;
}

/** True when the document holds no site yet (never seeded). */
export function isEmptySiteDoc(doc: Y.Doc): boolean {
  return doc.getMap("fields").size === 0;
}

/** A fresh document holding `site`. */
export function siteDocFrom(site: object): Y.Doc {
  const d = new Y.Doc();
  writeSite(d, null, site);
  return d;
}

/**
 * Every page and section id the document holds, including a section whose page is gone (its
 * entry stays in the map though `readSite` hides it). A new id must avoid these too, or the
 * orphan comes back under a page that reuses its id.
 */
export function siteKeys(doc: Y.Doc): Set<string> {
  return new Set([...doc.getMap("pages").keys(), ...doc.getMap("sections").keys()]);
}

/** True when `id` names a section of the document (awareness may name only those). */
export function hasSection(doc: Y.Doc, id: string): boolean {
  return doc.getMap("sections").has(id);
}
