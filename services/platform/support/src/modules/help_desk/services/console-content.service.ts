// Academorix file contract:
// Purpose: Reads the console's published sign-in slides and "What's new" notes from the Studio over Sanity's public CDN, cached per locale, well-formed documents only.
// Boundary: what console-content.service declares and nothing the rest of the help_desk module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { warn } from "encore.dev/log";

import {
  FETCH_TIMEOUT_MS,
  HELP_PERSONAS,
  SANITY_API_VERSION,
  SANITY_DATASET,
  SANITY_PROJECT_ID,
  TOPICS_TTL_MS,
  type HelpLocale,
  type HelpPersona,
} from "./help-topics.service";

/*
 * What the console shows around sign-in (owner, 13 and 16 Nov; ACA-757, row C10): the published
 * `signInSlide` and `whatsNewNote` documents of the Studio
 * (apps/academorix/cms/src/constants/schema-types/documents/console-content.constant.ts), read
 * through Sanity's public CDN (the dataset is public: no token, nothing secret in any bundle),
 * cached per locale for the help library's TTL. The console never calls Sanity: it asks
 * `GET /public/console-content` (before sign-in) and `GET /support/whats-new` (after). While the
 * CDN is unreachable, or before anything is published, the answer is EMPTY and the console shows
 * its built-in content: sign-in never depends on Sanity. Product words only; no person's data.
 */

/** Which sign-in screen a slide is for. */
export type SlideContext = "signin" | "signup";
const CONTEXTS: readonly SlideContext[] = ["signin", "signup"];

/** The scenes the console can draw (apps/academorix/console `SIGN_IN_SCENES`). */
export type SlideScene = "coach" | "family" | "front_desk" | "owner" | "trial" | "founding";
export const SLIDE_SCENES = [
  "coach",
  "family",
  "front_desk",
  "owner",
  "trial",
  "founding",
] as const satisfies readonly SlideScene[];

export interface ConsoleSlide {
  slug: string;
  scene: SlideScene;
  title: string;
  body: string | null;
  /** Empty = both screens. */
  contexts: SlideContext[];
  /** `YYYY-MM-DD` or null. */
  from: string | null;
  /** `YYYY-MM-DD` or null. */
  until: string | null;
  order: number | null;
}

export interface WhatsNewNote {
  slug: string;
  title: string;
  summary: string;
  /** `YYYY-MM-DD`. */
  publishedAt: string;
  /** Empty = everyone. */
  personas: HelpPersona[];
  href: string | null;
}

const SLIDES_QUERY = `*[_type == "signInSlide" && coalesce(language, "en") == $lang && defined(slug.current)]{
  "slug": slug.current, title, body, scene, "contexts": coalesce(context, []), from, until, order
}`;

const WHATS_NEW_QUERY = `*[_type == "whatsNewNote" && coalesce(language, "en") == $lang && defined(slug.current) && defined(publishedAt)]{
  "slug": slug.current, title, summary, publishedAt, "personas": coalesce(personas, []), href
}`;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const https = (v: unknown): string | null =>
  typeof v === "string" && v.startsWith("https://") ? v : null;
const day = (v: unknown): string | null => (typeof v === "string" && DAY.test(v) ? v : null);

/** A well-formed slide, or nothing: a slug, a title and a scene the console can draw. */
export function toSlide(raw: unknown): ConsoleSlide[] {
  const r = raw as Record<string, unknown> | null;
  const title = text(r?.title);
  if (!r || typeof r.slug !== "string" || !title) return [];
  const scene = SLIDE_SCENES.find((s) => s === r.scene);
  if (!scene) return [];
  // A date that cannot be read hides the slide (the console's rule too): never shown at once by mistake.
  if ((r.from != null && !day(r.from)) || (r.until != null && !day(r.until))) return [];
  const contexts = Array.isArray(r.contexts)
    ? CONTEXTS.filter((c) => (r.contexts as unknown[]).includes(c))
    : [];
  return [
    {
      slug: r.slug,
      scene,
      title,
      body: text(r.body),
      contexts,
      from: day(r.from),
      until: day(r.until),
      order: typeof r.order === "number" ? r.order : null,
    },
  ];
}

/** A well-formed note, or nothing: a slug, a title, a summary and a real date. */
export function toWhatsNew(raw: unknown): WhatsNewNote[] {
  const r = raw as Record<string, unknown> | null;
  const title = text(r?.title);
  const summary = text(r?.summary);
  const date = day(r?.publishedAt);
  if (!r || typeof r.slug !== "string" || !title || !summary || !date) return [];
  const known: readonly unknown[] = HELP_PERSONAS;
  return [
    {
      slug: r.slug,
      title,
      summary,
      publishedAt: date,
      personas: Array.isArray(r.personas)
        ? (r.personas.filter((x) => known.includes(x)) as HelpPersona[])
        : [],
      href: https(r.href),
    },
  ];
}

/** The slides of one sign-in screen (none ticked = both screens), by `order` then title. */
export function slidesFor(all: readonly ConsoleSlide[], context: SlideContext): ConsoleSlide[] {
  return all
    .filter((s) => s.contexts.length === 0 || s.contexts.includes(context))
    .sort(
      (a, b) =>
        (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title),
    );
}

/** The newest notes for the person's personas (untagged notes are for everyone), at most `limit`. */
export function whatsNewFor(
  all: readonly WhatsNewNote[],
  personas: ReadonlySet<HelpPersona>,
  limit = 10,
): WhatsNewNote[] {
  return all
    .filter((i) => i.personas.length === 0 || i.personas.some((p) => personas.has(p)))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title))
    .slice(0, limit);
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;
type Kind = "slides" | "whatsNew";

const cache = new Map<string, { at: number; rows: unknown[] }>();

async function load<T>(
  kind: Kind,
  lang: HelpLocale,
  query: string,
  convert: (raw: unknown) => T[],
  now: number,
  doFetch: Fetch,
): Promise<T[]> {
  const key = `${kind}:${lang}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TOPICS_TTL_MS) return hit.rows as T[];
  const url =
    `https://${SANITY_PROJECT_ID}.apicdn.sanity.io/v${SANITY_API_VERSION}/data/query/${SANITY_DATASET}` +
    `?query=${encodeURIComponent(query)}&%24lang=${encodeURIComponent(JSON.stringify(lang))}&perspective=published`;
  try {
    const res = await doFetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { result?: unknown };
    const rows = Array.isArray(body.result) ? body.result.flatMap(convert) : [];
    cache.set(key, { at: now, rows });
    return rows;
  } catch (e) {
    warn("support: console content not loaded, the console shows its built-in content", {
      kind,
      locale: lang,
      error: e instanceof Error ? e.message : String(e),
    });
    // The last good copy keeps serving; with none, the answer is empty (the built-ins).
    return (hit?.rows as T[] | undefined) ?? [];
  }
}

/** Published slides for a locale, cached; empty when nothing is published or the CDN can't be read. */
export const loadSlides = (lang: HelpLocale, now = Date.now(), doFetch: Fetch = fetch) =>
  load("slides", lang, SLIDES_QUERY, toSlide, now, doFetch);

/** Published "What's new" notes for a locale, cached; empty when none or the CDN can't be read. */
export const loadWhatsNew = (lang: HelpLocale, now = Date.now(), doFetch: Fetch = fetch) =>
  load("whatsNew", lang, WHATS_NEW_QUERY, toWhatsNew, now, doFetch);

/** Test seam: forget the cached rows. */
export function _resetConsoleContentCache(): void {
  cache.clear();
}
