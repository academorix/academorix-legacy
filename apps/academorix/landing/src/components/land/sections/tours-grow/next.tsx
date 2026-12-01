/**
 * `growNext` — the previous / next cards of the page's sibling group (PAGE-TYPES section 3), from
 * the product bar's data through the shell's `RelatedFor`, placed above the closing band. The
 * words (group, names, briefs) are the navigation document's, already in the page's language.
 */
import type { GrowNextSection } from "@/src/constants/marketing/content";

import { RelatedFor } from "#components/land/util/related-products";
import type { SectionProps } from "../types";

export function GrowNext({ section, doc, site }: SectionProps<GrowNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  return <RelatedFor id={section.anchor} locale={site.locale} path={path} />;
}
