/**
 * The end of the page (`entNext`): the previous / next cards of the Platform and scale group, from
 * the product bar's data (the shell's `RelatedFor`), kept on the page's dark ground.
 */
import type { EntNextSection } from "@/lib/marketing/content";

import { RelatedFor } from "../../util/related-products";
import type { SectionProps } from "../types";

export async function EntNext({ section, doc, site }: SectionProps<EntNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : undefined;
  if (!path) return null;
  const cards = await RelatedFor({
    path,
    locale: site.locale,
    id: section.anchor ?? "keep-exploring",
  });
  if (!cards) return null;
  return <div className="dark en-next">{cards}</div>;
}
