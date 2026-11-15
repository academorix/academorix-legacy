/**
 * Section components of the "library" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 *
 * - `libraryList` (the earlier type): a resource hub's documents, help grouped by category, the
 *   changelog as a timeline, the empty state.
 * - `libraryLatest` (new): the newest documents across some hubs.
 * - `libraryShelf` (new): one type of the library on the `/resources` hub; every item while the
 *   type has no index page of its own (fewer than six), else the newest and a link to its index.
 *
 * The entry page (`/resources/<hub>/<slug>`) is `./entry-route.tsx`, used by
 * `app/[locale]/resources/[slug]/[entry]/page.tsx`; which hub addresses serve a page and which
 * redirect is `./hub-route.ts` (rules in `lib/marketing/content/collections.ts`).
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { LibraryLatest } from "./latest";
import { LibraryList } from "./list";
import { LibraryShelf } from "./shelf";

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  libraryList: LibraryList as ComponentType<SectionProps<never>>,
  libraryLatest: LibraryLatest as ComponentType<SectionProps<never>>,
  libraryShelf: LibraryShelf as ComponentType<SectionProps<never>>,
};
