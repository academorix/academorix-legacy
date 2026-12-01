import type { SitePublishResult } from "@academorix/api";
import type {
  SiteChanges,
  SiteDocumentV2,
  SiteFormKind,
  SiteLink,
  SiteLocale,
  SitePageV2,
  SiteSectionKindV2,
  SiteSectionV2,
  SiteText,
} from "@academorix/domain";

/*
 * The Website editor's pure edits (plan sites-builder-2026-11-12 §3): pages, sections, undo /
 * redo, the preview address. Every edit returns a new document and never mutates; an edit that
 * can't apply (a missing id, a limit) returns the document unchanged, so the caller can always
 * push the answer onto the history.
 *
 * No imports at runtime: `scripts/__tests__/website-editor.test.mjs` runs this file directly. Limits come
 * in as arguments from `SITE_V2_LIMITS` (`@academorix/domain`).
 */

// --- kinds -----------------------------------------------------------------------------------

/**
 * The sections filled from the academy's records at render time (each item chosen by hand): the
 * domain's live kinds (coaches included) and the results of the teams chosen (competition).
 */
export const LIVE_KINDS = [
  "programmes",
  "schedule",
  "trials",
  "fees",
  "branches",
  "coaches",
  "results",
] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];
export const isLiveKind = (k: SiteSectionKindV2): k is LiveKind =>
  (LIVE_KINDS as readonly string[]).includes(k);

/** The section library, in the order it lists them (only kinds that exist; §3). */
export const LIBRARY_GROUPS: readonly { id: "content" | "live"; kinds: SiteSectionKindV2[] }[] = [
  {
    id: "content",
    kinds: [
      "hero",
      "text",
      "features",
      "numbers",
      "faq",
      "cta",
      "contact",
      "events",
      "gallery",
      "quotes",
      "news",
    ],
  },
  { id: "live", kinds: [...LIVE_KINDS] },
];

// --- text --------------------------------------------------------------------------------------

/** `t` with `lang` set to `value`; an emptied language is dropped, an empty text is `{}`. */
export function withText(t: SiteText | undefined, lang: SiteLocale, value: string): SiteText {
  const next: SiteText = { ...t };
  if (value === "") delete next[lang];
  else next[lang] = value;
  return next;
}

/** The first non-empty text of a section in `lang` (its heading, else its first line). */
export function sectionHeading(s: SiteSectionV2, lang: SiteLocale): string {
  const pick = (t: SiteText | undefined) => t?.[lang]?.trim() ?? "";
  const own = "title" in s ? pick(s.title as SiteText | undefined) : "";
  if (own) return own;
  if (s.kind === "text") return pick(s.body).split("\n")[0] ?? "";
  if (s.kind === "numbers") return pick(s.items[0]?.label);
  if (s.kind === "faq") return pick(s.items[0]?.question);
  if (s.kind === "features") return pick(s.items[0]?.title);
  return "";
}

// --- ids and paths ---------------------------------------------------------------------------

const ID = /^[a-z0-9_-]{2,24}$/;

/** Every page and section id in use (ids are unique across the whole document). */
export function usedIds(doc: SiteDocumentV2): Set<string> {
  return new Set(doc.pages.flatMap((p) => [p.id, ...p.sections.map((s) => s.id)]));
}

/**
 * The first free `<prefix>-<n>` id (`[a-z0-9_-]{2,24}`); the prefix is cut to fit. With a `tag`
 * (the shared live draft, plan §18.2: one per editor) it is `<prefix>-<tag><n>`, so two members
 * adding a section at the same moment never pick the same id. `taken` are ids the shared Yjs
 * document still holds that the rendered draft does not (an orphaned section whose page was
 * removed while it was being added): reusing one would bring that section back on a new page.
 */
export function freeId(
  doc: SiteDocumentV2,
  prefix: string,
  tag?: string,
  taken?: ReadonlySet<string>,
): string {
  const used = usedIds(doc);
  const base =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, tag ? 12 : 16) || "s";
  const mark = (tag ?? "").replace(/[^a-z0-9]/g, "").slice(0, 4);
  for (let n = 1; ; n++) {
    const id = `${base}-${mark}${n}`;
    if (!used.has(id) && !taken?.has(id) && ID.test(id)) return id;
  }
}

/** The first free `/page`, `/page-2` … path. */
export function freePath(doc: SiteDocumentV2): string {
  const used = new Set(doc.pages.map((p) => p.path));
  for (let n = 1; ; n++) {
    const p = n === 1 ? "/page" : `/page-${n}`;
    if (!used.has(p)) return p;
  }
}

/**
 * A path as it is typed: lowercase, spaces as hyphens, only `a-z 0-9 - /`, one leading slash
 * (`About Us` → `/about-us`). Half-typed paths (`/about-`) stay as typed; the save waits until
 * the safety check accepts them.
 */
export function cleanPath(input: string): string {
  const s = input
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9/-]/g, "")
    .replace(/\/{2,}/g, "/");
  return s.startsWith("/") ? s : `/${s}`;
}

export const isHome = (p: SitePageV2) => p.path === "/";

// --- new sections ------------------------------------------------------------------------------

export const newLink = (): SiteLink => ({ label: {}, href: "/" });

/**
 * A new section of `kind` with empty texts (the forms ask for them; nothing is invented). A form
 * section takes its form (`variant`: the free trial, registration or enquiry form).
 */
export function newSection(
  kind: SiteSectionKindV2,
  id: string,
  variant: SiteFormKind = "trial",
): SiteSectionV2 {
  switch (kind) {
    case "hero":
      return { id, kind, title: {}, background: "brand", layout: "start" };
    case "text":
      return { id, kind, body: {} };
    case "features":
      return { id, kind, items: [{ title: {}, body: {} }], tone: "plain" };
    case "numbers":
      return { id, kind, items: [{ value: {}, label: {} }] };
    case "faq":
      return { id, kind, items: [{ question: {}, answer: {} }] };
    case "cta":
      return { id, kind, title: {}, link: newLink(), tone: "brand" };
    case "contact":
      return { id, kind };
    case "events":
      return {
        id,
        kind,
        items: [{ type: "session", title: {}, startsAt: "", endsAt: "", venue: {}, address: {} }],
      };
    case "programmes":
    case "schedule":
    case "trials":
    case "fees":
    case "branches":
    case "coaches":
      return { id, kind, items: [] };
    case "gallery":
      return { id, kind, items: [] };
    case "quotes":
      return { id, kind, items: [] };
    case "news":
      return { id, kind, show: "latest" };
    case "results":
      return { id, kind, items: [] };
    case "video":
    case "map":
    case "social":
      return { id, kind, url: "" };
    case "download":
      return { id, kind, title: {}, file: null };
    case "openday":
      return { id, kind, date: "", title: {} };
    case "partners":
      return { id, kind, items: [] };
    case "form":
      return { id, kind, variant };
    case "app":
      return { id, kind };
  }
}

// --- finding things -------------------------------------------------------------------------

export interface SectionAt {
  pageIndex: number;
  index: number;
  page: SitePageV2;
  section: SiteSectionV2;
}

export function findSection(doc: SiteDocumentV2, id: string | null): SectionAt | null {
  if (!id) return null;
  for (const [pageIndex, page] of doc.pages.entries()) {
    const index = page.sections.findIndex((s) => s.id === id);
    if (index >= 0) return { pageIndex, index, page, section: page.sections[index]! };
  }
  return null;
}

const mapPage = (
  doc: SiteDocumentV2,
  pageId: string,
  f: (p: SitePageV2) => SitePageV2,
): SiteDocumentV2 => ({ ...doc, pages: doc.pages.map((p) => (p.id === pageId ? f(p) : p)) });

/** `list` with the item at `from` moved to `to` (both clamped); the same order = unchanged. */
export function arrayMove<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= list.length) return next;
  const at = Math.max(0, Math.min(list.length - 1, to));
  const [item] = next.splice(from, 1);
  next.splice(at, 0, item!);
  return next;
}

// --- page edits -------------------------------------------------------------------------------

/** A new empty page at the end (null at the page limit), with its id. */
export function addPage(
  doc: SiteDocumentV2,
  maxPages: number,
  tag?: string,
  taken?: ReadonlySet<string>,
): { doc: SiteDocumentV2; pageId: string } | null {
  if (doc.pages.length >= maxPages) return null;
  const pageId = freeId(doc, "page", tag, taken);
  return {
    doc: {
      ...doc,
      pages: [...doc.pages, { id: pageId, path: freePath(doc), title: {}, sections: [] }],
    },
    pageId,
  };
}

/**
 * A policy page (privacy, terms, cookies, refunds …) at its fixed `path`, titled in every language
 * the catalogue has, with one empty text section (the editor asks for the text before publishing)
 * and a footer link when the footer has room. Null when that path is taken or at the page limit.
 * The same page the retired classic editor added (`addPolicyPage` in `@academorix/domain`, v1).
 */
export function addPolicyPage(
  doc: SiteDocumentV2,
  policy: { path: string; title: SiteText },
  limits: { pages: number; menuLinks: number },
  tag?: string,
  taken?: ReadonlySet<string>,
): { doc: SiteDocumentV2; pageId: string } | null {
  if (doc.pages.length >= limits.pages || doc.pages.some((p) => p.path === policy.path))
    return null;
  const pageId = freeId(doc, "page", tag, taken);
  const withPage: SiteDocumentV2 = {
    ...doc,
    pages: [
      ...doc.pages,
      { id: pageId, path: policy.path, title: { ...policy.title }, sections: [] },
    ],
  };
  const sectionId = freeId(withPage, "text", tag, taken);
  const footer = doc.footer.links;
  const link =
    footer.length < limits.menuLinks && !footer.some((l) => l.href === policy.path)
      ? [...footer, { label: { ...policy.title }, href: policy.path }]
      : footer;
  return {
    doc: {
      ...withPage,
      footer: { ...doc.footer, links: link },
      pages: withPage.pages.map((p) =>
        p.id === pageId ? { ...p, sections: [newSection("text", sectionId)] } : p,
      ),
    },
    pageId,
  };
}

export function updatePage(
  doc: SiteDocumentV2,
  pageId: string,
  patch: Partial<Omit<SitePageV2, "id" | "sections">>,
): SiteDocumentV2 {
  return mapPage(doc, pageId, (p) => {
    // The home page keeps its path and stays visible: it is the site's front door.
    if (isHome(p)) {
      const { path: _path, hidden: _hidden, ...rest } = patch;
      return { ...p, ...rest };
    }
    return { ...p, ...patch };
  });
}

/** Remove a page; the home page is never removed. */
export function removePage(doc: SiteDocumentV2, pageId: string): SiteDocumentV2 {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page || isHome(page)) return doc;
  return { ...doc, pages: doc.pages.filter((p) => p.id !== pageId) };
}

export function movePage(doc: SiteDocumentV2, pageId: string, by: -1 | 1): SiteDocumentV2 {
  const i = doc.pages.findIndex((p) => p.id === pageId);
  if (i < 0) return doc;
  return { ...doc, pages: arrayMove(doc.pages, i, i + by) };
}

// --- section edits -------------------------------------------------------------------------

export function updateSection(
  doc: SiteDocumentV2,
  id: string,
  f: (s: SiteSectionV2) => SiteSectionV2,
): SiteDocumentV2 {
  const at = findSection(doc, id);
  if (!at) return doc;
  return mapPage(doc, at.page.id, (p) => ({
    ...p,
    sections: p.sections.map((s) => (s.id === id ? f(s) : s)),
  }));
}

/** Insert a new `kind` after `afterId` (or at the end of `pageId`); null at the limit. */
export function addSection(
  doc: SiteDocumentV2,
  pageId: string,
  kind: SiteSectionKindV2,
  afterId: string | null,
  maxSections: number,
  tag?: string,
  taken?: ReadonlySet<string>,
  variant?: SiteFormKind,
): { doc: SiteDocumentV2; id: string } | null {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page || page.sections.length >= maxSections) return null;
  const id = freeId(doc, kind, tag, taken);
  const after = afterId ? page.sections.findIndex((s) => s.id === afterId) : -1;
  const at = after >= 0 ? after + 1 : page.sections.length;
  const sections = [...page.sections];
  sections.splice(at, 0, newSection(kind, id, variant));
  return { doc: mapPage(doc, pageId, (p) => ({ ...p, sections })), id };
}

/** Move a section within its page to index `to`. */
export function moveSectionTo(doc: SiteDocumentV2, id: string, to: number): SiteDocumentV2 {
  const at = findSection(doc, id);
  if (!at || at.index === to) return doc;
  return mapPage(doc, at.page.id, (p) => ({ ...p, sections: arrayMove(p.sections, at.index, to) }));
}

export function moveSectionBy(doc: SiteDocumentV2, id: string, by: -1 | 1): SiteDocumentV2 {
  const at = findSection(doc, id);
  return at ? moveSectionTo(doc, id, at.index + by) : doc;
}

/**
 * A copy right after the original, with a fresh id and no anchor (null at the limit): the anchor
 * becomes the section's element id on the page (`s-<anchor>`), so two sections sharing one would
 * give the page a duplicate id and its `#anchor` links would only ever reach the first.
 */
export function duplicateSection(
  doc: SiteDocumentV2,
  id: string,
  maxSections: number,
  tag?: string,
  taken?: ReadonlySet<string>,
): { doc: SiteDocumentV2; id: string } | null {
  const at = findSection(doc, id);
  if (!at || at.page.sections.length >= maxSections) return null;
  const copyId = freeId(doc, at.section.kind, tag, taken);
  const { anchor: _anchor, ...rest } = structuredClone(at.section);
  const copy = { ...rest, id: copyId } as SiteSectionV2;
  const sections = [...at.page.sections];
  sections.splice(at.index + 1, 0, copy);
  return { doc: mapPage(doc, at.page.id, (p) => ({ ...p, sections })), id: copyId };
}

export function removeSection(doc: SiteDocumentV2, id: string): SiteDocumentV2 {
  const at = findSection(doc, id);
  if (!at) return doc;
  return mapPage(doc, at.page.id, (p) => ({
    ...p,
    sections: p.sections.filter((s) => s.id !== id),
  }));
}

export function setSectionHidden(doc: SiteDocumentV2, id: string, hidden: boolean): SiteDocumentV2 {
  return updateSection(doc, id, (s) => {
    const next = { ...s };
    if (hidden) next.hidden = true;
    else delete next.hidden;
    return next;
  });
}

// --- row actions -------------------------------------------------------------------------------

export type SectionAction = "up" | "down" | "duplicate" | "hide" | "show" | "remove";

/** One action of a row's ••• menu (the same list feeds its right-click menu). */
export interface RowAction {
  id: string;
  label: string;
  tone?: "danger";
}

/** A section row's actions in menu order: moves only where possible, Remove last (danger). */
export function sectionActions(
  s: SiteSectionV2,
  index: number,
  count: number,
  label: (a: SectionAction) => string,
): RowAction[] {
  const ids: SectionAction[] = [
    ...(index > 0 ? (["up"] as const) : []),
    ...(index < count - 1 ? (["down"] as const) : []),
    "duplicate",
    s.hidden ? "show" : "hide",
    "remove",
  ];
  return ids.map((id): RowAction =>
    id === "remove" ? { id, label: label(id), tone: "danger" } : { id, label: label(id) },
  );
}

// --- undo / redo -------------------------------------------------------------------------------

export interface History {
  past: SiteDocumentV2[];
  present: SiteDocumentV2;
  future: SiteDocumentV2[];
  /** What the last edit was (a field), so typing in one field is one undo step. */
  lastKey: string | null;
  lastAt: number;
}

/** Edits to the same field closer than this are one undo step. */
export const COALESCE_MS = 1000;
export const HISTORY_LIMIT = 100;

export const startHistory = (doc: SiteDocumentV2): History => ({
  past: [],
  present: doc,
  future: [],
  lastKey: null,
  lastAt: 0,
});

/**
 * `next` becomes the present. Successive edits with the same `key` within `COALESCE_MS` replace
 * the present instead of adding a step (one word typed = one undo, not one per letter). An edit
 * that changes nothing is dropped. A new edit clears redo.
 */
export function pushHistory(
  h: History,
  next: SiteDocumentV2,
  key: string | null,
  now: number,
): History {
  if (next === h.present) return h;
  const merge = key !== null && key === h.lastKey && now - h.lastAt < COALESCE_MS;
  return {
    past: merge ? h.past : [...h.past, h.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    lastKey: key,
    lastAt: now,
  };
}

export function undo(h: History): History {
  const prev = h.past.at(-1);
  if (!prev) return h;
  return {
    past: h.past.slice(0, -1),
    present: prev,
    future: [h.present, ...h.future],
    lastKey: null,
    lastAt: 0,
  };
}

export function redo(h: History): History {
  const [next, ...rest] = h.future;
  if (!next) return h;
  return { past: [...h.past, h.present], present: next, future: rest, lastKey: null, lastAt: 0 };
}

// --- size, change count ------------------------------------------------------------------------

/** The draft as stored, in bytes (UTF-8), for the 256 KB limit the server enforces. */
export const draftBytes = (doc: SiteDocumentV2): number =>
  new TextEncoder().encode(JSON.stringify(doc)).length;

/** How many things a publish would change (the top bar's "N unpublished changes"). */
export const changeCount = (c: SiteChanges): number =>
  [c.pages, c.sections].reduce(
    (n, l) => n + l.added.length + l.removed.length + l.changed.length,
    0,
  ) + c.settings.length;

// --- preview -----------------------------------------------------------------------------------

export type Device = "desktop" | "tablet" | "phone";
/** The width each device is drawn at; null = the whole preview column. */
export const DEVICE_WIDTH: Record<Device, number | null> = {
  desktop: null,
  tablet: 820,
  phone: 390,
};

export type PreviewSurface = "website" | "app" | "email" | "invoice";

/**
 * The academy site's origin for the preview iframe: an explicit origin (local development), else
 * `https://<slug>.<apex>`, or `https://<slug><apex>` on one DNS label when the apex starts with
 * "-" (staging's `-sites-staging.academorix.com` → `https://<slug>-sites-staging.academorix.com`,
 * ACA-2171; = siteSlugHost in services/platform/service-kit/site-hosts.ts). Null when neither is configured or the
 * slug isn't a host label.
 */
export function siteOrigin(
  slug: string | null | undefined,
  apex: string | null | undefined,
  override: string | null | undefined,
): string | null {
  if (override) {
    try {
      const origin = new URL(override).origin;
      // The frame is sandboxed with scripts and same-origin: framing the console's own origin
      // would let the page reach the console. Treated as "not set up".
      if (typeof window !== "undefined" && origin === window.location.origin) return null;
      return origin;
    } catch {
      return null;
    }
  }
  if (!slug || !apex || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)) return null;
  const join = apex.trim().startsWith("-");
  const host = apex.trim().replace(/^[.-]+|\.+$/g, "");
  if (!host) return null;
  if (!join) return `https://${slug}.${host}`;
  // The joined label must still be one DNS label (at most 63 characters).
  const label = `${slug}-${host.split(".")[0]}`;
  return label.length <= 63 && host.includes(".") ? `https://${slug}-${host}` : null;
}

/**
 * Which preview setting is missing when `siteOrigin` is null, so the editor can name it:
 * `apex` (neither VITE_SITES_APEX nor VITE_SITES_PREVIEW_ORIGIN is set), `origin`
 * (VITE_SITES_PREVIEW_ORIGIN is set but isn't an address) or `slug` (this academy has no valid
 * site name to put in front of the apex). Null when there is an origin.
 */
export type PreviewMissing = "apex" | "origin" | "slug";
export function previewMissing(
  slug: string | null | undefined,
  apex: string | null | undefined,
  override: string | null | undefined,
): PreviewMissing | null {
  if (siteOrigin(slug, apex, override)) return null;
  if (override) return "origin";
  if (!apex || !apex.trim().replace(/^[.-]+|\.+$/g, "")) return "apex";
  return "slug";
}

/**
 * The preview route on the sites Worker: `/~preview/<handle>/<path>`, with the language prefix
 * for any language but the site's default (`/ar/~preview/…`, the R1 path rule); the home page is
 * `/~preview/<handle>`, never with a trailing slash. The handle is a one-minute
 * stand-in minted from the preview token (`POST /marketing/site/v2/preview/view`); the token itself
 * never appears in a URL.
 */
export function previewUrl(
  origin: string,
  handle: string,
  lang: SiteLocale,
  defaultLocale: SiteLocale,
  path: string,
): string {
  const prefix = lang === defaultLocale ? "" : `/${lang}`;
  // The home page has no trailing slash (the sites Worker would answer 308 and load it twice);
  // `/~preview/:token` is a route of its own in apps/sites/renderer/next.config.mjs.
  const page = path.replace(/\/+$/, "");
  return `${origin}${prefix}/~preview/${encodeURIComponent(handle)}${page}`;
}

const SECTION_ID = /^[a-z0-9_-]{2,24}$/;

/**
 * Console → preview messages (the bridge looks sections up by `data-section`):
 *   select    the editor's selection, an id only (null clears)
 *   editing   the co-editing marks (lead decision A3; canvas EditorCoedit "Dalia is editing this
 *             section"): per section another member has selected, the first member's cast
 *             character (a cast id such as "char-zayd", picked from their public id by
 *             `defaultCastId`: a person never gets initials, ui.md entry J) and the sentence in
 *             the editor's language; an empty list clears every mark. Nothing else about the
 *             member travels (no id, no colour, no cursor), and the bridge writes the sentence as
 *             text only and the cast head as the console's own `/cast/<id>.webp`.
 */
export type ToPreview =
  | { source: "academorix-editor"; type: "select"; sectionId: string | null }
  | { source: "academorix-editor"; type: "editing"; marks: PreviewEditingMark[] };

/** One section's co-editing mark in the preview. */
export interface PreviewEditingMark {
  sectionId: string;
  /**
   * The first member's cast character, a cast id ("char-zayd"): their default character from
   * their public id, so the same face as their avatar in the editor. Never letters, never the id.
   */
  cast: string;
  /** "Dalia is editing this section", at most 120 characters. */
  label: string;
}

/** At most this many marks travel (a page has at most 20 sections). */
export const PREVIEW_MARKS_MAX = 20;

/**
 * The marks to send (pure): one per section another member has selected, members counted once
 * per section, in the order first seen. `say` writes the sentence from the members' first names
 * and how many more there are; `castOf` the avatar's cast character from the member's PUBLIC id
 * (`defaultCastId` from `@academorix/ui/web`), never from a name.
 */
export function previewEditingMarks(
  peers: readonly { userId: string; name: string; selection: readonly string[] }[],
  say: (names: string, more: number, count: number) => string,
  castOf: (publicId: string) => string,
  named = 2,
): PreviewEditingMark[] {
  const by = new Map<string, { userId: string; name: string }[]>();
  for (const p of peers)
    for (const id of p.selection) {
      if (!SECTION_ID.test(id)) continue;
      const list = by.get(id) ?? [];
      if (!list.some((x) => x.userId === p.userId)) list.push(p);
      by.set(id, list);
    }
  const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;
  return [...by.entries()].slice(0, PREVIEW_MARKS_MAX).map(([sectionId, on]) => ({
    sectionId,
    cast: castOf(on[0]?.userId ?? ""),
    label: say(
      on
        .slice(0, named)
        .map((p) => first(p.name))
        .join(", "),
      Math.max(0, on.length - named),
      on.length,
    ).slice(0, 120),
  }));
}

/** Preview → console messages. */
export type FromPreview =
  | { source: "academorix-preview"; type: "ready" }
  | { source: "academorix-preview"; type: "select"; sectionId: string }
  /** Escape was pressed inside the frame (the page cannot reach the editor's key handler). */
  | { source: "academorix-preview"; type: "academorix:escape" };

/** A preview message we accept, or null: the exact origin, the shape, and an id that is an id. */
export function readPreviewMessage(
  e: { origin: string; data: unknown },
  expectedOrigin: string,
): FromPreview | null {
  if (e.origin !== expectedOrigin) return null;
  const d = e.data as Record<string, unknown> | null;
  if (!d || typeof d !== "object" || d.source !== "academorix-preview") return null;
  if (d.type === "ready") return { source: "academorix-preview", type: "ready" };
  if (d.type === "academorix:escape")
    return { source: "academorix-preview", type: "academorix:escape" };
  if (d.type === "select" && typeof d.sectionId === "string" && SECTION_ID.test(d.sectionId))
    return { source: "academorix-preview", type: "select", sectionId: d.sectionId };
  return null;
}

// --- publish outcome ---------------------------------------------------------------------------

/** A translator: catalogue key, values. */
type Say = (key: string, values?: Record<string, string | number>) => string;

/**
 * What a brand problem reported by the server means, from its (English) text: the brand was
 * staged against an older brand, the plan has no branding, or something else. The wire carries
 * no code for a half result, so this reads the two known sentences and leaves the rest alone.
 */
export type BrandProblem = "stale" | "plan" | "other";
export function brandProblem(text: string): BrandProblem {
  if (/brand changed on the Branding page/i.test(text)) return "stale";
  if (/not included in this academy's plan/i.test(text)) return "plan";
  return "other";
}

/** The localised reason for a brand problem; the server's text only when it isn't a known one. */
function brandReason(text: string, say: Say): string {
  const kind = brandProblem(text);
  return kind === "other" ? text : say(`console.website.publish.problem.${kind}`);
}

/**
 * A site problem the server names in English, said in the member's language when the editor has
 * words for it (the wire carries no code for the problems inside a document): the app section
 * with every switch off. Anything else stays the server's text.
 */
export function siteReason(text: string, say: Say): string {
  if (/turn on a badge or the QR code/i.test(text))
    return say("console.website.publish.problem.appSwitches");
  return text;
}

/**
 * The toast for a publish answer, in one sentence: which half went through (site, brand). The
 * only half state the server produces is brand applied, site not published. The server's text is
 * English: a known brand problem is said in the member's language; anything else shows the
 * server's text as the detail.
 */
export function publishOutcome(
  r: SitePublishResult,
  say: Say,
): { tone: "success" | "warning" | "danger"; message: string } {
  const siteError = typeof r.site === "object" ? siteReason(r.site.error, say) : null;
  const brandError = typeof r.brand === "object" ? r.brand.error : null;
  if (!siteError) {
    if (r.brand === "ok")
      return { tone: "success", message: say("console.website.publish.doneWithBrand") };
    if (brandError)
      return {
        tone: "warning",
        message: say("console.website.publish.brandFailed", {
          error: brandReason(brandError, say),
        }),
      };
    return { tone: "success", message: say("console.website.publish.done") };
  }
  // Not published because the brand couldn't be applied: the brand is the reason.
  const why = brandError ? brandReason(brandError, say) : siteError;
  return r.brand === "ok"
    ? {
        tone: "warning",
        message: say("console.website.publish.siteFailedBrandDone", { error: siteError }),
      }
    : { tone: "danger", message: say("console.website.publish.siteFailed", { error: why }) };
}
