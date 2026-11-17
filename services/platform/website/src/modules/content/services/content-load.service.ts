// Academorix file contract:
// Purpose: Loads page groups, schedules, redirects, link targets, checks and last editors from the content engine and the database.
// Boundary: what content-load.service declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { withGlobal } from "@academorix/db";
import { envConfig } from "../../../../../../lib/env-config";

import {
  analyseRedirect,
  baseId,
  factsOf,
  groupPages,
  idsOf,
  kindOf,
  languagesOf,
  latestUpdate,
  LOCALES,
  pageKey,
  PAGE_TYPES,
  statusOf,
  type ContentDoc,
  type LinkTargets,
  type PageGroup,
  type RedirectRow,
} from "../functions/content-rule.function";
import { STUDIO_URL } from "../drivers/content-sanity.driver";
import type { ContentStore } from "./content-store.service";
import type {
  ContentAuthor,
  ContentLocale,
  RedirectCheck,
  WebsitePageRow,
} from "../../../../content-wire";
import { getOrm } from "../../../../orm";

/*
 * Shared readers of the content bridge: the page groups, what the site's links can reach, the stored
 * redirects, the schedules, and the row a page is shown as. Endpoints live in `content-pages.ts`,
 * `content-redirects.ts`, `content-structure-api.ts` and `content-activity.ts`.
 */

/** Raw SQL answers carry timestamps as the driver gives them (a Date or an ISO string). */
export const asDate = (v: Date | string): Date => (v instanceof Date ? v : new Date(v));

export const previewOrigin = (): string => envConfig().siteUrl.replace(/\/$/, "");

export async function loadGroups(store: ContentStore): Promise<PageGroup[]> {
  return groupPages(await store.lite(PAGE_TYPES));
}

export interface ScheduleRow {
  doc_type: string;
  slug: string;
  publish_at: Date;
  locales: string[];
  scheduled_by: string;
  scheduled_at: Date;
}

export async function loadSchedules(): Promise<Map<string, ScheduleRow>> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<ScheduleRow[]>(
      `SELECT doc_type, slug, publish_at, locales, scheduled_by, scheduled_at FROM website_page_schedules`,
    ),
  );
  return new Map(
    rows.map((r) => [
      pageKey(r.doc_type, r.slug),
      { ...r, publish_at: asDate(r.publish_at), scheduled_at: asDate(r.scheduled_at) },
    ]),
  );
}

interface RedirectDbRow {
  id: string;
  from_path: string;
  to_path: string;
  status: number;
  locales: boolean;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export async function loadRedirectRows(): Promise<RedirectDbRow[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<RedirectDbRow[]>(
      `SELECT id, from_path, to_path, status, locales, created_by, created_at, updated_at
         FROM website_redirects ORDER BY from_path`,
    ),
  );
  return rows.map((r) => ({
    ...r,
    created_at: asDate(r.created_at),
    updated_at: asDate(r.updated_at),
  }));
}

export const asRedirectRow = (r: RedirectDbRow): RedirectRow => ({
  id: r.id,
  from: r.from_path,
  to: r.to_path,
  status: r.status === 302 ? 302 : 301,
  locales: r.locales,
});

/** What a link may reach: published pages (English is the base), redirect sources, app routes. */
export function targetsOf(
  groups: readonly PageGroup[],
  redirects: readonly RedirectRow[],
): LinkTargets {
  return {
    pages: new Set(groups.filter((g) => !!g.docs.en.published).map((g) => g.address)),
    redirects: new Set(redirects.map((r) => r.from)),
  };
}

export async function loadTargets(groups: readonly PageGroup[]): Promise<LinkTargets> {
  return targetsOf(groups, (await loadRedirectRows()).map(asRedirectRow));
}

/** Whether a path is a live page (a redirect source does not count: a redirect to a redirect is a chain). */
export const pageReach = (groups: readonly PageGroup[]) => {
  const pages = new Set(groups.filter((g) => !!g.docs.en.published).map((g) => g.address));
  return (path: string) =>
    path === "/" || pages.has(path) || /^\/(resources|api|files|s)\//.test(path);
};

export function checkOf(
  rows: readonly RedirectRow[],
  r: RedirectRow,
  reach: (p: string) => boolean,
): RedirectCheck {
  const a = analyseRedirect(rows, r, reach);
  return {
    state: a.state,
    hops: a.hops,
    finalTarget: a.finalTarget,
    suggestedTo: a.suggestedTo,
    loopPath: a.loopPath,
  };
}

// --- page rows -----------------------------------------------------------------------------------

export interface Editor {
  at: string;
  author: ContentAuthor | null;
}

/** The newest change of each page and who made it (best effort: a failure leaves the editor unknown). */
export async function lastEditors(
  store: ContentStore,
  groups: readonly PageGroup[],
): Promise<Map<string, Editor>> {
  const byDoc = new Map<string, string>();
  for (const g of groups) for (const id of idsOf(g)) byDoc.set(baseId(id), pageKey(g.type, g.slug));
  const out = new Map<string, Editor>();
  const ids = [...byDoc.keys()];
  try {
    for (let i = 0; i < ids.length; i += 40) {
      const txs = await store.transactions(ids.slice(i, i + 40), 400);
      for (const tx of txs)
        for (const m of tx.mutations) {
          const k = byDoc.get(baseId(m.id));
          if (!k) continue;
          const have = out.get(k);
          if (!have || tx.at > have.at)
            out.set(k, { at: tx.at, author: tx.author ? { id: tx.author, name: null } : null });
        }
    }
    const authorIds = [
      ...new Set([...out.values()].map((e) => e.author?.id).filter((x): x is string => !!x)),
    ];
    const names = await store.userNames(authorIds);
    for (const e of out.values())
      if (e.author) e.author = { id: e.author.id, name: names[e.author.id] ?? null };
  } catch {
    // Editors are a nicety.
  }
  return out;
}

export const editUrl = (g: PageGroup): string => {
  const d =
    g.docs.en.published ??
    g.docs.en.draft ??
    LOCALES.map((l) => g.docs[l].published ?? g.docs[l].draft).find(Boolean);
  const id = d ? baseId(d._id) : `${g.type}-${g.slug}`;
  return `${STUDIO_URL}/intent/edit/id=${encodeURIComponent(id)};type=${g.type}`;
};

export function rowOf(
  g: PageGroup,
  schedule: ScheduleRow | undefined,
  editor: Editor | undefined,
): WebsitePageRow {
  const f = factsOf(g);
  return {
    key: pageKey(g.type, g.slug),
    docType: g.type,
    slug: g.slug,
    address: g.address,
    title: g.title,
    kind: kindOf(g.type, g.address),
    languages: languagesOf(g),
    missingLocales: f.missing,
    draftLocales: f.drafts,
    status: statusOf(g, !!schedule),
    scheduledFor: schedule ? schedule.publish_at.toISOString() : null,
    lastEditedAt: editor?.at ?? latestUpdate(g),
    lastEditedBy: editor?.author ?? null,
    legal: g.type === "legal",
    editUrl: editUrl(g),
  };
}

export const localizedPath = (address: string, l: ContentLocale): string =>
  l === "en" ? address : address === "/" ? `/${l}` : `/${l}${address}`;

/** The full documents of a page: published and draft per language. */
export async function loadFull(
  store: ContentStore,
  g: PageGroup,
): Promise<Record<ContentLocale, { published: ContentDoc | null; draft: ContentDoc | null }>> {
  const docs = await store.full(idsOf(g));
  const byId = new Map(docs.map((d) => [d._id, d]));
  const pick = (id: string | undefined) => (id ? (byId.get(id) ?? null) : null);
  const out = {} as Record<
    ContentLocale,
    { published: ContentDoc | null; draft: ContentDoc | null }
  >;
  for (const l of LOCALES)
    out[l] = { published: pick(g.docs[l].published?._id), draft: pick(g.docs[l].draft?._id) };
  return out;
}
