import type { SiteLocale, SitePartnerItem } from "@academorix/domain";

/** What is wrong with one partner, by field (empty when it is whole). */
export function partnerProblems(it: SitePartnerItem, defaultLocale: SiteLocale) {
  return {
    name: !it.name[defaultLocale]?.trim(),
    href: !!it.href && !it.href.startsWith("https://"),
  };
}
