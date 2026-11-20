/**
 * `ovsNext` — the previous / next cards of the page's sibling group ("Keep exploring For
 * authorities", LandOversightP3) from the product bar's data through the shell's `RelatedFor`,
 * on the page's night like every other section of this dark page. The words (group, names,
 * briefs) are the navigation document's, already in the page's language.
 */
import type { OvsNextSection } from "@/lib/marketing/content";

import { RelatedFor } from "../../util/related-products";
import type { SectionProps } from "../types";

export async function OvsNext({ section, doc, site }: SectionProps<OvsNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  const cards = await RelatedFor({ id: section.anchor, locale: site.locale, path });
  if (!cards) return null;
  return <div className="dark ov-next">{cards}</div>;
}
