// The language of an edge page: ONE helper for the unknown-host 404, the reserved-host 404 and the
// outage page (ACA-3025). The visitor's first browser language that is one of the catalogue's fifteen,
// else English; right to left for the languages the catalogue sets that way (ar, ur, fa); a word from the
// bundled catalogue keys, English where a language lacks the key (the shared fallback rule of
// @academorix/i18n). Pure and import-free of anything but the generated bundle.
import { EDGE_RTL, EDGE_WORDS, type EdgeKey, type EdgeLang } from "./edge-pages.generated.ts";

/** The fifteen languages of the catalogue, in its order. */
export const EDGE_LANGS = Object.keys(EDGE_WORDS) as readonly EdgeLang[];

/** The catalogue's source language: the fallback for a missing language or key. */
export const EDGE_FALLBACK_LANG: EdgeLang = "en";

/**
 * One browser language tag as one of the fifteen, or `undefined`. zh-CN reads as zh-Hans (zh-TW, zh-HK
 * and zh-Hant are not offered), pt-PT as pt-BR, tl as fil; the rest by language.
 */
function supported(tag: string): EdgeLang | undefined {
  const lower = tag.trim().toLowerCase();
  const base = lower.split("-")[0] ?? "";
  if (base === "zh") return /^zh-(hant|tw|hk|mo)/.test(lower) ? undefined : "zh-Hans";
  if (base === "pt") return "pt-BR";
  if (base === "tl") return "fil";
  return EDGE_LANGS.find((l) => l.toLowerCase() === base);
}

/** The page's language for an `Accept-Language` header: its first supported language, by weight then order. */
export function edgeLang(acceptLanguage: string | null): EdgeLang {
  const ranked = (acceptLanguage ?? "")
    .split(",")
    .map((part, order) => {
      const [tag = "", ...params] = part.split(";");
      const q = params.map((p) => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(p)?.[1]).find(Boolean);
      return { tag, order, q: q === undefined ? 1 : Number(q) };
    })
    .filter((e) => e.tag.trim() && e.q > 0)
    .sort((a, b) => b.q - a.q || a.order - b.order);
  for (const { tag } of ranked) {
    const lang = supported(tag);
    if (lang) return lang;
  }
  return EDGE_FALLBACK_LANG;
}

/** The page direction of a language. */
export const edgeDir = (lang: EdgeLang): "ltr" | "rtl" => (EDGE_RTL.includes(lang) ? "rtl" : "ltr");

/** A catalogue word in `lang`; English when the language lacks the key. */
export const word = (lang: EdgeLang, key: EdgeKey): string =>
  EDGE_WORDS[lang][key] ?? EDGE_WORDS[EDGE_FALLBACK_LANG][key] ?? key;
