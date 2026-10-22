import { warn } from "encore.dev/log";

import { articlesFor } from "./help-articles";

/*
 * Data-driven help library (056 §5, row 12.38): the published `helpTopic` documents from the
 * Studio (apps/studio/schemaTypes/documents/help.ts), read through Sanity's public CDN — the
 * dataset is public, so no token. Cached per locale for TOPICS_TTL_MS, so a topic edited in the
 * Studio shows on its routes within that TTL without a deploy. While the CDN is unreachable, or
 * before the first topic is published, the hard-coded map in ./help-articles.ts answers.
 */

/** Public config, not secrets — same values as apps/studio/env.ts. */
const SANITY_PROJECT_ID = "8h1qe8ww";
const SANITY_DATASET = "production";
const SANITY_API_VERSION = "2025-09-01";
export const TOPICS_TTL_MS = 5 * 60_000;
const FETCH_TIMEOUT_MS = 3_000;

export type HelpLocale = "en" | "ar" | "ru";

export interface HelpTopic {
  slug: string;
  title: string;
  order: number | null;
  href: string | null;
  routes: string[];
}

/** A route's help entry: the topic's slug, title and (optional) own link. */
export interface RouteHelp {
  id: string;
  title: string;
  href: string | null;
}

const QUERY = `*[_type == "helpTopic" && coalesce(language, "en") == $lang && defined(slug.current)]{
  "slug": slug.current, title, order, href,
  "routes": coalesce(consoleRoutes, []) + coalesce(mobileRoutes, [])
}`;

const normalise = (route: string) => (route.split("?")[0] ?? "/").replace(/\/+$/, "") || "/";

/**
 * Topics for a route: those naming the longest matching prefix, by `order` then title.
 * "/" only matches "/" itself, like `articlesFor`.
 */
export function matchTopics(topics: readonly HelpTopic[], route: string): HelpTopic[] {
  const path = normalise(route);
  const score = (t: HelpTopic) =>
    Math.max(
      -1,
      ...t.routes
        .map(normalise)
        .map((p) => (p === path || (p !== "/" && path.startsWith(`${p}/`)) ? p.length : -1)),
    );
  let best = -1;
  for (const t of topics) best = Math.max(best, score(t));
  if (best < 0) return [];
  return topics
    .filter((t) => score(t) === best)
    .sort(
      (a, b) =>
        (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title),
    );
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

const cache = new Map<HelpLocale, { at: number; topics: HelpTopic[] }>();

/** Published topics for a locale, cached; null when the CDN can't be read and nothing is cached. */
export async function loadTopics(
  lang: HelpLocale,
  now = Date.now(),
  doFetch: Fetch = fetch,
): Promise<HelpTopic[] | null> {
  const hit = cache.get(lang);
  if (hit && now - hit.at < TOPICS_TTL_MS) return hit.topics;
  const url =
    `https://${SANITY_PROJECT_ID}.apicdn.sanity.io/v${SANITY_API_VERSION}/data/query/${SANITY_DATASET}` +
    `?query=${encodeURIComponent(QUERY)}&%24lang=${encodeURIComponent(JSON.stringify(lang))}&perspective=published`;
  try {
    const res = await doFetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { result?: unknown };
    const topics = Array.isArray(body.result) ? body.result.flatMap(toTopic) : [];
    cache.set(lang, { at: now, topics });
    return topics;
  } catch (e) {
    warn("support: help topics not loaded, using the built-in map", {
      locale: lang,
      error: e instanceof Error ? e.message : String(e),
    });
    // Keep serving the last good copy rather than dropping to the built-in map.
    return hit?.topics ?? null;
  }
}

function toTopic(raw: unknown): HelpTopic[] {
  const r = raw as Partial<Record<keyof HelpTopic, unknown>>;
  if (typeof r?.slug !== "string" || typeof r.title !== "string") return [];
  const href = typeof r.href === "string" && r.href.startsWith("https://") ? r.href : null;
  return [
    {
      slug: r.slug,
      title: r.title,
      order: typeof r.order === "number" ? r.order : null,
      href,
      routes: Array.isArray(r.routes) ? r.routes.filter((x) => typeof x === "string") : [],
    },
  ];
}

/**
 * Help for a route: published topics when any match, otherwise the built-in map; a route with
 * neither gets the home ("/") topics — getting started — so no panel is ever empty.
 */
export async function helpFor(route: string, lang: HelpLocale): Promise<RouteHelp[]> {
  const topics = await loadTopics(lang);
  const own = forRoute(topics, route, lang);
  return own.length > 0 ? own : forRoute(topics, "/", lang);
}

function forRoute(topics: HelpTopic[] | null, route: string, lang: HelpLocale): RouteHelp[] {
  const matched = topics ? matchTopics(topics, route) : [];
  if (matched.length > 0) return matched.map((t) => ({ id: t.slug, title: t.title, href: t.href }));
  return articlesFor(route).map((x) => ({
    id: x.id,
    title: x.title[lang === "ru" ? "en" : lang],
    href: null,
  }));
}

/** Test seam: forget the cached topics. */
export function _resetTopicsCache(): void {
  cache.clear();
}
