/*
 * Names in a line ("Hero, Branches, Programmes"): the list separator of the language in use, so an
 * Arabic line is joined with the Arabic comma and not a Latin one. A plain join (no "and") is
 * deliberate: callers add their own "and 4 more" or "Ready:" words.
 */
export const listJoin = (items: readonly string[], locale: string): string =>
  items.join(locale.startsWith("ar") ? "، " : ", ");
