import type { ComponentType } from "react";

import type { AnyDoc, Section } from "@/src/constants/marketing/content";

import { AREA_SECTIONS } from "./areas";
import { LAND_CORE } from "./core";
import { LAND_PLATFORM } from "./land-core";
import type { SectionProps, SiteContext } from "./types";

type AnyRenderer = ComponentType<SectionProps<never>>;

/**
 * Section `_type` → its component in the 2026-11 design. Each area of the site adds its map here;
 * every type of the content schema has an entry, and a type without one renders nothing.
 */
const RENDERERS: Partial<Record<Section["_type"], AnyRenderer>> = {
  ...(LAND_CORE as Record<string, AnyRenderer>),
  ...(LAND_PLATFORM as Record<string, AnyRenderer>),
  ...(AREA_SECTIONS as Record<string, AnyRenderer>),
};

/** Page builder: renders a document's `sections[]` in order. */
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
        const C = RENDERERS[s._type] as ComponentType<SectionProps<Section>> | undefined;
        return C ? <C key={s._key} doc={doc} section={s} site={site} /> : null;
      })}
    </>
  );
}
