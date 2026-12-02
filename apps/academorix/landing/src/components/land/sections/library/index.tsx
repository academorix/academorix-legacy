/**
 * Section components of the "library" area: section `_type` → component. The registry
 * (`../registry.tsx`) spreads this map; a type listed here replaces the earlier component.
 * Canvas v43 boards: LandResources, LandResourcesChangelog, LandArticle, LandPlaybook,
 * LandTemplateDetail.
 *
 * - `libraryHubTop`: the top of `/resources` (masthead with search and filters, the lead).
 * - `libraryMore`: "More to read", every article and playbook the lead does not show.
 * - `libraryShelf`: one type of the library on `/resources`: templates with their first page,
 *   releases with their screen; every item while the type has no index page (fewer than six).
 * - `libraryHelp`: the Help Centre band. `libraryNewsletter`: the academy letter.
 * - `libraryChangelogTop`: the top of `/resources/changelog`.
 * - `libraryList` (the earlier type): a hub's documents; the changelog's filtered timeline.
 * - `libraryLatest`: the newest documents across some hubs.
 * - `libraryKit`: the covers, words and extras the resource pages read; draws nothing.
 *
 * The entry page (`/resources/<hub>/<slug>`) is `./entry-route.tsx` (article, playbook,
 * template), used by `src/app/[locale]/resources/[slug]/[entry]/page.tsx`; which hub addresses serve a
 * page and which redirect is `./hub-route.ts` (rules in `src/constants/marketing/content/collections.constant.ts`).
 */
import type { ComponentType } from "react";

import type { SectionProps } from "../types";
import { LibraryChangelogTop } from "./changelog";
import { LibraryHelp } from "./help";
import { LibraryHubTop, LibraryMore } from "./hub";
import { LibraryLatest } from "./latest";
import { LibraryList } from "./list";
import { LibraryNewsletter } from "./newsletter";
import { LibraryShelf } from "./shelf";

/** `libraryKit` is data for the resource pages: nothing to draw. */
function LibraryKit() {
  return null;
}

export const SECTIONS: Record<string, ComponentType<SectionProps<never>>> = {
  libraryList: LibraryList as ComponentType<SectionProps<never>>,
  libraryLatest: LibraryLatest as ComponentType<SectionProps<never>>,
  libraryShelf: LibraryShelf as ComponentType<SectionProps<never>>,
  libraryHubTop: LibraryHubTop as ComponentType<SectionProps<never>>,
  libraryMore: LibraryMore as ComponentType<SectionProps<never>>,
  libraryHelp: LibraryHelp as ComponentType<SectionProps<never>>,
  libraryNewsletter: LibraryNewsletter as ComponentType<SectionProps<never>>,
  libraryChangelogTop: LibraryChangelogTop as ComponentType<SectionProps<never>>,
  libraryKit: LibraryKit as ComponentType<SectionProps<never>>,
};
