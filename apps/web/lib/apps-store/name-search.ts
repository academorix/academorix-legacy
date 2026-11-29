/**
 * The store home's search by name (ACA-2603): the field in the ink band finds an app or a provider
 * among the apps the shelves hold, by its name as the page shows it. Pure, so the page's client
 * island and the tests share it.
 *
 * A name and a query are compared folded: Unicode compatibility forms joined, every combining mark
 * dropped (accents, and the Arabic short vowels and shadda), the Arabic tatweel dropped, spaces
 * squeezed and the case folded in the page's language. "odoo", "ODOO" and "Odóo" find Odoo; an
 * Arabic name with or without its vowel marks finds the same app.
 */

/** A name or a query as the search compares it. */
export function foldName(text: string, locale: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ـ/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase(locale);
}

/** One app the search can find: its key on the page and the name it shows. */
export interface NamedEntry {
  key: string;
  name: string;
}

/**
 * The entries whose name holds the query, in the order given (the shelves' order: nothing is
 * ranked). An empty query finds nothing: the shelves are the whole store.
 */
export function findByName<T extends NamedEntry>(
  entries: readonly T[],
  query: string,
  locale: string,
): T[] {
  const q = foldName(query, locale);
  if (q === "") return [];
  return entries.filter((e) => foldName(e.name, locale).includes(q));
}

/** A search line with its `{query}` and `{count}` filled in; any other brace is left as written. */
export function fillSearchLine(
  pattern: string,
  values: Readonly<Record<"query" | "count", string>>,
): string {
  return pattern.replace(/\{(query|count)\}/g, (_m, k: "query" | "count") => values[k]);
}

/**
 * The request band's address with the typed name in it, so an empty search asks for what was
 * looked for: an email address gets the name after its subject ("App request: Zoom"), encoded;
 * any other address, or an empty name, is left as it is.
 */
export function requestWithName(href: string, name: string): string {
  const typed = name.trim();
  if (!href.startsWith("mailto:") || typed === "") return href;
  const [base, query = ""] = href.split("?", 2);
  const params = query === "" ? [] : query.split("&");
  const at = params.findIndex((p) => p.toLowerCase().startsWith("subject="));
  if (at < 0) return `${base}?${[...params, `subject=${encodeURIComponent(typed)}`].join("&")}`;
  const next = params.map((p, i) => (i === at ? `${p}${encodeURIComponent(`: ${typed}`)}` : p));
  return `${base}?${next.join("&")}`;
}
