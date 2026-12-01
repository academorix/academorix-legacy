// The outage page the edge answers while maintenance is on (ACA-2928, src/maintenance.ts): the
// approved academy-sites outage page, reused as it is. Its words are the minimal copy the sites
// Worker ships in all fifteen languages (apps/sites/sites/src/content/outage/words.json, copied byte for byte to
// src/outage-words.json; src/maintenance.test.ts fails when the copy drifts), its drawing the brand
// set's `error` drawing (src/state-art.ts), its layout the edge's state page (src/state-page.ts). No
// new wording: the second action is the status page's own address, not a phrase.
//
// The language: the visitor's first browser language of the fifteen, else English (the console's
// hosts have no language prefix in the path, unlike an academy website).

import shipped from "./outage-words.json" with { type: "json" };

import { outageHtml } from "./state-page.function.ts";

/** The fifteen languages of the shipped copy. */
export type OutageLang = keyof typeof shipped.title;

/** The right-to-left languages of the fifteen (apps/sites/sites/src/functions/locales.function.ts `isRtl`). */
const RTL: ReadonlySet<string> = new Set(["ar", "ur", "fa"]);

const LANGS = Object.keys(shipped.title) as OutageLang[];

/** The status page: the one place a visitor is sent for news while the console is away. */
export const STATUS_URL = "https://status.academorix.com";

/**
 * The language of the page: the browser's first language of ours. zh-CN reads as zh-Hans (zh-TW
 * and zh-Hant are not offered), pt-PT as pt-BR, tl as fil; the rest by language (apps/sites/sites/src/functions/outage.function.ts
 * `outageLocale`, without the path prefix).
 */
export function outageLang(acceptLanguage: string | null): OutageLang {
  for (const part of (acceptLanguage ?? "").split(",")) {
    const tag = (part.split(";")[0] ?? "").trim().toLowerCase();
    const base = tag.split("-")[0] ?? "";
    const code =
      base === "zh"
        ? /^zh-(hant|tw|hk|mo)/.test(tag)
          ? undefined
          : "zh-Hans"
        : base === "pt"
          ? "pt-BR"
          : base === "tl"
            ? "fil"
            : LANGS.find((l) => l.toLowerCase() === base);
    if (code) return code as OutageLang;
  }
  return "en";
}

/** The shipped words in `lang`. */
export function outageWords(lang: OutageLang): { title: string; body: string; retry: string } {
  return { title: shipped.title[lang], body: shipped.body[lang], retry: shipped.retry[lang] };
}

/**
 * Where "Try again" goes: this address's path and query, with any run of leading slashes collapsed
 * to one (a `//host` path would be read as another site; apps/sites/sites/src/functions/outage.function.ts `retryHref`).
 */
export const retryHref = (url: URL): string => `/${url.pathname.replace(/^\/+/, "")}${url.search}`;

/** The whole outage document for a visit to `url` in the visitor's language. */
export function outagePage(url: URL, acceptLanguage: string | null): string {
  const lang = outageLang(acceptLanguage);
  const w = outageWords(lang);
  return outageHtml({
    lang,
    dir: RTL.has(lang) ? "rtl" : "ltr",
    title: w.title,
    body: w.body,
    retry: { href: retryHref(url), label: w.retry },
    status: STATUS_URL,
  });
}
