/**
 * The hosting country's flag (Italy: academy data is hosted on Amazon Web Services in Milan, for now,
 * legal v1.0.5 DPA §8, the interim EU hosting of 3 Dec 2026, ACA-3137) beside the footer's residency line, the founding benefit and the founding form.
 *
 * Its accessible name comes from site settings (`land.hostingFlag`), in the page's language. A
 * dataset imported before ACA-2108 still has the old shape (`land.uaeFlag`, a benefit's `uae`) and
 * no `hostingFlag`; the landing deploys before the import, so the settings loader fills the name in
 * from the snapshot's "Flag of Italy", drafted into the page's language by the i18n catalogue (the
 * `ar` / `ru` dictionaries and the on-demand languages' files; ACA-2137): `withHostingFlag`, called
 * by `../../constants/marketing/content/index.ts`. Nothing here names the flag in another language, and nothing falls back to
 * the old UAE text. Dependency-free (tested directly).
 */

/** The English name, the last resort for settings that reach a component with none at all. */
export const HOSTING_FLAG_FALLBACK = "Flag of Italy";

type HostingFlagLand = { hostingFlag?: string | null } | null | undefined;

/** The flag's accessible name: the settings' `hostingFlag` (already in the page's language). */
export function hostingFlagLabel(land: HostingFlagLand): string {
  return land?.hostingFlag?.trim() || HOSTING_FLAG_FALLBACK;
}

/**
 * `land` with a flag name: its own `hostingFlag`, else the one of `drafted` (the snapshot's
 * settings drafted into the page's language by its dictionary).
 */
export function withHostingFlag<L extends { hostingFlag?: string | null }>(
  land: L,
  drafted: HostingFlagLand,
): L {
  if (land.hostingFlag?.trim()) return land;
  const name = drafted?.hostingFlag?.trim();
  return name ? { ...land, hostingFlag: name } : land;
}

/** Whether a founding benefit shows the flag: the new `hostingFlag`, or the old `uae` field. */
export function showsHostingFlag(item: {
  hostingFlag?: boolean | null;
  uae?: boolean | null;
}): boolean {
  return Boolean(item.hostingFlag ?? item.uae);
}
