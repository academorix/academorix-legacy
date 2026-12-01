/*
 * The public help corpus (phase 4 public help chat, plan ai-full-scope §11), the pure part: the
 * public text of the marketing site's product, AI, pricing and safety pages
 * (apps/academorix/landing/src/constants/marketing/content/docs/{product,ai,pricing,safety}.ts) as one plain-text
 * reference. Public pages only — never a legal page, never anything from an academy. Lines with
 * special-category words are left out (as in the in-product help corpus).
 *
 * services/scripts/public-help-corpus-gen.ts writes generated/public-help-corpus.ts; the drift
 * test (public-help.test.ts) fails when that file is stale.
 */

export const PUBLIC_HELP_MAX = 60_000;

/** Keys that hold structure, links or visuals, never reader-facing text. */
const SKIP_KEYS = new Set([
  "_type",
  "_key",
  "_id",
  "_ref",
  "slug",
  "path",
  "href",
  "url",
  "variant",
  "tone",
  "icon",
  "pictogram",
  "illustration",
  "image",
  "pattern",
  "anchor",
  "engineAnchor",
  "titleMark",
  "engineTitleMark",
  "id",
  "key",
  "media",
  "video",
  "poster",
  "src",
  "layout",
  "align",
  "theme",
  "color",
  "accent",
]);

const isProse = (s: string) =>
  /\s/.test(s) && !/^(https?:|console:|mailto:|#|\/)/.test(s) && /[A-Za-z]/.test(s);

function walk(v: unknown, out: string[], key: string | null) {
  if (key && SKIP_KEYS.has(key)) return;
  if (typeof v === "string") {
    const t = v.replace(/\s+/g, " ").trim();
    if (t && isProse(t)) out.push(t);
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v) walk(x, out, null);
    return;
  }
  if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) walk(x, out, k);
}

export interface PublicPageLike {
  title: string;
  path: string;
  seo?: { noIndex?: boolean };
  sections?: unknown;
}

/** The pages' public text, one section per page, deduplicated, within the limit. */
export function buildPublicHelpCorpus(
  pages: readonly PublicPageLike[],
  exclude: (text: string) => boolean,
): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const p of pages) {
    if (p.seo?.noIndex) continue;
    const lines: string[] = [];
    walk(p.sections ?? [], lines, null);
    const kept = lines.filter((l) => !exclude(l) && !seen.has(l));
    for (const l of kept) seen.add(l);
    if (kept.length) parts.push(`## ${p.title} (${p.path})\n${kept.join("\n")}`);
  }
  return parts.join("\n\n").slice(0, PUBLIC_HELP_MAX);
}
