import type { ComponentType } from "react";

import type { AnyDoc, Section } from "@/lib/marketing/content";

/** What every section component receives. */
export interface SectionProps<S extends Section> {
  section: S;
  /** The document being rendered (for context such as its title or path). */
  doc: AnyDoc;
}

/** A complete `_type → component` map for a slice of the section union. */
export type SectionRenderers<S extends Section> = {
  [K in S["_type"]]: ComponentType<SectionProps<Extract<S, { _type: K }>>>;
};
