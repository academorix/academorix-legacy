import shipped from "../no-site/words.json" with { type: "json" };

/*
 * The neutral not-found page (ACA-2261): what a visitor gets on a host with no published academy
 * site, an unknown host and an academy that has not published alike. Pure and import-free of Next,
 * like lib/edge-request.ts, so the Worker entry (custom-worker.mjs) and a node test load it directly.
 *
 * There is no academy, so there is no catalogue: the words are the minimal copy shipped in the build
 * (no-site/words.json `noSiteTitle`, `noSiteBody`, `noSiteLink`), in the visit's language (the
 * path's prefix, else the browser's, else English). The page names Academorix and links to its
 * website; it never carries the host, the path or an academy's name, so an unpublished academy and
 * an address that was never an academy answer byte for byte the same. A 404, never cached, never
 * indexed, with no script, cookie or third-party file: it carries its own small style.
 */

/** The fifteen languages the copy is shipped in, in the owner's order (16 Nov 2026). */
export const NO_SITE_LOCALES = [
  "en",
  "ar",
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "ru",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const;
export type NoSiteLocale = (typeof NO_SITE_LOCALES)[number];

const RTL: ReadonlySet<string> = new Set(["ar", "ur", "fa"]);
const PREFIX = new RegExp(`^/(?:${NO_SITE_LOCALES.join("|")})(?=/|$)`);

/** The language of a visit: the path's prefix, else the browser's first language of ours, else English. */
export function noSiteLocale(pathname: string, acceptLanguage: string | null): NoSiteLocale {
  const prefix = PREFIX.exec(pathname)?.[0].slice(1) as NoSiteLocale | undefined;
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
            : NO_SITE_LOCALES.find((l) => l.toLowerCase() === base);
    if (code) return code;
  }
  return "en";
}

/** The page's words in `locale` and the language they are really in (English for a code the copy lacks). */
export function noSiteText(locale: string) {
  const lang = (locale in shipped.noSiteTitle ? locale : "en") as NoSiteLocale;
  return {
    lang,
    title: shipped.noSiteTitle[lang],
    body: shipped.noSiteBody[lang],
    link: shipped.noSiteLink[lang],
  };
}

/**
 * The Academorix website in `lang`: English at the root, every other language of the fifteen under its
 * lowercase prefix, as the landing serves it (apps/web lib/i18n/locale.ts: `/ar`, `/zh-hans`, `/pt-br`).
 */
export function noSiteHref(lang: string): string {
  return lang === "en" || !(lang in shipped.noSiteTitle)
    ? "https://academorix.com/"
    : `https://academorix.com/${lang.toLowerCase()}`;
}

/** Escapes a value for HTML text or a quoted attribute (the page carries no markup of its own). */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Light and dark, logical directions only, no file to load. */
const STYLE = `:root{color-scheme:light dark;--bg:oklch(.985 .008 120);--fg:oklch(.2 .012 120);--mu:oklch(.46 .012 120);--card:#fff;--line:oklch(.9 .008 120);--accent:oklch(.5 .14 136);--on:#fff}
@media(prefers-color-scheme:dark){:root{--bg:oklch(.145 .006 125);--fg:oklch(.97 .002 125);--mu:oklch(.76 .005 125);--card:oklch(.215 .008 125);--line:oklch(.295 .008 125);--accent:oklch(.92 .209 130);--on:oklch(.145 .006 125)}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--fg);font:400 16px/1.5 system-ui,-apple-system,"Segoe UI",Tajawal,sans-serif}
main{width:100%;max-width:440px;padding:32px 24px;background:var(--card);border:1px solid var(--line);border-radius:16px;text-align:start}
.mark{display:block;margin:0 0 16px;font-weight:700;color:var(--fg)}h1{margin:0 0 8px;font-size:22px;line-height:1.25}p{margin:0 0 24px;color:var(--mu)}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;border-radius:12px;background:var(--accent);color:var(--on);font-weight:600;text-decoration:none}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}a:active{transform:scale(.98)}`;

/** The neutral not-found page for a visit to a host with no published site. */
export function noSiteResponse(request: Request): Response {
  const url = new URL(request.url);
  const w = noSiteText(noSiteLocale(url.pathname, request.headers.get("accept-language")));
  const dir = RTL.has(w.lang) ? "rtl" : "ltr";
  const html = `<!doctype html><html lang="${w.lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>${esc(w.title)}</title><style>${STYLE}</style></head><body><main><span class="mark" lang="en">Academorix</span><h1>${esc(w.title)}</h1><p>${esc(w.body)}</p><a href="${esc(noSiteHref(w.lang))}">${esc(w.link)}</a></main></body></html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
