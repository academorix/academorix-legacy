import { pathOf, type RoleNextSection } from "@/src/constants/marketing/content";

import { RelatedFor } from "#components/land/util/related-products";
import type { SectionProps } from "../types";

/**
 * `roleNext` — the previous / next cards of the page's sibling group ("Keep exploring roles"),
 * from the product bar's data through the shell's `RelatedFor`, above the closing band.
 */
export function RoleNext({ section, doc, site }: SectionProps<RoleNextSection>) {
  return <RelatedFor id={section.anchor} locale={site.locale} path={pathOf(doc)} />;
}
