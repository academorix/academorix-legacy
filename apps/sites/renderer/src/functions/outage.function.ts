import shipped from "../content/outage/words.json" with { type: "json" };

import { LOCALES, LOCALE_PREFIX, isRtl } from "./locales.function.ts";
import { statePageHtml } from "./state-page.function.ts";

/*
 * The outage page (CONTENT-CONTROL.md, "the one exception"): what a visitor gets when the API can
 * not be reached and the app has nothing to draw the site with. Pure and import-free of Next, so the
 * Worker entry (custom-worker.mjs) and a node test load it directly.
 *
 * Its words come from the catalogue's last good copy when this isolate has read one
 * (`frame.outageTitle`, `frame.outageBody`, `frame.outageRetry`, remembered by src/functions/site.function.ts in
 * `globalThis.__sitesOutageWords`), else from the minimal copy shipped in the build
 * (src/content/outage/words.json, cold cache). The answer is a 503 with Retry-After, never cached, never
 * indexed, with no script, cookie or third-party file: the Worker's state page (src/functions/state-page.function.ts)
 * with the brand set's `error` drawing (the nearest: the set has no drawing of an outage).
 */

/** Any of the fifteen: the build ships a minimal copy in each, the catalogue's last good copy replaces it. */
export type OutageLocale = (typeof LOCALES)[number];
/** The languages the build ships a minimal copy in (src/content/outage/words.json). */
type ShippedLocale = keyof typeof shipped.title;
export const OUTAGE_KEYS = ["frame.outageTitle", "frame.outageBody", "frame.outageRetry"] as const;

type Phrases = Partial<Record<OutageLocale, Partial<Record<(typeof OUTAGE_KEYS)[number], string>>>>;

/** The edge copy: the outage phrases of the last catalogue this isolate read. */
export function rememberOutageWords(words: Record<string, Record<string, unknown>>): void {
  const copy: Phrases = {};
  for (const l of LOCALES) {
    const own = words[l] ?? {};
    const picked: Record<string, string> = {};
    for (const k of OUTAGE_KEYS)
      if (typeof own[k] === "string" && own[k]) picked[k] = own[k] as string;
    if (Object.keys(picked).length === OUTAGE_KEYS.length) copy[l] = picked;
  }
  (globalThis as { __sitesOutageWords?: Phrases }).__sitesOutageWords = copy;
}

/** The language of a visit: the path's prefix, else the browser's first language of ours, else English. */
export function outageLocale(pathname: string, acceptLanguage: string | null): OutageLocale {
  const prefix = LOCALE_PREFIX.exec(pathname)?.[0].slice(1) as OutageLocale | undefined;
  if (prefix) return prefix;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const tag = part.split(";")[0]!.trim().toLowerCase();
    const base = tag.split("-")[0]!;
    // zh-CN reads as zh-Hans (zh-TW and zh-Hant are not offered), pt-PT as pt-BR, tl as fil; the rest by language.
    const code =
      base === "zh"
        ? /^zh-(hant|tw|hk|mo)/.test(tag)
          ? undefined
          : "zh-Hans"
        : base === "pt"
          ? "pt-BR"
          : base === "tl"
            ? "fil"
            : LOCALES.find((l) => l.toLowerCase() === base);
    if (code) return code;
  }
  return "en";
}

/**
 * The outage words in `locale`, and the language they are really in (`lang`): the catalogue's last good
 * copy, else the minimal copy shipped in each of the fifteen languages, else English (never reached for
 * a language of the fifteen; kept for a code the list does not know).
 */
export function outageText(locale: OutageLocale) {
  const held = (globalThis as { __sitesOutageWords?: Phrases }).__sitesOutageWords;
  const lang: OutageLocale = held?.[locale] || locale in shipped.title ? locale : "en";
  const edge = held?.[lang];
  const own = lang as ShippedLocale;
  return {
    lang,
    title: edge?.["frame.outageTitle"] ?? shipped.title[own],
    body: edge?.["frame.outageBody"] ?? shipped.body[own],
    retry: edge?.["frame.outageRetry"] ?? shipped.retry[own],
  };
}

/**
 * Where "Try again" goes: this address's path and query, with any run of leading slashes collapsed to
 * one. A path that starts `//host` would be read by a browser as another site (a protocol-relative
 * link), so the button of an outage page on an academy's own domain could carry a visitor away.
 */
export const retryHref = (url: URL): string => `/${url.pathname.replace(/^\/+/, "")}${url.search}`;

/** The outage page for a visit to `url` (the same address is what "Try again" opens). */
export function outageResponse(request: Request): Response {
  const url = new URL(request.url);
  const locale = outageLocale(url.pathname, request.headers.get("accept-language"));
  const w = outageText(locale);
  const html = statePageHtml({
    lang: w.lang,
    dir: isRtl(w.lang) ? "rtl" : "ltr",
    art: "error",
    title: w.title,
    body: w.body,
    actions: [{ href: retryHref(url), label: w.retry }],
  });
  return new Response(request.method === "HEAD" ? null : html, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "60",
      "X-Robots-Tag": "noindex",
    },
  });
}

/** True for a request that is a page a person asked for (not an asset, an API route or the preview). */
export function isPageRequest(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const p = new URL(request.url).pathname;
  return !(/\.[a-z0-9]+$/i.test(p) || p.startsWith("/api/") || p.startsWith("/_next/"));
}
