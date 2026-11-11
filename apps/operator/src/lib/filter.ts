/** Case- and accent-insensitive match of a search box against an academy's name or address. */
export function matchesAcademy(query: string, a: { name: string; slug: string }): boolean {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const q = fold(query.trim());
  return !q || fold(a.name).includes(q) || fold(a.slug).includes(q);
}

/** Case- and accent-insensitive match of a search box against any of a row's text fields. */
export function matchesText(
  query: string,
  ...fields: readonly (string | null | undefined)[]
): boolean {
  const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();
  const q = fold(query.trim());
  return !q || fields.some((f) => !!f && fold(f).includes(q));
}
