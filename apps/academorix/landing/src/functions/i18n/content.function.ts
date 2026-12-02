import {
  isStoreLink,
  resolveStoreLink,
  storeOpen,
  storeOrigin,
} from "../apps-store/hosts.function.mjs";
import { resolveHref } from "../marketing/site.function";
import { DEFAULT_LOCALE, localePath, type Locale } from "./locale.function";

/** Where a store link goes in a build whose store does not serve (never a link that answers 404). */
const STORE_CLOSED_FALLBACK = "/product/apps";

/**
 * A `store:/…` content link for `locale` (ACA-2608): the store's own address in this build (its
 * origin and the language prefix), or the landing's Apps page where the store does not serve. The
 * menus drop store links before this runs where the store is closed (`withoutClosedStore`).
 */
export function localizeStoreHref(href: string, locale: Locale): string {
  const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
  const resolved = resolveStoreLink(
    href,
    prefix,
    storeOrigin(process.env.NEXT_PUBLIC_APPS_STORE_URL),
    storeOpen(process.env.NEXT_PUBLIC_APP_ENV),
  );
  return resolved ?? localePath(STORE_CLOSED_FALLBACK, locale);
}

/**
 * Rewrites every `href` inside a content value (document, section, navigation) for `locale`:
 * `console:/…` links become the console's URL (or their fallback page, see `resolveHref`),
 * `store:/…` links the store's address (`localizeStoreHref`), and internal links authored once as
 * `/pricing` land on `/ar/pricing` on the Arabic site.
 */
export function localizeHrefs<T>(value: T, locale: Locale): T {
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === "string") {
      if (key !== "href") return v;
      return isStoreLink(v) ? localizeStoreHref(v, locale) : localePath(resolveHref(v), locale);
    }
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
