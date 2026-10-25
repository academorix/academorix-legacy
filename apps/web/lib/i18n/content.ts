import { resolveHref } from "../marketing/site";
import { DEFAULT_LOCALE, localePath, type Locale } from "./locale";

/**
 * A content href in `locale`. `console:/…` links become the console's URL (or their fallback
 * page, see `resolveHref`) and carry `lang=<locale>` outside English, so the console opens in
 * the visitor's language; internal links authored once as `/pricing` land on `/ar/pricing`.
 */
export function localizeHref(href: string, locale: Locale): string {
  const resolved = resolveHref(href);
  if (href.startsWith("console:") && locale !== DEFAULT_LOCALE && /^https?:/.test(resolved)) {
    const url = new URL(resolved);
    url.searchParams.set("lang", locale);
    return url.toString();
  }
  return localePath(resolved, locale);
}

/** Rewrites every `href` inside a content value (document, section, navigation) for `locale`. */
export function localizeHrefs<T>(value: T, locale: Locale): T {
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") return key === "href" ? localizeHref(v, locale) : v;
    if (Array.isArray(v)) return v.map((item) => walk(item));
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, child] of Object.entries(v)) out[k] = walk(child, k);
      return out;
    }
    return v;
  };
  return walk(value) as T;
}
