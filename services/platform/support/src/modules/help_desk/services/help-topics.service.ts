// Academorix file contract:
// Purpose: Reads the published help topics from the Studio over Sanity's public CDN, caches them per locale, filters by persona and falls back to the article map.
// Boundary: what help-topics.service declares and nothing the rest of the help_desk module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { warn } from "encore.dev/log";

import { articlesFor } from "../../support/functions/help-articles.function";

/*
 * Data-driven help library (056 §5, row 12.38): the published `helpTopic` documents from the
 * Studio (apps/academorix/cms/src/constants/schema-types/documents/help.constant.ts), read through Sanity's public CDN — the
 * dataset is public, so no token. Cached per locale for TOPICS_TTL_MS, so a topic edited in the
 * Studio shows on its routes within that TTL without a deploy. While the CDN is unreachable, or
 * before the first topic is published, the hard-coded map in ./help-articles.ts answers.
 */

/** Public config, not secrets — same values as apps/academorix/cms/src/constants/env.constant.ts. */
export const SANITY_PROJECT_ID = "8h1qe8ww";
export const SANITY_DATASET = "production";
export const SANITY_API_VERSION = "2025-09-01";
export const TOPICS_TTL_MS = 5 * 60_000;
export const FETCH_TIMEOUT_MS = 3_000;

export type HelpLocale = "en" | "ar" | "ru";

/** Who a topic is for (apps/academorix/cms `HELP_PERSONAS`); a topic with none is for everyone. */
export const HELP_PERSONAS = ["owner", "staff", "coach", "family", "athlete"] as const;
export type HelpPersona = (typeof HELP_PERSONAS)[number];

const COACH_ROLES = new Set(["coach", "head_coach", "assistant_coach"]);

/**
 * The help personas a member's grants imply. Relevance only, never access: help topics are public
 * content, so this just keeps a family's panel free of console topics. Owner / admin also run the
 * mobile staff mode, so they get "staff" topics too.
 */
export function helpPersonasOf(grants: readonly { role: string | null }[]): Set<HelpPersona> {
  const out = new Set<HelpPersona>();
  for (const { role } of grants) {
    if (!role) continue;
    if (role === "owner" || role === "admin") out.add("owner").add("staff");
    else if (role === "guardian") out.add("family");
    else if (role === "athlete") out.add("athlete");
    else if (COACH_ROLES.has(role)) out.add("coach");
    else out.add("staff");
  }
  return out;
}

export interface HelpTopic {
  slug: string;
  title: string;
  summary: string | null;
  order: number | null;
  href: string | null;
  routes: string[];
  /** Empty = everyone. */
  personas: HelpPersona[];
}

/** A route's help entry: the topic's slug, title, one-line summary and (optional) own link. */
export interface RouteHelp {
  id: string;
  title: string;
  summary: string | null;
  href: string | null;
}

const QUERY = `*[_type == "helpTopic" && coalesce(language, "en") == $lang && defined(slug.current)]{
  "slug": slug.current, title, summary, order, href,
  "routes": coalesce(consoleRoutes, []) + coalesce(mobileRoutes, []),
  "personas": coalesce(personas, [])
}`;

const normalise = (route: string) => (route.split("?")[0] ?? "/").replace(/\/+$/, "") || "/";

/**
 * Topics for a route: those naming the longest matching prefix, by `order` then title.
 * "/" only matches "/" itself, like `articlesFor`. With `personas`, a topic ticked for other
 * personas only is skipped; untagged topics are for everyone.
 */
export function matchTopics(
  all: readonly HelpTopic[],
  route: string,
  personas?: ReadonlySet<HelpPersona>,
): HelpTopic[] {
  const topics = personas
    ? all.filter((t) => t.personas.length === 0 || t.personas.some((p) => personas.has(p)))
    : all;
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
  const known: readonly unknown[] = HELP_PERSONAS;
  return [
    {
      slug: r.slug,
      title: r.title,
      summary: typeof r.summary === "string" && r.summary.trim() ? r.summary.trim() : null,
      order: typeof r.order === "number" ? r.order : null,
      href,
      routes: Array.isArray(r.routes) ? r.routes.filter((x) => typeof x === "string") : [],
      personas: Array.isArray(r.personas)
        ? (r.personas.filter((x) => known.includes(x)) as HelpPersona[])
        : [],
    },
  ];
}

/**
 * Help for a route: published topics when any match, otherwise the built-in map; a route with
 * neither gets the home ("/") topics — getting started — so no panel is ever empty.
 */
export async function helpFor(
  route: string,
  lang: HelpLocale,
  personas?: ReadonlySet<HelpPersona>,
): Promise<RouteHelp[]> {
  const topics = await loadTopics(lang);
  const own = forRoute(topics, route, lang, personas);
  return own.length > 0 ? own : forRoute(topics, "/", lang, personas);
}

function forRoute(
  topics: HelpTopic[] | null,
  route: string,
  lang: HelpLocale,
  personas?: ReadonlySet<HelpPersona>,
): RouteHelp[] {
  const matched = topics ? matchTopics(topics, route, personas) : [];
  if (matched.length > 0)
    return matched.map((t) => ({ id: t.slug, title: t.title, summary: t.summary, href: t.href }));
  return articlesFor(route).map((x) => ({
    id: x.id,
    title: x.title[lang === "ru" ? "en" : lang],
    summary: null,
    href: null,
  }));
}

/** Test seam: forget the cached topics. */
export function _resetTopicsCache(): void {
  cache.clear();
}
