/**
 * Section components of the "library" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * - `libraryList` (the earlier type): a resource hub's documents, help grouped by category, the
 *   changelog as a timeline, the empty state.
 * - `libraryLatest` (new): the newest documents across some hubs, on the Resources page.
 *
 * The entry page (`/resources/<hub>/<slug>`) is `./entry-route.tsx`, used by
 * `app/[locale]/resources/[slug]/[entry]/page.tsx`.
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { LibraryLatest } from "./latest";
import { LibraryList } from "./list";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  libraryList: LibraryList as ComponentType<SectionProps<never>>,
  libraryLatest: LibraryLatest as ComponentType<SectionProps<never>>,
};
