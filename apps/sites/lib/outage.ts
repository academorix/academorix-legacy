import shipped from "../outage/words.json" with { type: "json" };

/*
 * The outage page (CONTENT-CONTROL.md, "the one exception"): what a visitor gets when the API can
 * not be reached and the app has nothing to draw the site with. Pure and import-free of Next, so the
 * Worker entry (custom-worker.mjs) and a node test load it directly.
 *
 * Its words come from the catalogue's last good copy when this isolate has read one
 * (`frame.outageTitle`, `frame.outageBody`, `frame.outageRetry`, remembered by lib/site.ts in
 * `globalThis.__sitesOutageWords`), else from the minimal copy shipped in the build
 * (outage/words.json, cold cache). The answer is a 503 with Retry-After, never cached, never
 * indexed, with no script, cookie or third-party file: it carries its own small style.
 */

export type OutageLocale = "en" | "ar" | "ru";
const LOCALES: readonly OutageLocale[] = ["en", "ar", "ru"];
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
  const prefix = /^\/(en|ar|ru)(?=\/|$)/.exec(pathname)?.[1] as OutageLocale | undefined;
  if (prefix) return prefix;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const code = part.trim().slice(0, 2).toLowerCase() as OutageLocale;
    if (LOCALES.includes(code)) return code;
  }
  return "en";
}

export function outageText(locale: OutageLocale) {
  const edge = (globalThis as { __sitesOutageWords?: Phrases }).__sitesOutageWords?.[locale];
  return {
    title: edge?.["frame.outageTitle"] ?? shipped.title[locale],
    body: edge?.["frame.outageBody"] ?? shipped.body[locale],
    retry: edge?.["frame.outageRetry"] ?? shipped.retry[locale],
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const STYLE = `:root{color-scheme:light dark;--bg:oklch(.985 .008 120);--fg:oklch(.2 .012 120);--mu:oklch(.46 .012 120);--card:#fff;--line:oklch(.9 .008 120);--accent:oklch(.5 .14 136);--on:#fff}
@media(prefers-color-scheme:dark){:root{--bg:oklch(.145 .006 125);--fg:oklch(.97 .002 125);--mu:oklch(.76 .005 125);--card:oklch(.215 .008 125);--line:oklch(.295 .008 125);--accent:oklch(.92 .209 130);--on:oklch(.145 .006 125)}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--fg);font:400 16px/1.5 system-ui,-apple-system,"Segoe UI",Tajawal,sans-serif}
main{width:100%;max-width:440px;padding:32px 24px;background:var(--card);border:1px solid var(--line);border-radius:16px;text-align:start}
h1{margin:0 0 8px;font-size:22px;line-height:1.25}p{margin:0 0 24px;color:var(--mu)}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:12px;background:var(--accent);color:var(--on);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}a:active{transform:scale(.98)}`;

/** The outage page for a visit to `url` (the same address is what "Try again" opens). */
export function outageResponse(request: Request): Response {
  const url = new URL(request.url);
  const locale = outageLocale(url.pathname, request.headers.get("accept-language"));
  const w = outageText(locale);
  const dir = locale === "ar" ? "rtl" : "ltr";
  const html = `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(w.title)}</title><style>${STYLE}</style></head><body><main><h1>${esc(w.title)}</h1><p>${esc(w.body)}</p><a href="${esc(url.pathname + url.search)}">${esc(w.retry)}</a></main></body></html>`;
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
