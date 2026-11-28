import type { Lang } from "./i18n";
import { pageStatus, permissionFact, type PermissionFact, type StatusKind } from "./products.ts";

/**
 * The data the coming page parts show (docs plan sections 6 and 9, ACA-2684): the status badge and
 * the "Needs:" permission, worked out from a page's frontmatter (`product`, `status`,
 * `permission`) and the code, never written on the page. No look here: the Permission and Status
 * parts decide how it appears, from the help-centre boards.
 */

/**
 * The status words per language (owner decision 3 names "Turned on by your academy"). The Arabic
 * and Russian words wait for the native review with the rest of the site's interface words
 * (TRANSLATIONS.md).
 */
export const STATUS_WORDS: Record<Lang, Record<StatusKind, string>> = {
  en: {
    live: "Live",
    academy: "Turned on by your academy",
    beta: "Beta",
    invitation: "By invitation",
    coming: "Coming",
  },
  ar: {
    live: "متاح",
    academy: "تفعّله أكاديميتك",
    beta: "تجريبي",
    invitation: "بدعوة",
    coming: "قريبًا",
  },
  ru: {
    live: "Доступно",
    academy: "Включает ваша академия",
    beta: "Бета",
    invitation: "По приглашению",
    coming: "Скоро",
  },
};

export interface PageFacts {
  status: { kind: StatusKind; words: string };
  /** Keep the page out of search engines (a by-invitation product such as Oversight). */
  noindex: boolean;
  /** The permission the page's tasks need, or `null` when it names none. */
  needs: PermissionFact | null;
}

/** What a page's frontmatter says, read through the code. `null` when it names unknown keys. */
export function pageFacts(
  data: { product: string; status: string; permission: string },
  lang: Lang,
): PageFacts | null {
  const status = pageStatus(data.product, data.status);
  if (!status) return null;
  return {
    status: { kind: status.kind, words: STATUS_WORDS[lang][status.kind] },
    noindex: status.noindex,
    needs: permissionFact(data.permission),
  };
}
