import type {
  WebsiteContentDocType,
  WebsiteContentLocale,
  WebsiteLocaleStatus,
  WebsitePageCounts,
  WebsitePageRow,
} from "@academorix/api";

import { LANGUAGE_ORDER } from "./site-languages.function.ts";

/*
 * Ops > Website > Pages (pure): the tabs and filters of the list, the query they make, a page's
 * address in Ops, and which rows offer Publish. No React and no words: the screen translates.
 */

export type PageTab = "all" | "changes" | "missing_language" | "scheduled" | "draft";

/** The tabs in the board's order; each is the server's `status` filter (`all` sends none). */
export const PAGE_TABS: readonly PageTab[] = [
  "all",
  "changes",
  "missing_language",
  "scheduled",
  "draft",
];

export interface PageFilters {
  tab: PageTab;
  q: string;
  /** A page kind: landing, product, sport ... */
  type: string | null;
  language: WebsiteContentLocale | null;
  languageStatus: WebsiteLocaleStatus | null;
  /** A content-engine user id. */
  editedBy: string | null;
}

export const EMPTY_PAGE_FILTERS: PageFilters = {
  tab: "all",
  q: "",
  type: null,
  language: null,
  languageStatus: null,
  editedBy: null,
};

export const PAGE_LIMIT = 25;

/** The request for the list: only what is set, the cursor for the page after the first. */
export function pagesQuery(f: PageFilters, cursor: string | null = null, limit = PAGE_LIMIT) {
  return {
    ...(f.q.trim() ? { q: f.q.trim() } : {}),
    ...(f.type ? { type: f.type } : {}),
    ...(f.language ? { language: f.language } : {}),
    ...(f.languageStatus ? { languageStatus: f.languageStatus } : {}),
    ...(f.tab !== "all" ? { status: f.tab } : {}),
    ...(f.editedBy ? { editedBy: f.editedBy } : {}),
    limit,
    ...(cursor ? { cursor } : {}),
  };
}

/** Anything narrowing the list besides the tab (what "Clear filters" clears). */
export const hasPageFilters = (f: PageFilters): boolean =>
  Boolean(f.q.trim() || f.type || f.language || f.languageStatus || f.editedBy);

/** How many pages a tab holds (the server counts over every page). */
export function tabCount(counts: WebsitePageCounts, tab: PageTab): number {
  switch (tab) {
    case "all":
      return counts.all;
    case "changes":
      return counts.changes;
    case "missing_language":
      return counts.missingLanguage;
    case "scheduled":
      return counts.scheduled;
    case "draft":
      return counts.drafts;
  }
}

/** A page's own address in Ops: `/website/pages/<docType>/<slug>`. */
export const pageHref = (p: { docType: WebsiteContentDocType; slug: string }): string =>
  `/website/pages/${p.docType}/${encodeURIComponent(p.slug)}`;

const DOC_TYPES: readonly string[] = ["page", "sport", "solution", "resource", "legal"];

/** The route's rest-of-path (`page/pricing`) back to a page; null when it is not one. */
export function parsePageParam(
  splat: string | undefined,
): { docType: WebsiteContentDocType; slug: string } | null {
  if (!splat) return null;
  const [docType, ...rest] = splat.split("/").filter(Boolean);
  if (!docType || !DOC_TYPES.includes(docType) || rest.length !== 1) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(rest[0] ?? "");
  } catch {
    return null;
  }
  return slug ? { docType: docType as WebsiteContentDocType, slug } : null;
}

/** Publish is offered on a row that has changes waiting, to an operator who may. */
export const canPublishRow = (row: WebsitePageRow, canEdit: boolean): boolean =>
  canEdit && row.draftLocales.length > 0;

/** The people who last edited something in these rows, once each, by name (for the filter). */
export function editorsOf(rows: readonly WebsitePageRow[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const a = r.lastEditedBy;
    if (a && !seen.has(a.id)) seen.set(a.id, a.name ?? a.id);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((x, y) => x.name.localeCompare(y.name));
}

/** The languages every row on this page is missing, in a fixed order (for the "read English" note). */
export function missingAcross(rows: readonly WebsitePageRow[]): WebsiteContentLocale[] {
  const out = new Set<WebsiteContentLocale>();
  for (const r of rows) for (const l of r.missingLocales) out.add(l);
  return LANGUAGE_ORDER.filter((l) => out.has(l));
}

/** The cursor is the offset as a string. */
export const cursorOffset = (cursor: string | null): number => {
  const n = Number(cursor);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** "1 to 13 of 64": the first and last position on this page, and the total. */
export function rangeOf(
  offset: number,
  shown: number,
  total: number,
): { from: number; to: number; total: number } {
  if (shown === 0 || total === 0) return { from: 0, to: 0, total };
  return { from: offset + 1, to: offset + shown, total };
}
