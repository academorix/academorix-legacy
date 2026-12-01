/**
 * The end of the page (`entNext`): the previous / next cards of the Platform and scale group, from
 * the product bar's data (the shell's `relatedFor`), on the page's ground in the visitor's theme.
 */
import type { EntNextSection } from "@/src/constants/marketing/content";

import { relatedFor } from "#components/land/util/related-products";
import type { SectionProps } from "../types";

export async function EntNext({ section, doc, site }: SectionProps<EntNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : undefined;
  if (!path) return null;
  const cards = await relatedFor({
    path,
    locale: site.locale,
    id: section.anchor ?? "keep-exploring",
  });
  if (!cards) return null;
  return <div className="en-next">{cards}</div>;
}
