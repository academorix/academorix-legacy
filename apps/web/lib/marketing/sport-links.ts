/**
 * Where a sport links on the site. A sport has a page only when a `sport` document exists for it
 * (`/sports/[slug]` renders those and nothing else); a registry sport without one (today
 * volleyball, handball and padel) gets no link rather than a 404. The universal profile
 * (`generic`) points at the sports index. Unlocalised: callers add the locale prefix.
 */
export function sportPageHref(slug: string, sportPages: Iterable<string>): string | undefined {
  if (slug === "generic") return "/sports";
  for (const page of sportPages) if (page === slug) return `/sports/${slug}`;
  return undefined;
}
