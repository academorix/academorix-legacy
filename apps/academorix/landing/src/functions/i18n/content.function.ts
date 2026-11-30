import { resolveHref } from "../marketing/site.function";
import { localePath, type Locale } from "./locale.function";

/**
 * Rewrites every `href` inside a content value (document, section, navigation) for `locale`:
 * `console:/…` links become the console's URL (or their fallback page, see `resolveHref`), and
 * internal links authored once as `/pricing` land on `/ar/pricing` on the Arabic site.
 */
export function localizeHrefs<T>(value: T, locale: Locale): T {
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") return key === "href" ? localePath(resolveHref(v), locale) : v;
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
