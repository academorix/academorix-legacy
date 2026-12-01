/**
 * `studioNext` — the previous / next cards of the page's sibling group (PAGE-TYPES section 3,
 * "Keep exploring Coaching and the app"), from the product bar's data through the shell's
 * `RelatedFor`, placed above the closing band. Its words are the navigation document's.
 */
import type { StudioNextSection } from "@/src/constants/marketing/content";

import { RelatedFor } from "#components/land/util/related-products";
import type { SectionProps } from "../types";

export function StudioNext({ section, doc, site }: SectionProps<StudioNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  return <RelatedFor id={section.anchor} locale={site.locale} path={path} />;
}
