// Academorix file contract:
// Purpose: Pure rules of the content bridge: document ids and addresses, page grouping and status, link and redirect analysis, and publish checks.
// Boundary: what content-rule.function declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { sameJson } from "../../site_control/functions/canonical.function";
import type {
  ContentDocType,
  ContentLocale,
  PageKind,
  PageLanguages,
  PageStatus,
  RedirectCheck,
  SectionChange,
  VersionAction,
  WebsiteCheck,
  WebsiteCheckProblem,
  WebsitePageCounts,
  WebsiteChangeSummary,
  LocaleStatus,
} from "../../../../content-wire";
import { SITE_LOCALE_IDS } from "../../site_control/functions/locales.function";
import { normalizePath } from "../../../../promotion-rule";

/*
 * The pure rules of the content bridge (no Encore, no network): how a page's languages and status are
 * read from the documents, what a publish changes and checks, how links are judged, how redirects are
 * analysed (loops, chains) and parsed from CSV. The content engine (Sanity) is behind `content-store.ts`;
 * everything here takes plain documents, so it is tested directly (`content-rule.test.ts`).
 */

/** Every site language, in the landing's order (`locales.ts`): page-level status covers all fifteen. */
export const LOCALES: readonly ContentLocale[] = SITE_LOCALE_IDS as readonly ContentLocale[];
export const PAGE_TYPES: readonly ContentDocType[] = [
  "page",
  "sport",
  "solution",
  "resource",
  "legal",
];

export const isLocale = (v: unknown): v is ContentLocale =>
  typeof v === "string" && SITE_LOCALE_IDS.includes(v);
export const isDocType = (v: unknown): v is ContentDocType =>
  typeof v === "string" && (PAGE_TYPES as readonly string[]).includes(v);

// --- documents -----------------------------------------------------------------------------------

export interface ContentSection {
  _key: string;
  _type: string;
  title?: string;
  [field: string]: unknown;
}

/** A full document as the content engine holds it. */
export interface ContentDoc {
  _id: string;
  _type: string;
  _rev?: string;
  _createdAt?: string;
  _updatedAt?: string;
  language?: string;
  slug?: { current?: string } | string;
  path?: string;
  title?: string;
  seo?: { title?: string; description?: string; [k: string]: unknown };
  sections?: ContentSection[];
  [field: string]: unknown;
}

/** What the list needs of a document: enough to read languages and status, none of the words. */
export interface DocLite {
  _id: string;
  _type: string;
  _updatedAt: string;
  language: string;
  slug: string;
  path: string | null;
  title: string;
  sections: { _key: string; _type: string; title?: string }[];
}

export const DRAFT_PREFIX = "drafts.";
export const isDraftId = (id: string): boolean => id.startsWith(DRAFT_PREFIX);
export const baseId = (id: string): string => (isDraftId(id) ? id.slice(DRAFT_PREFIX.length) : id);
export const draftId = (id: string): string => `${DRAFT_PREFIX}${baseId(id)}`;

export function slugOf(d: Pick<ContentDoc, "slug">): string {
  const s = d.slug;
  return typeof s === "string" ? s : (s?.current ?? "");
}

/** The public address a document is served at (`/` for the home page). */
export function addressOf(d: { type: string; slug: string; path?: string | null }): string {
  switch (d.type) {
    case "page":
      return d.path || (d.slug === "home" ? "/" : `/${d.slug}`);
    case "sport":
      return `/sports/${d.slug}`;
    case "solution":
      return `/solutions/${d.slug}`;
    case "resource":
      return `/resources/${d.slug}`;
    case "legal":
      return `/legal/${d.slug}`;
    default:
      return `/${d.slug}`;
  }
}

const PRODUCT_ROOTS = new Set([
  "/ai",
  "/oversight",
  "/white-label",
  "/integrations",
  "/download",
  "/apps",
]);
const COMPANY_ROOTS = new Set(["/about", "/careers", "/contact", "/press", "/demo", "/status"]);

export function kindOf(type: string, address: string): PageKind {
  if (address === "/") return "landing";
  if (address === "/pricing" || address.startsWith("/pricing/") || address === "/founding")
    return "pricing";
  if (address === "/enterprise") return "enterprise";
  if (address === "/product" || address.startsWith("/product/") || PRODUCT_ROOTS.has(address))
    return "product";
  if (address === "/safety" || address === "/trust" || address.startsWith("/trust/"))
    return "trust";
  if (type === "sport" || address === "/sports") return "sport";
  if (type === "solution" || address === "/solutions") return "solution";
  if (type === "legal" || address === "/legal") return "legal";
  if (type === "resource" || address === "/resources" || address.startsWith("/resources/"))
    return "resources";
  if (COMPANY_ROOTS.has(address)) return "company";
  return "other";
}

// --- page groups ---------------------------------------------------------------------------------

export interface LocaleDocs {
  published?: DocLite;
  draft?: DocLite;
}

export interface PageGroup {
  type: ContentDocType;
  slug: string;
  address: string;
  title: string;
  docs: Record<ContentLocale, LocaleDocs>;
}

const keyOf = (type: string, slug: string) => `${type}:${slug}`;
export const pageKey = keyOf;

/** One group per (type, slug), with each language's published and draft document. */
export function groupPages(docs: readonly DocLite[]): PageGroup[] {
  const groups = new Map<string, PageGroup>();
  for (const d of docs) {
    if (!isDocType(d._type) || !d.slug) continue;
    const lang = d.language || "en";
    if (!isLocale(lang)) continue;
    const k = keyOf(d._type, d.slug);
    let g = groups.get(k);
    if (!g) {
      g = {
        type: d._type,
        slug: d.slug,
        address: "",
        title: "",
        docs: Object.fromEntries(LOCALES.map((l) => [l, {}])) as Record<ContentLocale, LocaleDocs>,
      };
      groups.set(k, g);
    }
    g.docs[lang][isDraftId(d._id) ? "draft" : "published"] = d;
  }
  for (const g of groups.values()) {
    const anyDoc = (l: ContentLocale) => g.docs[l].draft ?? g.docs[l].published;
    // The title and address come from English, else the first language that has a document.
    const base = LOCALES.map(anyDoc).find(Boolean);
    g.address = addressOf({ type: g.type, slug: g.slug, path: base?.path ?? null });
    g.title = base?.title || g.slug;
  }
  return [...groups.values()].sort((a, b) => a.address.localeCompare(b.address));
}

export function localeStatus(g: PageGroup, l: ContentLocale): LocaleStatus {
  const d = g.docs[l];
  if (d.draft) return "draft";
  return d.published ? "published" : "missing";
}

export function languagesOf(g: PageGroup): PageLanguages {
  return Object.fromEntries(LOCALES.map((l) => [l, localeStatus(g, l)])) as PageLanguages;
}

export interface PageFacts {
  /** Languages with no document at all. */
  missing: ContentLocale[];
  /** Languages with a draft. */
  drafts: ContentLocale[];
  /** English has never been published. */
  neverPublished: boolean;
  /** There are changes waiting on a page that is live in English. */
  changesWaiting: boolean;
}

export function factsOf(g: PageGroup): PageFacts {
  const missing = LOCALES.filter((l) => !g.docs[l].published && !g.docs[l].draft);
  const drafts = LOCALES.filter((l) => !!g.docs[l].draft);
  const neverPublished = !g.docs.en.published;
  return {
    missing,
    drafts,
    neverPublished,
    changesWaiting: !neverPublished && drafts.length > 0,
  };
}

/** The row's one chip: scheduled, then a draft, then waiting changes, then a missing language. */
export function statusOf(g: PageGroup, scheduled: boolean): PageStatus {
  if (scheduled) return "scheduled";
  const f = factsOf(g);
  if (f.neverPublished && g.docs.en.draft) return "draft";
  if (f.drafts.length > 0) return "changes";
  if (f.missing.length > 0) return "missing_language";
  return "published";
}

export function latestUpdate(g: PageGroup): string | null {
  let best: string | null = null;
  for (const l of LOCALES)
    for (const d of [g.docs[l].draft, g.docs[l].published])
      if (d && (best === null || d._updatedAt > best)) best = d._updatedAt;
  return best;
}

/** Document ids (published and draft) of every language of a page. */
export function idsOf(g: PageGroup): string[] {
  return LOCALES.flatMap((l) =>
    [g.docs[l].published?._id, g.docs[l].draft?._id].filter((x): x is string => !!x),
  );
}

// --- text and diffs ------------------------------------------------------------------------------

/** Fields that carry no words (addresses, names a component switches on, ids). */
const NON_PROSE = new Set([
  "href",
  "url",
  "slug",
  "anchor",
  "icon",
  "glyph",
  "pictogram",
  "variant",
  "tone",
  "layout",
  "kind",
  "visual",
  "pattern",
  "src",
  "photo",
  "language",
  "id",
  "key",
]);

/** The words of a value: every string leaf outside `_`-fields and the non-prose fields, by path. */
export function textLeaves(value: unknown, path = "", out: Map<string, string> = new Map()) {
  if (typeof value === "string") {
    if (value.trim()) out.set(path, value);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => textLeaves(v, `${path}[${i}]`, out));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith("_") || NON_PROSE.has(k)) continue;
      textLeaves(v, path ? `${path}.${k}` : k, out);
    }
  }
  return out;
}

export const wordCount = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** Words in `after` that are not in `before` at the same place (a new or changed leaf counts all its words). */
export function wordsChanged(before: unknown, after: unknown): number {
  const a = textLeaves(before);
  const b = textLeaves(after);
  let n = 0;
  for (const [p, t] of b) if (a.get(p) !== t) n += wordCount(t);
  return n;
}

export const sectionLabel = (s: ContentSection | { _type: string; title?: string }): string =>
  (typeof s.title === "string" && s.title.trim()) || s._type;

/** Where a section's words come from, when not from the document itself. */
export function sectionSource(type: string): "price_book" | "promotions" | null {
  if (/^pricing(Plans|AddOns|Comparison|Calculator|Currencies|Table)?$/i.test(type))
    return "price_book";
  if (/^(priceTable|currencies|calculator)$/i.test(type)) return "price_book";
  if (/promotion|foundingOffer|founding/i.test(type)) return "promotions";
  return null;
}

/** What publishing `draft` over `published` changes, section by section (English-neutral: ids, not words). */
export function sectionChanges(
  published: ContentDoc | null,
  draft: ContentDoc | null,
): { key: string; label: string; change: Exclude<SectionChange, "none">; words: number }[] {
  if (!draft) return [];
  const before = new Map((published?.sections ?? []).map((s) => [s._key, s]));
  const afterKeys = new Set((draft.sections ?? []).map((s) => s._key));
  const out: {
    key: string;
    label: string;
    change: Exclude<SectionChange, "none">;
    words: number;
  }[] = [];
  for (const s of draft.sections ?? []) {
    const was = before.get(s._key);
    if (!was)
      out.push({
        key: s._key,
        label: sectionLabel(s),
        change: "added",
        words: wordsChanged(null, s),
      });
    else if (!sameJson(was, s))
      out.push({
        key: s._key,
        label: sectionLabel(s),
        change: "changed",
        words: wordsChanged(was, s),
      });
  }
  for (const s of published?.sections ?? [])
    if (!afterKeys.has(s._key))
      out.push({ key: s._key, label: sectionLabel(s), change: "removed", words: 0 });
  return out;
}

/** The document's own fields (title, seo...) apart from its sections. */
const withoutSections = (d: ContentDoc | null): unknown => {
  if (!d) return null;
  const { sections: _s, _rev, _updatedAt, _createdAt, _id, ...rest } = d;
  void _s;
  void _rev;
  void _updatedAt;
  void _createdAt;
  void _id;
  return rest;
};

export function changeSummary(
  locale: ContentLocale,
  published: ContentDoc | null,
  draft: ContentDoc | null,
): WebsiteChangeSummary[] {
  if (!draft) return [];
  const out: WebsiteChangeSummary[] = sectionChanges(published, draft).map((c) => ({
    locale,
    sectionKey: c.key,
    sectionLabel: c.label,
    change: c.change,
    words: c.words,
  }));
  const a = withoutSections(published);
  const b = withoutSections(draft);
  if (!sameJson(a, b))
    out.push({
      locale,
      sectionKey: null,
      sectionLabel: null,
      change: "document",
      words: wordsChanged(a, b),
    });
  return out;
}

// --- links ---------------------------------------------------------------------------------------

export interface FoundLink {
  href: string;
  /** Index of the top-level `sections` entry that holds it, or null. */
  sectionIndex: number | null;
  /** The JSON path, for `where`. */
  path: string;
  /** The nearest named object above it (`title`, `label` or `name`). */
  label: string | null;
}

export type HrefClass = { kind: "internal"; path: string } | { kind: "other" };

/** Internal site path of an `href`, or `other` (external, anchor-only, mailto, `console:`...). */
export function classifyHref(href: string): HrefClass {
  const h = href.trim();
  if (!h || h.startsWith("#") || h.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(h))
    return { kind: "other" };
  if (!h.startsWith("/")) return { kind: "other" };
  const p = normalizePath(h.split(/[?#]/)[0] || "/");
  return p ? { kind: "internal", path: p } : { kind: "other" };
}

/** Every `href` string in a value, with where it sits. */
export function collectLinks(value: unknown): FoundLink[] {
  const out: FoundLink[] = [];
  const walk = (v: unknown, path: string, sectionIndex: number | null, label: string | null) => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${path}[${i}]`, path === "sections" ? i : sectionIndex, label));
    } else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      const named =
        [o.title, o.label, o.name].find((x): x is string => typeof x === "string" && !!x.trim()) ??
        label;
      for (const [k, x] of Object.entries(o)) {
        if (k.startsWith("_")) continue;
        const p = path ? `${path}.${k}` : k;
        if (k === "href" && typeof x === "string")
          out.push({ href: x, sectionIndex, path: p, label: named });
        else walk(x, p, sectionIndex, named);
      }
    }
  };
  walk(value, "", null, null);
  return out;
}

/** Site routes the app serves that are not documents in the content engine. */
export const APP_ROUTE_PREFIXES: readonly string[] = [
  "/resources/",
  "/api/",
  "/files/",
  "/.well-known/",
  "/s/",
  "/sign-in",
  "/sign-up",
];

export interface LinkTargets {
  /** Addresses of published pages. */
  pages: ReadonlySet<string>;
  /** `from` paths of redirects (a link to one still reaches a page). */
  redirects: ReadonlySet<string>;
}

export function linkReaches(path: string, t: LinkTargets): boolean {
  return (
    path === "/" ||
    t.pages.has(path) ||
    t.redirects.has(path) ||
    APP_ROUTE_PREFIXES.some((p) => path === p.replace(/\/$/, "") || path.startsWith(p))
  );
}

export function brokenLinks(links: readonly FoundLink[], t: LinkTargets): FoundLink[] {
  return links.filter((l) => {
    const c = classifyHref(l.href);
    return c.kind === "internal" && !linkReaches(c.path, t);
  });
}

// --- publish checks ------------------------------------------------------------------------------

const CURRENCY = "AED|SAR|USD|QAR|KWD|BHD|OMR";
const TYPED_PRICE = new RegExp(
  `(?:\\b(?:${CURRENCY})\\s?\\d[\\d,.]*|\\d[\\d,.]*\\s?(?:${CURRENCY})\\b|[$€£]\\s?\\d)`,
);

/** A price typed into prose (a currency next to digits). Placeholders such as `{price}` do not count. */
export function typedPrices(doc: ContentDoc): { sectionIndex: number | null; sample: string }[] {
  const out: { sectionIndex: number | null; sample: string }[] = [];
  const check = (value: unknown, idx: number | null) => {
    for (const [, t] of textLeaves(value)) {
      const m = TYPED_PRICE.exec(t);
      if (m) out.push({ sectionIndex: idx, sample: m[0] });
    }
  };
  (doc.sections ?? []).forEach((s, i) => check(s, i));
  check(withoutSections(doc), null);
  return out;
}

const blank = (v: unknown) => typeof v !== "string" || !v.trim();

export function requiredProblems(
  doc: ContentDoc,
): { sectionIndex: number | null; field: string }[] {
  const out: { sectionIndex: number | null; field: string }[] = [];
  if (blank(doc.title)) out.push({ sectionIndex: null, field: "title" });
  if (blank(doc.seo?.title)) out.push({ sectionIndex: null, field: "seo.title" });
  if (blank(doc.seo?.description)) out.push({ sectionIndex: null, field: "seo.description" });
  (doc.sections ?? []).forEach((s, i) => {
    if (!s._key) out.push({ sectionIndex: i, field: "_key" });
    if (!s._type) out.push({ sectionIndex: i, field: "_type" });
    if (s._type === "hero" && blank(s.title)) out.push({ sectionIndex: i, field: "title" });
  });
  return out;
}

export interface PublishInput {
  /** Per language that would go live: the draft, and the live copy it replaces. */
  drafts: { locale: ContentLocale; draft: ContentDoc; published: ContentDoc | null }[];
  /** The page's other languages as they will stand (for the sections-match check). */
  standing: { locale: ContentLocale; doc: ContentDoc }[];
  targets: LinkTargets;
}

export function publishChecks(input: PublishInput): WebsiteCheck[] {
  const links: WebsiteCheckProblem[] = [];
  const required: WebsiteCheckProblem[] = [];
  const prices: WebsiteCheckProblem[] = [];
  for (const { locale, draft } of input.drafts) {
    const secs = draft.sections ?? [];
    const at = (i: number | null) => (i === null ? null : (secs[i] ?? null));
    for (const l of brokenLinks(collectLinks(draft), input.targets)) {
      const s = at(l.sectionIndex);
      links.push({
        locale,
        sectionKey: s?._key ?? null,
        sectionLabel: s ? sectionLabel(s) : null,
        code: "broken_link",
        subject: l.href,
      });
    }
    for (const r of requiredProblems(draft)) {
      const s = at(r.sectionIndex);
      required.push({
        locale,
        sectionKey: s?._key ?? null,
        sectionLabel: s ? sectionLabel(s) : null,
        code: "missing_field",
        subject: r.field,
      });
    }
    for (const p of typedPrices(draft)) {
      const s = at(p.sectionIndex);
      prices.push({
        locale,
        sectionKey: s?._key ?? null,
        sectionLabel: s ? sectionLabel(s) : null,
        code: "typed_price",
        subject: p.sample,
      });
    }
  }
  const langs: WebsiteCheckProblem[] = [];
  const seqs = input.standing.map((s) => ({
    locale: s.locale,
    types: (s.doc.sections ?? []).map((x) => x._type).join(","),
  }));
  const first = seqs[0];
  if (first)
    for (const s of seqs.slice(1))
      if (s.types !== first.types)
        langs.push({
          locale: s.locale,
          sectionKey: null,
          sectionLabel: null,
          code: "section_mismatch",
          subject: first.locale,
        });
  return [
    { id: "links", ok: links.length === 0, blocking: true, problems: links },
    { id: "required", ok: required.length === 0, blocking: true, problems: required },
    { id: "prices", ok: prices.length === 0, blocking: true, problems: prices },
    { id: "languages", ok: langs.length === 0, blocking: false, problems: langs },
  ];
}

export const canPublish = (checks: readonly WebsiteCheck[], languagesToPublish: number): boolean =>
  languagesToPublish > 0 && checks.every((c) => !c.blocking || c.ok);

// --- history -------------------------------------------------------------------------------------

export interface ContentTxMutation {
  kind: "create" | "createOrReplace" | "createIfNotExists" | "patch" | "delete";
  id: string;
  /** Top-level field names a patch touches; `document` for a whole-document write. */
  fields: string[];
}

export interface ContentTx {
  id: string;
  at: string;
  author: string | null;
  mutations: ContentTxMutation[];
}

/** What a transaction did to one document (base id), from its mutations. */
export function actionOf(tx: ContentTx, base: string): { action: VersionAction; fields: string[] } {
  const mine = tx.mutations.filter((m) => baseId(m.id) === base);
  const wrotePublished = mine.some((m) => !isDraftId(m.id) && m.kind !== "delete");
  const removedDraft = mine.some((m) => isDraftId(m.id) && m.kind === "delete");
  const wroteDraft = mine.some((m) => isDraftId(m.id) && m.kind !== "delete");
  const fields = [...new Set(mine.flatMap((m) => m.fields))].sort();
  if (wrotePublished) return { action: "published", fields };
  if (removedDraft && !wroteDraft) return { action: "draft_discarded", fields: [] };
  if (wroteDraft) return { action: "draft_saved", fields };
  return { action: "other", fields };
}

/** The top-level field a Sanity patch path starts with (`sections[_key=="x"].title` -> `sections`). */
export const topField = (path: string): string => path.split(/[.[]/)[0] ?? path;

// --- redirects -----------------------------------------------------------------------------------

export interface RedirectRow {
  id: string;
  from: string;
  to: string;
  status: 301 | 302;
  locales: boolean;
}

export const PATH_MAX = 300;

/** A `from` path: a site path, no query or hash, lower case, no locale prefix. Null = unacceptable. */
export function normalizeFrom(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s.startsWith("/") || s.length > PATH_MAX || /[?#]/.test(s)) return null;
  const p = normalizePath(s);
  return p && p !== "/" ? p : null;
}

/** A `to`: a site path (query and hash kept) or an absolute https address. Null = unacceptable. */
export function normalizeTo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > PATH_MAX * 2) return null;
  if (/^https:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== "https:" || !u.hostname.includes(".") || u.username || u.password)
        return null;
      return u.toString().replace(/\/$/, u.pathname === "/" && !u.search && !u.hash ? "" : "/");
    } catch {
      return null;
    }
  }
  if (!s.startsWith("/") || s.startsWith("//")) return null;
  const m = /^([^?#]*)([?#].*)?$/.exec(s);
  const base = normalizePath(m?.[1] || "/");
  const rest = m?.[2] ?? "";
  if (!base || !/^[A-Za-z0-9\-_.~%/?#=&+:,@!*'()]*$/.test(rest)) return null;
  return `${base}${rest}`;
}

/** The path part of a `to` (no query, hash or locale), or null when it leaves the site. */
export const toPath = (to: string): string | null =>
  to.startsWith("/") ? (normalizePath(to.split(/[?#]/)[0] || "/") ?? null) : null;

export interface RedirectAnalysis extends RedirectCheck {
  /** The redirect whose `from` is `to` and which closes the circle (loops only). */
  closesWith: RedirectRow | null;
  targetPublished: boolean;
}

/**
 * Follows `candidate` through `rows` (the candidate replaces the row with its `id`): a loop is a path
 * that comes back to a visited address; a chain is more than one hop; the end must be a live page or
 * an outside address.
 */
export function analyseRedirect(
  rows: readonly RedirectRow[],
  candidate: { id?: string; from: string; to: string },
  reaches: (path: string) => boolean,
): RedirectAnalysis {
  const map = new Map<string, RedirectRow>();
  for (const r of rows) if (r.id !== candidate.id && r.from !== candidate.from) map.set(r.from, r);
  const visited: string[] = [candidate.from];
  let current = candidate.to;
  let hops = 1;
  let last: RedirectRow | null = null;
  for (;;) {
    const p = toPath(current);
    if (p === null) break; // leaves the site
    if (p === candidate.from) {
      return {
        state: "loop",
        hops,
        finalTarget: null,
        suggestedTo: null,
        loopPath: [...visited, candidate.from],
        closesWith: last,
        targetPublished: true,
      };
    }
    const next = map.get(p);
    if (!next) break;
    if (visited.includes(p)) {
      // A loop that does not include the candidate: the stored data is already circular.
      return {
        state: "loop",
        hops,
        finalTarget: null,
        suggestedTo: null,
        loopPath: [...visited, p],
        closesWith: next,
        targetPublished: true,
      };
    }
    visited.push(p);
    last = next;
    current = next.to;
    hops++;
  }
  const finalPath = toPath(current);
  const published = finalPath === null ? true : reaches(finalPath);
  const state: RedirectCheck["state"] =
    hops > 1 ? "chain" : published ? "clean" : "target_not_published";
  return {
    state,
    hops,
    finalTarget: finalPath ?? current,
    suggestedTo: hops > 1 ? current : null,
    loopPath: [],
    closesWith: null,
    targetPublished: published,
  };
}

// --- CSV -----------------------------------------------------------------------------------------

export interface CsvRedirect {
  line: number;
  from: string;
  to: string;
  status: 301 | 302 | null;
}

export const IMPORT_MAX_ROWS = 500;

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const statusOfCell = (v: string | undefined): 301 | 302 | null => {
  const s = (v ?? "").trim().toLowerCase();
  if (!s || s === "301" || s === "permanent") return 301;
  if (s === "302" || s === "temporary") return 302;
  return null;
};

/** `from,to[,type]` per line (comma, semicolon or tab); a header line is skipped. */
export function parseRedirectCsv(csv: string): { rows: CsvRedirect[]; truncated: boolean } {
  const lines = csv.replace(/^﻿/, "").split(/\r?\n/);
  const probe = lines.find((l) => l.trim()) ?? "";
  const count = (d: string) => probe.split(d).length - 1;
  const delimiter = count("\t") > 0 ? "\t" : count(";") > count(",") ? ";" : ",";
  const rows: CsvRedirect[] = [];
  let truncated = false;
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const cells = splitCsvLine(raw, delimiter);
    const first = (cells[0] ?? "").toLowerCase();
    if (
      rows.length === 0 &&
      (first === "from" || first === "source") &&
      !(cells[0] ?? "").startsWith("/")
    )
      return;
    if (rows.length >= IMPORT_MAX_ROWS) {
      truncated = true;
      return;
    }
    rows.push({
      line: i + 1,
      from: cells[0] ?? "",
      to: cells[1] ?? "",
      status: statusOfCell(cells[2]),
    });
  });
  return { rows, truncated };
}

export interface ImportRowJudged {
  line: number;
  from: string;
  to: string;
  status: 301 | 302;
  state: "ready" | "exists" | "loop" | "invalid" | "repeated_in_file";
}

/** Judges every row against the stored redirects and the rows above it in the file. */
export function judgeImport(
  csvRows: readonly CsvRedirect[],
  existing: readonly RedirectRow[],
  reaches: (path: string) => boolean,
): ImportRowJudged[] {
  const stored = new Set(existing.map((r) => r.from));
  const seen = new Set<string>();
  const virtual: RedirectRow[] = [...existing];
  const out: ImportRowJudged[] = [];
  for (const r of csvRows) {
    const from = normalizeFrom(r.from);
    const to = normalizeTo(r.to);
    const status = r.status ?? 301;
    const bad =
      from === null || to === null || r.status === null || (to !== null && toPath(to) === from);
    if (bad) {
      out.push({ line: r.line, from: r.from, to: r.to, status, state: "invalid" });
      continue;
    }
    if (stored.has(from)) {
      out.push({ line: r.line, from, to, status, state: "exists" });
      continue;
    }
    if (seen.has(from)) {
      out.push({ line: r.line, from, to, status, state: "repeated_in_file" });
      continue;
    }
    seen.add(from);
    const a = analyseRedirect(virtual, { from, to }, reaches);
    if (a.state === "loop") {
      out.push({ line: r.line, from, to, status, state: "loop" });
      continue;
    }
    virtual.push({ id: `import:${r.line}`, from, to, status, locales: true });
    out.push({ line: r.line, from, to, status, state: "ready" });
  }
  return out;
}

/** The tab counts of the Pages list (and the overview): one reading of the groups, wherever it is shown. */
export function countsOf(
  groups: readonly PageGroup[],
  scheduled: ReadonlySet<string>,
): WebsitePageCounts {
  let changes = 0;
  let missing = 0;
  let drafts = 0;
  let sched = 0;
  for (const g of groups) {
    const f = factsOf(g);
    if (f.changesWaiting) changes++;
    if (f.missing.length > 0) missing++;
    if (f.neverPublished && g.docs.en.draft) drafts++;
    if (scheduled.has(pageKey(g.type, g.slug))) sched++;
  }
  return { all: groups.length, changes, missingLanguage: missing, scheduled: sched, drafts };
}
