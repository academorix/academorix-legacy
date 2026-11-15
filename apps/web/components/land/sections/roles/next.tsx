import { pathOf, type RoleNextSection } from "@/lib/marketing/content";

import { PrevNextFor } from "../../shell/product-bar";
import type { SectionProps } from "../types";

/**
 * `roleNext` — the previous / next cards of the page's sibling group ("Keep exploring roles"),
 * from the product bar's data through the shell's `PrevNextFor`, above the closing band.
 */
export function RoleNext({ section, doc, site }: SectionProps<RoleNextSection>) {
  return <PrevNextFor id={section.anchor} locale={site.locale} path={pathOf(doc)} />;
}
