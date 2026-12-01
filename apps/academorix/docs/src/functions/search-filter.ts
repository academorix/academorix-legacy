/**
 * Search filtered by product (ACA-2692; Help canvas v3 HelpSearch, HelpPhoneSearch): one search
 * across every tab, narrowed to one product tab by its pill. The dialog (components/search-dialog.tsx)
 * and the `/search` page (components/search-page.tsx) share these rules: which product an address
 * asks for, the page's own address for a search, and the words of "nothing matches" with and
 * without a product chosen. Pure, so the tests run it.
 */

/** A product filter: the tab's folder (`pay`) and its name in the reader's language ("Pay"). */
export interface SearchTag {
  name: string;
  value: string;
}

/** The words "nothing matches" needs (lib/chrome-copy.ts `search`). */
export interface NoResultCopy {
  /** `{q}`: nothing matches anywhere. */
  none: string;
  /** `{product}`, `{q}`: nothing in the chosen product matches. */
  noneIn: string;
  noneHint: string;
  /** `{product}`: the search was narrowed to one product. */
  onlyIn: string;
}

/**
 * The product an address asks for (`?product=pay`), only when it is one of this language's tabs:
 * anything else searches every product, never an empty filter.
 */
export function pickProduct(
  param: string | null | undefined,
  tags: readonly SearchTag[],
): string | undefined {
  if (!param) return undefined;
  return tags.some((t) => t.value === param) ? param : undefined;
}

/** What a search page address asks for: the words (`?q=`) and the product (`?product=`). */
export function readSearch(
  query: string,
  tags: readonly SearchTag[],
): { q: string; product: string | undefined } {
  const params = new URLSearchParams(query);
  return { q: params.get("q") ?? "", product: pickProduct(params.get("product"), tags) };
}

/**
 * The `/search` page's own address for a search, so the address bar can be shared or reloaded:
 * `?q=` when words are typed, `?product=` when one product is chosen, nothing else.
 */
export function searchHref(path: string, q: string, product: string | undefined): string {
  const params = new URLSearchParams();
  if (q.trim() !== "") params.set("q", q);
  if (product) params.set("product", product);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

const fillIn = (template: string, values: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);

/**
 * "Nothing matches" (HelpSearch §3): with a product chosen, the title names it and the hint says
 * the search was narrowed to it, so the reader knows to widen it; without one, the plain words.
 */
export function noResultWords(
  copy: NoResultCopy,
  q: string,
  product: SearchTag | undefined,
): { title: string; hint: string } {
  const words = q.trim();
  if (!product) return { title: fillIn(copy.none, { q: words }), hint: copy.noneHint };
  return {
    title: fillIn(copy.noneIn, { product: product.name, q: words }),
    hint: `${copy.noneHint} ${fillIn(copy.onlyIn, { product: product.name })}`,
  };
}
