/**
 * The hosting country's flag (Qatar: academy data is hosted on Google Cloud in Doha, DPA v1.0 §8,
 * ACA-2108) beside the footer's residency line, the founding benefit and the founding form.
 *
 * Its accessible name comes from site settings (`land.hostingFlag`). A dataset imported before
 * ACA-2108 still has the old shape (`land.uaeFlag`, a benefit's `uae`) and no `hostingFlag`; the
 * landing deploys before the import, so these fall back in code: the name to this catalogue, never
 * the old UAE text, and the benefit's flag to either field. Dependency-free (tested directly).
 */

/** "Flag of Qatar" by locale; any other locale reads the English. */
export const HOSTING_FLAG_LABELS: Readonly<Record<string, string>> = {
  en: "Flag of Qatar",
  ar: "علم قطر",
  ru: "Флаг Катара",
};

/** The flag's accessible name: the settings' `hostingFlag`, else the catalogue for `locale`. */
export function hostingFlagLabel(
  land: { hostingFlag?: string | null } | null | undefined,
  locale: string,
): string {
  const set = land?.hostingFlag?.trim();
  return set || HOSTING_FLAG_LABELS[locale] || HOSTING_FLAG_LABELS.en;
}

/** Whether a founding benefit shows the flag: the new `hostingFlag`, or the old `uae` field. */
export function showsHostingFlag(item: {
  hostingFlag?: boolean | null;
  uae?: boolean | null;
}): boolean {
  return Boolean(item.hostingFlag ?? item.uae);
}
