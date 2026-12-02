// Relative, not `@/`: the node tests import this file directly.
import { localePath, type Locale } from "../i18n/locale.function";

/**
 * Where a sport links from the home sport switcher, in the page's locale. A sport has a page only
 * when a `sport` document exists for it (`/sports/[slug]` renders those and nothing else); a
 * registry sport without one (today volleyball, handball and padel) gets no link rather than a
 * 404. The universal profile (`generic`) points at the sports index.
 */
export function switcherHref(
  slug: string,
  sportPages: Iterable<string>,
  locale: Locale,
): string | undefined {
  if (slug === "generic") return localePath("/sports", locale);
  for (const page of sportPages) if (page === slug) return localePath(`/sports/${slug}`, locale);
  return undefined;
}
