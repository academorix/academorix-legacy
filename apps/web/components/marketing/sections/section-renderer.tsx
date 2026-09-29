import type { ComponentType } from "react";

import type { AnyDoc, Section } from "@/lib/marketing/content";

import { ABOUT_SECTIONS } from "../about/sections";
import { AI_SECTIONS } from "../ai/sections";
import { HOME_SECTIONS } from "../home/sections";
import { LibraryList } from "../library/list";
import { PRICING_SECTIONS } from "../pricing/sections";
import { SAFETY_SECTIONS } from "../safety/sections";
import { SOLUTION_SECTIONS } from "../solutions/sections";
import { SPORT_SECTIONS } from "../sports/sections";
import { CORE_SECTIONS } from "./core";
import type { SectionProps, SiteContext } from "./types";

/** Every section `_type` → its component. Adding a section type means adding it here via its area map. */
const RENDERERS = {
  ...CORE_SECTIONS,
  ...HOME_SECTIONS,
  ...SPORT_SECTIONS,
  ...SAFETY_SECTIONS,
  ...AI_SECTIONS,
  ...SOLUTION_SECTIONS,
  ...PRICING_SECTIONS,
  ...ABOUT_SECTIONS,
  libraryList: LibraryList,
} as Record<Section["_type"], ComponentType<SectionProps<Section>>>;

/** Page builder: renders a document's `sections[]` in order. Unknown types render nothing. */
export function SectionRenderer({
  sections,
  doc,
  site,
}: {
  sections: readonly Section[];
  doc: AnyDoc;
  site: SiteContext;
}) {
  return (
    <>
      {sections.map((s) => {
        const C = RENDERERS[s._type];
        return C ? <C key={s._key} doc={doc} section={s} site={site} /> : null;
      })}
    </>
  );
}
