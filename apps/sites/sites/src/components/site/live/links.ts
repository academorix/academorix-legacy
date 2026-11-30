import type {
  PublicSiteDocument,
  PublicSitePage,
  PublicSiteSection,
  SiteLiveItem,
  SiteWeekStart,
} from "@academorix/domain";

import {
  generatedItems,
  generatedPath,
  type GeneratedLiveKind,
} from "@/src/functions/generated-pages.function";
import { type LiveStrings } from "@/src/functions/words.function";

import { t, type SiteCtx } from "../ctx";
import { hrefIn } from "../kit";

/*
 * Where the live sections lead: the page that lists everything of a kind (a home preview's "All"
 * link), the generated page of an item, the academy's contact page. Only pages and items the
 * published document and the live data hold; never a guessed path.
 */

/** The live sections' own words in the visited language. */
export const words = (ctx: Pick<SiteCtx, "words">): LiveStrings => ctx.words.live;

/** Another page of the site with a section of this kind, or null. */
export const pageWith = (ctx: SiteCtx, kind: PublicSiteSection["kind"]): PublicSitePage | null =>
  ctx.doc.pages.find((p) => p.path !== ctx.page.path && p.sections.some((s) => s.kind === kind)) ??
  null;

/**
 * A home preview: the section sits on the home page and another page lists the same kind in
 * full. The preview shows a few items and links to that page.
 */
export const previewOf = (ctx: SiteCtx, kind: PublicSiteSection["kind"]): PublicSitePage | null =>
  ctx.path === "/" && !ctx.missing ? pageWith(ctx, kind) : null;

/** The page with the academy's contact section, or null. */
export const contactPage = (ctx: SiteCtx): PublicSitePage | null =>
  ctx.doc.pages.find((p) => p.sections.some((s) => s.kind === "contact")) ?? null;

/** The items that have a generated page of this kind, by key. */
export const generatedIndex = (ctx: SiteCtx, kind: GeneratedLiveKind): Map<string, SiteLiveItem> =>
  new Map(generatedItems(ctx.doc, ctx.live, kind).map((g) => [g.key, g.item]));

/** The visited-language href of an item's generated page. */
export const generatedHref = (ctx: SiteCtx, kind: GeneratedLiveKind, key: string): string =>
  hrefIn(ctx, generatedPath(kind, key));

/** The visited-language href of a page of the site. */
export const pageHref = (ctx: SiteCtx, page: Pick<PublicSitePage, "path">): string => {
  const b = chosenBranch(ctx);
  return `${hrefIn(ctx, page.path)}${b ? `?branch=${encodeURIComponent(b)}` : ""}`;
};

/**
 * The branch the header's switcher chose (`?branch=`, canvas SiteHome "All branches · Change
 * branch"): a key of this site's branches, else null (all branches). A query parameter only: no
 * cookie, nothing stored.
 */
export function chosenBranch(ctx: Pick<SiteCtx, "live" | "locale" | "fallback" | "query">) {
  const key = ctx.query?.branch;
  if (!key) return null;
  return siteBranches(ctx).some((b) => b.key === key) ? key : null;
}

/** A preview's items narrowed to the chosen branch (all of them when none is chosen). */
export function inChosenBranch<T extends SiteLiveItem>(ctx: SiteCtx, items: readonly T[]): T[] {
  const b = chosenBranch(ctx);
  return b ? items.filter((i) => i.branch === b) : [...items];
}

/** The academy's first day of the week: its timetable section says it, else Sunday. */
export function weekStartOf(doc: PublicSiteDocument): SiteWeekStart | undefined {
  for (const p of doc.pages)
    for (const s of p.sections) if (s.kind === "schedule" && s.weekStart) return s.weekStart;
  return undefined;
}

/** The site's branches (every branches section's places, each once, in their order), by key. */
export function siteBranches(ctx: Pick<SiteCtx, "live" | "locale" | "fallback">): {
  key: string;
  label: string;
}[] {
  const out = new Map<string, string>();
  for (const s of ctx.live?.sections ?? [])
    if (s.kind === "branches")
      for (const i of s.items) if (!out.has(i.key)) out.set(i.key, t(ctx, i.label));
  return [...out].map(([key, label]) => ({ key, label }));
}

/** The branches these items run at, in the site's order. */
export const branchesOf = (
  ctx: Pick<SiteCtx, "live" | "locale" | "fallback">,
  items: readonly SiteLiveItem[],
) => {
  const used = new Set(items.flatMap((i) => (i.branch ? [i.branch] : [])));
  return siteBranches(ctx).filter((b) => used.has(b.key));
};
