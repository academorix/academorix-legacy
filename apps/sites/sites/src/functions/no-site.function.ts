import shipped from "../content/no-site/words.json" with { type: "json" };

import { statePageHtml } from "./state-page.function.ts";

/*
 * The neutral not-found page (ACA-2261): what a visitor gets on a host with no published academy
 * site, an unknown host and an academy that has not published alike. Pure and import-free of Next,
 * like src/functions/edge-request.function.ts, so the Worker entry (custom-worker.mjs) and a node test load it directly.
 *
 * There is no academy, so there is no catalogue: the words are the minimal copy shipped in the build
 * (src/content/no-site/words.json `noSiteTitle`, `noSiteBody`, `noSiteLink`), in the visit's language (the
 * path's prefix, else the browser's, else English). The page names Academorix and links to its
 * website; it never carries the host, the path or an academy's name, so an unpublished academy and
 * an address that was never an academy answer byte for byte the same. A 404, never cached, never
 * indexed, with no script, cookie or third-party file: the Worker's state page (src/functions/state-page.function.ts)
 * with the brand set's `academy` drawing (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a
 * brand illustration"), decorative and mirrored in a right-to-left page, the same for every host.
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
 * lowercase prefix, as the landing serves it (apps/academorix/landing lib/i18n/locale.ts: `/ar`, `/zh-hans`, `/pt-br`).
 */
export function noSiteHref(lang: string): string {
  return lang === "en" || !(lang in shipped.noSiteTitle)
    ? "https://academorix.com/"
    : `https://academorix.com/${lang.toLowerCase()}`;
}

/** The neutral not-found page for a visit to a host with no published site. */
export function noSiteResponse(request: Request): Response {
  const url = new URL(request.url);
  const w = noSiteText(noSiteLocale(url.pathname, request.headers.get("accept-language")));
  const html = statePageHtml({
    lang: w.lang,
    dir: RTL.has(w.lang) ? "rtl" : "ltr",
    art: "academy",
    mark: "Academorix",
    title: w.title,
    body: w.body,
    actions: [{ href: noSiteHref(w.lang), label: w.link }],
  });
  return new Response(request.method === "HEAD" ? null : html, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
