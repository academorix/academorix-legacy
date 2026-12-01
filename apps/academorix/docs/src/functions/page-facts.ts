import type { Lang } from "./i18n.function";
import {
  frontedProduct,
  keptOutOfSearch,
  pageStatus,
  permissionFact,
  type PermissionFact,
} from "./products.ts";
import { STATUS_WORDS, type BadgeKind } from "./status-words.ts";

export { STATUS_WORDS, type BadgeKind };

/**
 * The data the page parts show (docs plan sections 6 and 9, ACA-2684): the status badge and the
 * "Needs" permission, worked out from a page's frontmatter (`product`, `status`, `permission`) and
 * the code, never written on the page. The badges and the strip that show them are
 * components/status-badge.tsx and components/applies-to.tsx (Help canvas v3, "states" board).
 */

export interface PageFacts {
  /** The badge, or `null` for a Coming product (it never shows a badge). */
  status: { kind: BadgeKind; words: string } | null;
  /** Keep the page out of search engines (a by-invitation product such as Oversight). */
  noindex: boolean;
  /** The permission the page's tasks need, or `null` when it names none. */
  needs: PermissionFact | null;
}

/**
 * What a page's frontmatter says, read through the code. `null` when it names unknown keys. A role
 * page that fronts a product (`slug`, lib/products.ts `frontedProduct`) takes that product's stage.
 */
export function pageFacts(
  data: { product: string; status: string; permission: string },
  lang: Lang,
  slug?: readonly string[],
): PageFacts | null {
  const status = pageStatus(frontedProduct(slug) ?? data.product, data.status);
  if (!status) return null;
  const kind = status.kind;
  return {
    status: kind === "coming" ? null : { kind, words: STATUS_WORDS[lang][kind] },
    noindex: status.noindex,
    needs: permissionFact(data.permission),
  };
}

/**
 * Whether a help address stays out of search engines (the "Beta, by invitation" badge's promise,
 * lib/products.ts `keptOutOfSearch`): an article of a by-invitation product (its frontmatter
 * `product`), any page under that product's folder (its tab and its sections, which have no
 * frontmatter), or a role page that fronts it (the Authority's Start here page). The page metadata,
 * the sitemap and the Markdown route all ask this one question.
 */
export function pageNoindex(
  data: { product: string } | null | undefined,
  slug: readonly string[] | undefined,
): boolean {
  return (
    keptOutOfSearch(data?.product ?? "") ||
    keptOutOfSearch(slug?.[0] ?? "") ||
    keptOutOfSearch(frontedProduct(slug) ?? "")
  );
}
