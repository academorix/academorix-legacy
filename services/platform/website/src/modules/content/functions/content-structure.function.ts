// Academorix file contract:
// Purpose: Pure rules for the navigation documents: link collection and classification, structure view, link problems and draft comparison.
// Boundary: what content-structure.function declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { sameJson } from "../../site_control/functions/canonical.function";
import {
  brokenLinks,
  classifyHref,
  collectLinks,
  isLocale,
  LOCALES,
  type FoundLink,
  type LinkTargets,
} from "./content-rule.function";
import type {
  ContentLocale,
  HeaderLabels,
  StructureChange,
  StructureEdit,
  StructureGroup,
  StructureLinkCheck,
  StructurePage,
  StructureProblem,
  StructureTopic,
  StructureWarning,
} from "../../../../content-wire";

/*
 * The site structure, read from and written to the content engine's `navigation` documents (one per
 * language: `navigation-en`, `navigation-ar`, `navigation-ru`). The tree Ops shows is derived from
 * `menus[]` (groups and the pages in them) and `productBar[]` (topics, header button per page);
 * previous / next follow the order of a menu's pages. Pure: documents in, documents out.
 */

export interface NavLink {
  label?: string;
  href?: string;
}
export interface NavBarTopicDoc {
  label?: string;
  id?: string;
  href?: string;
  coming?: boolean;
  external?: boolean;
}
export interface NavBarDoc {
  href: string;
  name?: string;
  group?: string;
  groupLabel?: string;
  siblings?: { name?: string; href?: string; coming?: boolean; brief?: string }[];
  seeAll?: { name?: string; href?: string };
  topics?: NavBarTopicDoc[];
  menu?: string;
  headerCta?: NavLink;
  barCta?: NavLink;
  [k: string]: unknown;
}
export interface NavItemDoc {
  title?: string;
  href?: string;
  [k: string]: unknown;
}
export interface NavGroupDoc {
  key?: string;
  title?: string;
  items?: NavItemDoc[];
  [k: string]: unknown;
}
export interface NavMenuDoc {
  key: string;
  title?: string;
  href?: string;
  groups?: NavGroupDoc[];
  [k: string]: unknown;
}
export interface NavDoc {
  _id: string;
  _type: string;
  _rev?: string;
  _updatedAt?: string;
  language?: string;
  menus?: NavMenuDoc[];
  footer?: unknown[];
  footerLinks?: NavLink[];
  legal?: NavItemDoc[];
  productBar?: NavBarDoc[];
  ctas?: Record<string, NavLink>;
  [k: string]: unknown;
}

export type NavDocs = Record<ContentLocale, NavDoc | null>;

/** The path of an internal href (no locale, query or hash), or null. */
const pathOfHref = (href: string | undefined): string | null => {
  if (!href) return null;
  const c = classifyHref(href);
  return c.kind === "internal" ? c.path : null;
};
const same = (a: string | undefined, b: string | undefined) => {
  const x = pathOfHref(a);
  return x !== null && x === pathOfHref(b);
};

/**
 * The languages whose header button label an editor writes in Ops (en, ar, ru). The other twelve
 * navigation documents (`navigation-<language>`) are read for their product bars and links but their
 * labels are not edited here: they keep their own words.
 */
export type LabelLocale = "en" | "ar" | "ru";
export const LABEL_LOCALES: readonly LabelLocale[] = ["en", "ar", "ru"];

export const navDocId = (l: ContentLocale) => `navigation-${l}`;

// --- reading -------------------------------------------------------------------------------------

interface MenuPage {
  href: string;
  title: string;
}

function menuPages(m: NavMenuDoc): MenuPage[] {
  const seen = new Set<string>();
  const out: MenuPage[] = [];
  for (const g of m.groups ?? [])
    for (const it of g.items ?? []) {
      const p = pathOfHref(it.href);
      if (p === null || seen.has(p)) continue;
      seen.add(p);
      out.push({ href: it.href ?? p, title: it.title ?? p });
    }
  if (out.length === 0 && m.href && pathOfHref(m.href) !== null)
    out.push({ href: m.href, title: m.title ?? m.href });
  return out;
}

const barOf = (doc: NavDoc | null, href: string): NavBarDoc | undefined =>
  doc?.productBar?.find((b) => same(b.href, href));

function topicOf(t: NavBarTopicDoc): StructureTopic {
  return {
    label: t.label ?? "",
    id: t.id ?? null,
    href: t.href ?? null,
    coming: !!t.coming,
  };
}

export function barLinks(bar: NavBarDoc): string[] {
  return [
    ...(bar.siblings ?? []).map((s) => s.href),
    bar.seeAll?.href,
    ...(bar.topics ?? []).map((t) => t.href),
    bar.headerCta?.href,
    bar.barCta?.href,
  ].filter((x): x is string => typeof x === "string" && !!x);
}

export function structureOf(docs: NavDocs, targets: LinkTargets): StructureGroup[] {
  const en = docs.en;
  return (en?.menus ?? []).map((m) => {
    const pages = menuPages(m);
    const out: StructurePage[] = pages.map((p, i) => {
      const bar = barOf(en, p.href);
      const labels: HeaderLabels = { en: null, ar: null, ru: null };
      for (const l of LABEL_LOCALES) labels[l] = barOf(docs[l], p.href)?.headerCta?.label ?? null;
      const cta = bar?.headerCta;
      const hasCta = !!cta || LABEL_LOCALES.some((l) => labels[l] !== null);
      const links = bar ? barLinks(bar) : [];
      const broken = links.filter((h) => {
        const c = classifyHref(h);
        return (
          c.kind === "internal" &&
          brokenLinks([{ href: h, sectionIndex: null, path: "", label: null }], targets).length > 0
        );
      }).length;
      return {
        href: p.href,
        name: p.title,
        hasBar: !!bar,
        topics: (bar?.topics ?? []).map(topicOf),
        previous: i > 0 ? pages[i - 1]!.href : null,
        next: i < pages.length - 1 ? pages[i + 1]!.href : null,
        headerCta: hasCta ? { labels, href: cta?.href ?? null } : null,
        links: links.length,
        brokenLinks: broken,
      };
    });
    return {
      key: m.key,
      label: m.title ?? m.key,
      kind: m.groups && m.groups.length > 0 ? ("menu" as const) : ("single" as const),
      pages: out,
    };
  });
}

/** Where a link sits: `menu:<key>`, `footer`, `menu-foot`, `legal`, `bar:<href>`, `cta`. */
function whereOf(path: string, doc: NavDoc): string {
  const menu = /^menus\[(\d+)\]/.exec(path);
  if (menu) return `menu:${doc.menus?.[Number(menu[1])]?.key ?? menu[1]}`;
  const bar = /^productBar\[(\d+)\]/.exec(path);
  if (bar) return `bar:${doc.productBar?.[Number(bar[1])]?.href ?? bar[1]}`;
  if (path.startsWith("footerLinks")) return "menu-foot";
  if (path.startsWith("footer")) return "footer";
  if (path.startsWith("legal")) return "legal";
  if (path.startsWith("ctas")) return "cta";
  return path.split(/[.[]/)[0] ?? path;
}

export function linkProblems(
  doc: NavDoc,
  targets: LinkTargets,
): { links: number; problems: StructureProblem[] } {
  const found: FoundLink[] = collectLinks(doc);
  const internal = found.filter((l) => classifyHref(l.href).kind === "internal");
  const problems: StructureProblem[] = brokenLinks(found, targets).map((l) => ({
    code: "broken_link" as const,
    where: whereOf(l.path, doc),
    label: l.label,
    href: l.href,
    blocking: true,
  }));
  return { links: internal.length, problems };
}

/** A page in a menu group that has no product bar while another page of the group has one. */
export function barWarnings(docs: NavDocs): StructureWarning[] {
  const en = docs.en;
  const out: StructureWarning[] = [];
  const seen = new Set<string>();
  for (const m of en?.menus ?? []) {
    const pages = menuPages(m);
    if (!pages.some((p) => barOf(en, p.href))) continue;
    for (const p of pages)
      if (!barOf(en, p.href) && !seen.has(p.href)) {
        seen.add(p.href);
        out.push({ code: "no_product_bar", href: p.href, name: p.title });
      }
  }
  return out;
}

export function checkStructure(docs: NavDocs, targets: LinkTargets, now: Date): StructureLinkCheck {
  let links = 0;
  const problems: StructureProblem[] = [];
  const seen = new Set<string>();
  for (const l of LOCALES) {
    const d = docs[l];
    if (!d) continue;
    const r = linkProblems(d, targets);
    if (l === "en") links = r.links;
    for (const p of r.problems) {
      const k = `${p.where}|${p.href}`;
      if (seen.has(k)) continue;
      seen.add(k);
      problems.push(p);
    }
  }
  return { checkedAt: now.toISOString(), links, problems, warnings: barWarnings(docs) };
}

// --- editing -------------------------------------------------------------------------------------

export interface EditResult {
  docs: NavDocs;
  /** Locales whose document changed. */
  touched: ContentLocale[];
  /** Plain problems with an edit (the page does not exist, an unknown menu...). */
  errors: {
    edit: number;
    code: "page_not_found" | "menu_not_found" | "bar_exists" | "bar_not_found" | "invalid";
  }[];
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function topicDoc(t: StructureTopic): NavBarTopicDoc {
  return {
    label: t.label,
    ...(t.id ? { id: t.id } : {}),
    ...(t.href ? { href: t.href } : {}),
    ...(t.coming ? { coming: true } : {}),
  };
}

/** Applies the edits to copies of the documents. A document stays untouched when no edit reaches it. */
export function applyEdits(input: NavDocs, edits: readonly StructureEdit[]): EditResult {
  const docs = Object.fromEntries(
    LOCALES.map((l) => [l, input[l] ? clone(input[l]) : null]),
  ) as NavDocs;
  const touched = new Set<ContentLocale>();
  const errors: EditResult["errors"] = [];
  edits.forEach((e, i) => {
    const err = (code: EditResult["errors"][number]["code"]) => errors.push({ edit: i, code });
    if (e.op === "set_topics") {
      const bar = barOf(docs.en, e.href);
      if (!bar) return err("bar_not_found");
      if (!Array.isArray(e.topics) || e.topics.some((t) => !t.label.trim() || t.label.length > 60))
        return err("invalid");
      bar.topics = e.topics.map(topicDoc);
      touched.add("en");
    } else if (e.op === "set_header_cta") {
      let any = false;
      for (const l of LABEL_LOCALES) {
        const bar = barOf(docs[l], e.href);
        const label = e.labels?.[l];
        if (!bar || label === undefined) continue;
        if (label !== null && (!label.trim() || label.length > 60)) return err("invalid");
        const target = e.goesTo === undefined ? bar.headerCta?.href : (e.goesTo ?? undefined);
        if (label === null) delete bar.headerCta;
        else bar.headerCta = { label, ...(target ? { href: target } : {}) };
        touched.add(l);
        any = true;
      }
      if (!any) return err("bar_not_found");
      // A new target applies to every language that already has a button, even without a new label.
      if (e.goesTo !== undefined)
        for (const l of LOCALES) {
          const bar = barOf(docs[l], e.href);
          const written = (LABEL_LOCALES as readonly string[]).includes(l)
            ? e.labels?.[l as LabelLocale] !== undefined
            : false;
          if (bar?.headerCta && !written) {
            if (e.goesTo === null) delete bar.headerCta.href;
            else bar.headerCta.href = e.goesTo;
            touched.add(l);
          }
        }
    } else if (e.op === "move") {
      let found = false;
      for (const l of LOCALES) {
        const doc = docs[l];
        const menu = doc?.menus?.find((m) => m.key === e.menu);
        if (!doc || !menu) continue;
        const groups = menu.groups ?? [];
        let moved: NavItemDoc | undefined;
        for (const g of groups) {
          const idx = (g.items ?? []).findIndex((it) => same(it.href, e.href));
          if (idx >= 0) {
            moved = g.items!.splice(idx, 1)[0];
            break;
          }
        }
        if (!moved) continue;
        found = true;
        let placed = false;
        if (e.after) {
          for (const g of groups) {
            const idx = (g.items ?? []).findIndex((it) => same(it.href, e.after ?? undefined));
            if (idx >= 0) {
              g.items!.splice(idx + 1, 0, moved);
              placed = true;
              break;
            }
          }
        }
        if (!placed) {
          const g0 = groups[0];
          if (g0) (g0.items ??= []).unshift(moved);
        }
        touched.add(l);
      }
      if (!found)
        err(docs.en?.menus?.some((m) => m.key === e.menu) ? "page_not_found" : "menu_not_found");
    } else if (e.op === "start_bar" || e.op === "copy_bar") {
      const doc = docs.en;
      if (!doc) return err("page_not_found");
      if (barOf(doc, e.href)) return err("bar_exists");
      const menu = doc.menus?.find((m) => menuPages(m).some((p) => same(p.href, e.href)));
      if (!menu) return err("page_not_found");
      const page = menuPages(menu).find((p) => same(p.href, e.href))!;
      let created: NavBarDoc;
      if (e.op === "copy_bar") {
        const src = e.from ? barOf(doc, e.from) : undefined;
        if (!src) return err("bar_not_found");
        created = { ...clone(src), href: e.href, name: page.title };
        delete created.headerCta;
      } else {
        created = {
          href: e.href,
          name: page.title,
          group: menu.key,
          groupLabel: menu.title ?? menu.key,
          siblings: [],
          seeAll: {
            name: menu.title ?? menu.key,
            href: menu.href ?? menuPages(menu)[0]?.href ?? e.href,
          },
          topics: [],
          menu: menu.key,
        };
      }
      (doc.productBar ??= []).push(created);
      touched.add("en");
    }
  });
  return { docs, touched: [...touched], errors };
}

// --- changes -------------------------------------------------------------------------------------

/** What the draft changes against the published documents: moves, topics, header buttons, new bars. */
export function diffStructure(published: NavDocs, draft: NavDocs): StructureChange[] {
  const out: StructureChange[] = [];
  const pubEn = published.en;
  const drEn = draft.en;
  if (!drEn) return out;
  const order = (d: NavDoc | null, m: NavMenuDoc) => menuPages(m).map((p) => pathOfHref(p.href));
  for (const m of drEn.menus ?? []) {
    const was = pubEn?.menus?.find((x) => x.key === m.key);
    if (!was) continue;
    const a = order(pubEn, was);
    const b = order(drEn, m);
    if (sameJson(a, b)) continue;
    const pages = menuPages(m);
    pages.forEach((p, i) => {
      const path = pathOfHref(p.href);
      const before = a.indexOf(path);
      if (before < 0 || before === i) return;
      // A page counts as moved when its predecessor changed.
      const prevNow = i > 0 ? pathOfHref(pages[i - 1]!.href) : null;
      const prevWas = before > 0 ? a[before - 1] : null;
      if (prevNow !== prevWas)
        out.push({ kind: "moved", href: p.href, detail: i > 0 ? pages[i - 1]!.href : null });
    });
  }
  for (const bar of drEn.productBar ?? []) {
    const was = barOf(pubEn, bar.href);
    if (!was) {
      out.push({ kind: "bar_added", href: bar.href, detail: null });
      continue;
    }
    const a = was.topics ?? [];
    const b = bar.topics ?? [];
    for (const t of b) {
      const old = a.find((x) => (x.id && x.id === t.id) || (x.href && x.href === t.href));
      if (!old) out.push({ kind: "topic_added", href: bar.href, detail: t.label ?? null });
      else if (!sameJson(old, t))
        out.push({ kind: "topic_changed", href: bar.href, detail: t.label ?? null });
    }
    for (const t of a)
      if (!b.some((x) => (t.id && x.id === t.id) || (t.href && x.href === t.href)))
        out.push({ kind: "topic_removed", href: bar.href, detail: t.label ?? null });
  }
  const hrefs = new Set<string>();
  for (const l of LOCALES) for (const bar of draft[l]?.productBar ?? []) hrefs.add(bar.href);
  for (const href of hrefs)
    for (const l of LOCALES) {
      const now = barOf(draft[l], href)?.headerCta ?? null;
      const was = barOf(published[l], href)?.headerCta ?? null;
      const wasBar = !!barOf(published.en, href);
      if (wasBar && draft[l] && !sameJson(now, was))
        out.push({ kind: "header_changed", href, detail: l });
    }
  return out;
}

export const asNavLocale = (v: string | undefined): ContentLocale => (isLocale(v) ? v : "en");

/** Number of topics over every page's bar (English). */
export const barTopicCount = (doc: NavDoc | null): number =>
  (doc?.productBar ?? []).reduce((n, b) => n + (b.topics?.length ?? 0), 0);
