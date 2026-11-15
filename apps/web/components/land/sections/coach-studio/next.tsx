/**
 * `studioNext` — the previous / next cards of the page's sibling group (PAGE-TYPES section 3,
 * "Keep exploring Coaching and the app"), from the product bar's data through the shell's
 * `PrevNextFor`, placed above the closing band. Its words are the navigation document's.
 */
import type { StudioNextSection } from "@/lib/marketing/content";

import { PrevNextFor } from "../../shell/product-bar";
import type { SectionProps } from "../types";

export function StudioNext({ section, doc, site }: SectionProps<StudioNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  return <PrevNextFor id={section.anchor} locale={site.locale} path={path} />;
}
