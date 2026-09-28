import { localePath, type Locale } from "./locale";

/**
 * Rewrites every internal `href` inside a content value (document, section, navigation) for
 * `locale`, so links authored once as `/pricing` land on `/ar/pricing` on the Arabic site.
 * Returns the input unchanged for the default locale.
 */
export function localizeHrefs<T>(value: T, locale: Locale): T {
  if (locale === "en") return value;
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") return key === "href" ? localePath(v, locale) : v;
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
