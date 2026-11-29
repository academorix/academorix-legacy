import type {
  AcademyPlanId,
  SiteChanges,
  SiteDocumentV2,
  SiteLocale,
  SitePageV2,
  SiteSectionV2,
} from "@academorix/domain";

import { LANGUAGES } from "./languages.ts";

/*
 * The pure parts of Settings, Publish, History and Start in the Website editor (canvas
 * EditorSettings, EditorPublish, EditorHistory, EditorStart): texts not translated yet, the change
 * list in words grouped by page, the generated pages' counts, the own-domain add-on line from the
 * price book, and a version compared with what is live. No imports at runtime (types only), so
 * `scripts/__tests__/website-publish.test.mjs` runs this file directly.
 */

// --- texts not translated yet --------------------------------------------------------------------

/** Where an untranslated text sits: a section, a page, or a part of the site's frame. */
export type MissingPlace =
  | { type: "section"; pageId: string; sectionId: string }
  | { type: "page"; pageId: string }
  | { type: "frame"; part: "header" | "footer" | "announcement" | "seo" };

export interface MissingText {
  place: MissingPlace;
  /** The field's own key (`title`, `question`, `label`), for its name in words. */
  field: string;
}

const LOCALES = new Set(LANGUAGES.map((l) => l.code));

const isText = (v: unknown): v is Record<string, string> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.keys(v).length > 0 &&
  Object.entries(v).every(([k, s]) => LOCALES.has(k) && typeof s === "string");

/** Walk a value; for every per-language text written in `from` and not in `to`, call `hit`. */
function walk(
  v: unknown,
  from: SiteLocale,
  to: SiteLocale,
  key: string,
  hit: (field: string) => void,
): void {
  if (isText(v)) {
    if (v[from]?.trim() && !v[to]?.trim()) hit(key);
    return;
  }
  if (Array.isArray(v)) for (const x of v) walk(x, from, to, key, hit);
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      // Who is in a picture and who recorded a permission are not words visitors read.
      if (k === "athletes" || k === "permission" || k === "ref") continue;
      walk(x, from, to, k, hit);
    }
}

/**
 * Every text written in the default language and missing in `locale`: visitors reading that
 * language see the default instead. Hidden pages and sections are skipped (nobody sees them).
 */
export function missingTranslations(doc: SiteDocumentV2, locale: SiteLocale): MissingText[] {
  const d = doc.defaultLocale;
  if (locale === d) return [];
  const out: MissingText[] = [];
  const frame = (part: "header" | "footer" | "announcement" | "seo", v: unknown) =>
    walk(v, d, locale, part, (field) => out.push({ place: { type: "frame", part }, field }));
  if (doc.announcement && !doc.announcement.hidden) frame("announcement", doc.announcement);
  frame("header", doc.header);
  frame("footer", doc.footer);
  frame("seo", doc.seo);
  for (const p of doc.pages) {
    if (p.hidden) continue;
    walk({ title: p.title, seo: p.seo }, d, locale, "title", (field) =>
      out.push({ place: { type: "page", pageId: p.id }, field }),
    );
    for (const s of p.sections) {
      if (s.hidden) continue;
      walk(s, d, locale, s.kind, (field) =>
        out.push({ place: { type: "section", pageId: p.id, sectionId: s.id }, field }),
      );
    }
  }
  return out;
}

/** One language of the site and how ready its pages are. */
export interface LanguageReadiness {
  locale: SiteLocale;
  /** Every text written in the default language has this language too. */
  ready: boolean;
  missing: MissingText[];
  /** How many pages and frame parts have a text missing here. */
  places: number;
}

/**
 * Readiness of every language the site offers except the default (always ready: every required
 * text is written in it). A language that is not ready shows the default language for what is
 * missing, never an empty page, so this is a note and not a block.
 */
export function languageReadiness(doc: SiteDocumentV2): LanguageReadiness[] {
  return doc.locales
    .filter((l) => l !== doc.defaultLocale)
    .map((locale) => {
      const missing = missingTranslations(doc, locale);
      return {
        locale,
        ready: missing.length === 0,
        missing,
        places: missingByPlace(missing).length,
      };
    });
}

/** The same, grouped by place in document order, with a count per place. */
export function missingByPlace(
  list: readonly MissingText[],
): { place: MissingPlace; fields: string[] }[] {
  const out: { place: MissingPlace; fields: string[] }[] = [];
  const keyOf = (p: MissingPlace) =>
    p.type === "section" ? `s:${p.sectionId}` : p.type === "page" ? `p:${p.pageId}` : `f:${p.part}`;
  const at = new Map<string, number>();
  for (const m of list) {
    const k = keyOf(m.place);
    const i = at.get(k);
    if (i === undefined) {
      at.set(k, out.length);
      out.push({ place: m.place, fields: [m.field] });
    } else out[i]!.fields.push(m.field);
  }
  return out;
}

// --- the change list in words (Publish, History) ---------------------------------------------------

export type ChangeKind = "added" | "changed" | "removed";

/** One line of the list: pages of one kind, or sections of one kind on one page. */
export type ChangeLine =
  | { type: "design" }
  | { type: "page"; kind: ChangeKind; ids: string[] }
  | { type: "section"; kind: ChangeKind; ids: string[]; pageId: string | null }
  | { type: "settings"; keys: string[] };

/**
 * `siteChanges` as the lines the boards show: changed pages first, then new and removed pages,
 * then the sections of each page (new, changed, removed), then site settings. Sections are
 * grouped by the page they are on (in `after`, or in `before` when removed).
 */
export function changeLines(
  c: SiteChanges,
  before: SiteDocumentV2 | null,
  after: SiteDocumentV2,
  newDesign = false,
): ChangeLine[] {
  const lines: ChangeLine[] = newDesign ? [{ type: "design" }] : [];
  for (const kind of ["changed", "added", "removed"] as const)
    if (c.pages[kind].length) lines.push({ type: "page", kind, ids: [...c.pages[kind]] });
  const pageOf = (doc: SiteDocumentV2 | null, id: string) =>
    doc?.pages.find((p) => p.sections.some((s) => s.id === id))?.id ?? null;
  for (const kind of ["added", "changed", "removed"] as const) {
    const byPage = new Map<string | null, string[]>();
    for (const id of c.sections[kind]) {
      const page = kind === "removed" ? pageOf(before, id) : pageOf(after, id);
      byPage.set(page, [...(byPage.get(page) ?? []), id]);
    }
    for (const [pageId, ids] of byPage) lines.push({ type: "section", kind, ids, pageId });
  }
  if (c.settings.length) lines.push({ type: "settings", keys: [...c.settings] });
  return lines;
}

/** How many things a change list names (the "7 differences" count). */
export const changeCountOf = (lines: readonly ChangeLine[]): number =>
  lines.reduce(
    (n, l) => n + (l.type === "design" ? 1 : l.type === "settings" ? l.keys.length : l.ids.length),
    0,
  );

// --- generated pages --------------------------------------------------------------------------------

/** How many distinct records the document's sections of a kind choose (a page each). */
export function chosenCount(doc: SiteDocumentV2, kind: "branches" | "programmes"): number {
  const refs = new Set<string>();
  for (const p of doc.pages)
    for (const s of p.sections)
      if (s.kind === kind && !s.hidden)
        for (const c of (s as SiteSectionV2 & { items: { ref: string }[] }).items ?? [])
          refs.add(c.ref);
  return refs.size;
}

/** The page the academy wrote at a path, if any (it wins over the generated one). */
export const pageAtPath = (doc: SiteDocumentV2, path: string): SitePageV2 | null =>
  doc.pages.find((p) => p.path === path) ?? null;

// --- the own-domain add-on line (price book) ---------------------------------------------------------

/** = the price book's `AddOnOnPlan` (types only, so this file stays import-free at runtime). */
export type AddOnStanding =
  | { kind: "included" }
  | { kind: "price"; amount: Readonly<Record<string, number>> }
  | { kind: "contract" }
  | { kind: "not_sold" };

export type OwnDomainLine =
  | { kind: "included" }
  | { kind: "price"; amountMinor: number; currency: string; everyPlan: boolean }
  | { kind: "contract" }
  | { kind: "not_sold" }
  | { kind: "unknown" };

/**
 * What the domain row says about the Own domain add-on, read from the price book only: on the
 * academy's plan when it is known, else the one price every plan shares, else nothing (never a
 * price the book does not hold for this academy).
 */
export function ownDomainLine(
  perPlan: Readonly<Record<AcademyPlanId, AddOnStanding>>,
  plan: AcademyPlanId | null,
  currency: string,
): OwnDomainLine {
  const price = (s: AddOnStanding | undefined, everyPlan: boolean): OwnDomainLine => {
    if (!s) return { kind: "unknown" };
    if (s.kind !== "price") return { kind: s.kind };
    const amountMinor = s.amount[currency];
    return typeof amountMinor === "number" && Number.isInteger(amountMinor)
      ? { kind: "price", amountMinor, currency, everyPlan }
      : { kind: "unknown" };
  };
  const all = Object.values(perPlan) as AddOnStanding[];
  const same =
    all.length > 0 &&
    all.every(
      (s) =>
        s.kind === "price" &&
        all[0]!.kind === "price" &&
        s.amount[currency] === all[0]!.amount[currency],
    );
  if (plan) return price(perPlan[plan], same);
  return same ? price(all[0], true) : { kind: "unknown" };
}

// --- a version compared with what is live (History) ---------------------------------------------------

/** One row of the comparison: what it is, how it was in the version, how it is live. */
export type CompareValue =
  | { type: "absent" }
  | { type: "text"; text: string }
  | { type: "items"; count: number }
  | { type: "hidden" }
  | { type: "same" }
  | { type: "on" }
  | { type: "off" }
  | { type: "list"; values: string[] };

export interface CompareRow {
  /** Group: a page id, "pages", or "settings". */
  group: string;
  /** The thing: a section id, a page id, or a setting key. */
  id: string;
  what: "section" | "page" | "setting";
  /** The section's kind (for its name), when `what` is "section". */
  kind?: string;
  version: CompareValue;
  live: CompareValue;
  changed: boolean;
}

const headingOf = (s: SiteSectionV2, lang: SiteLocale, d: SiteLocale): string => {
  const t = (s as { title?: Record<string, string> }).title;
  return (t?.[lang] || t?.[d] || "").trim();
};

const itemsOf = (s: SiteSectionV2): number | null => {
  const items = (s as { items?: unknown[] }).items;
  return Array.isArray(items) ? items.length : null;
};

const canonical = (v: unknown): string => {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(",")}}`;
};

function sectionValue(s: SiteSectionV2 | undefined, lang: SiteLocale, d: SiteLocale): CompareValue {
  if (!s) return { type: "absent" };
  if (s.hidden) return { type: "hidden" };
  const n = itemsOf(s);
  if (n !== null) return { type: "items", count: n };
  const h = headingOf(s, lang, d);
  return h ? { type: "text", text: h } : { type: "same" };
}

/**
 * A kept version against what is live, section by section (grouped by page), then pages, then
 * the site settings the boards name (languages, search title). `all` keeps unchanged rows too
 * ("Everything"); otherwise only differences.
 */
export function compareVersions(
  version: SiteDocumentV2,
  live: SiteDocumentV2 | null,
  lang: SiteLocale,
  all = false,
): CompareRow[] {
  const d = version.defaultLocale;
  const rows: CompareRow[] = [];
  const push = (r: CompareRow) => {
    if (all || r.changed) rows.push(r);
  };
  const liveSections = new Map(
    (live?.pages ?? []).flatMap((p) => p.sections.map((s) => [s.id, { page: p.id, s }] as const)),
  );
  const verSections = new Map(
    version.pages.flatMap((p) => p.sections.map((s) => [s.id, { page: p.id, s }] as const)),
  );
  const pageIds = [
    ...new Set([...(live?.pages ?? []).map((p) => p.id), ...version.pages.map((p) => p.id)]),
  ];
  for (const pid of pageIds) {
    const ids = [
      ...new Set([
        ...[...liveSections].filter(([, v]) => v.page === pid).map(([id]) => id),
        ...[...verSections].filter(([, v]) => v.page === pid).map(([id]) => id),
      ]),
    ];
    for (const id of ids) {
      const a = verSections.get(id);
      const b = liveSections.get(id);
      // A section moved to another page is listed under the page it is on live.
      if ((b ? b.page : a?.page) !== pid) continue;
      const section = a?.s ?? b?.s;
      if (!section) continue;
      const changed = canonical(a?.s ?? null) !== canonical(b?.s ?? null);
      const kind = section.kind;
      push({
        group: pid,
        id,
        what: "section",
        kind,
        version: sectionValue(a?.s, lang, d),
        live: sectionValue(b?.s, lang, d),
        changed,
      });
    }
  }
  const shell = (p: SitePageV2 | undefined) =>
    p ? canonical({ path: p.path, title: p.title, hidden: !!p.hidden, seo: p.seo ?? {} }) : "";
  for (const pid of pageIds) {
    const a = version.pages.find((p) => p.id === pid);
    const b = live?.pages.find((p) => p.id === pid);
    const title = (p: SitePageV2) => p.title[lang] || p.title[d] || p.path;
    push({
      group: "pages",
      id: pid,
      what: "page",
      version: a
        ? a.hidden
          ? { type: "hidden" }
          : { type: "text", text: title(a) }
        : { type: "absent" },
      live: b
        ? b.hidden
          ? { type: "hidden" }
          : { type: "text", text: title(b) }
        : { type: "absent" },
      changed: shell(a) !== shell(b),
    });
  }
  const langs = (doc: SiteDocumentV2 | null): CompareValue =>
    doc ? { type: "list", values: [...doc.locales] } : { type: "absent" };
  push({
    group: "settings",
    id: "locales",
    what: "setting",
    version: langs(version),
    live: langs(live),
    changed: canonical(version.locales) !== canonical(live?.locales ?? null),
  });
  const seoTitle = (doc: SiteDocumentV2 | null): CompareValue => {
    const t = doc?.seo?.title;
    const s = (t?.[lang] || t?.[d] || "").trim();
    return s ? { type: "text", text: s } : { type: "absent" };
  };
  push({
    group: "settings",
    id: "seoTitle",
    what: "setting",
    version: seoTitle(version),
    live: seoTitle(live),
    changed: canonical(version.seo?.title ?? null) !== canonical(live?.seo?.title ?? null),
  });
  for (const k of ["design", "announcement", "header", "footer", "generated"] as const) {
    const changed = canonical(version[k] ?? null) !== canonical(live?.[k] ?? null);
    push({
      group: "settings",
      id: k,
      what: "setting",
      version: { type: "same" },
      live: { type: "same" },
      changed,
    });
  }
  return rows;
}
