// Academorix file contract:
// Purpose: The search dialog opened from the help centre header.
// Boundary: what search-dialog declares and nothing the rest of the search module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { useI18n } from "fumadocs-ui/contexts/i18n";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
} from "fumadocs-ui/components/dialog/search";

/**
 * The help centre search (⌘K / Ctrl K): Fumadocs' built-in static search. The index is one JSON
 * file written at build (`/api/search`, app/api/search/route.ts) and searched in the browser,
 * filtered to the page's language; no search service, no query leaves the browser.
 */
export default function HelpSearchDialog(props: SharedProps) {
  const { locale } = useI18n();
  const search = useStaticSearch({ from: "/api/search", locale });
  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList />
      </SearchDialogContent>
    </SearchDialog>
  );
}
