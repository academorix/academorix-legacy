/**
 * Search results grouped by product (Help canvas v3 HelpSearch §1, `.hp-dlg-grp`): the results keep
 * Fumadocs' order inside a product, products come in the order their best result does, and each
 * group is headed by the product's name and how many pages matched. Pure, so the tests run it.
 */
export interface GroupableResult {
  id: string;
  url: string;
  type: string;
}

export interface GroupableTable {
  type: "table";
  id: string;
  rows: readonly GroupableResult[];
}

export interface GroupHead {
  product: string;
  name: string;
  /** Pages of this product that matched (a page with several heading matches counts once). */
  count: number;
}

/** The product of a result's address: `/<lang>/<product>/…`. */
export const productOfUrl = (url: string): string => url.split("#")[0]?.split("/")[2] ?? "";

const urlOf = (item: GroupableResult | GroupableTable): string =>
  item.type === "table" && "rows" in item
    ? (item.rows[0]?.url ?? "")
    : "url" in item
      ? item.url
      : "";

export function groupByProduct<T extends GroupableResult | GroupableTable>(
  items: readonly T[],
  names: Readonly<Record<string, string>>,
): { items: T[]; heads: Map<string, GroupHead> } {
  const order: string[] = [];
  const byProduct = new Map<string, T[]>();
  const pages = new Map<string, Set<string>>();
  for (const item of items) {
    const url = urlOf(item);
    const product = productOfUrl(url);
    if (!byProduct.has(product)) {
      byProduct.set(product, []);
      pages.set(product, new Set());
      order.push(product);
    }
    byProduct.get(product)?.push(item);
    pages.get(product)?.add(url.split("#")[0] ?? url);
  }
  const out: T[] = [];
  const heads = new Map<string, GroupHead>();
  for (const product of order) {
    const group = byProduct.get(product) ?? [];
    const first = group[0];
    if (!first) continue;
    heads.set(first.id, {
      product,
      name: names[product] ?? product,
      count: pages.get(product)?.size ?? 0,
    });
    out.push(...group);
  }
  return { items: out, heads };
}
