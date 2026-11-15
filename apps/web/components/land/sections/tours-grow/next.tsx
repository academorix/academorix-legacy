/**
 * `growNext` — the previous / next cards of the page's sibling group (PAGE-TYPES section 3), from
 * the product bar's data through the shell's `PrevNextFor`, placed above the closing band. The
 * words (group, names, briefs) are the navigation document's, already in the page's language.
 */
import type { GrowNextSection } from "@/lib/marketing/content";

import { PrevNextFor } from "../../shell/product-bar";
import type { SectionProps } from "../types";

export function GrowNext({ section, doc, site }: SectionProps<GrowNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  return <PrevNextFor id={section.anchor} locale={site.locale} path={path} />;
}
