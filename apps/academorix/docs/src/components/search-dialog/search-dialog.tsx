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
  SearchDialogListItem,
  SearchDialogOverlay,
  type SearchItemType,
} from "fumadocs-ui/components/dialog/search";

import { guideVisual } from "@/src/functions/guides.function";

import { GuideFrame } from "../guide-frame/guide-frame";

/**
 * A result row (ACA-2351). A guide leads with its 96 px thumbnail, its section above its title;
 * heading and text matches under it stay as Fumadocs draws them. Every row takes the help centre's
 * one selected look (`.help-row`: a pale tint and a ring on the highlighted row, never only a colour).
 */
function ResultItem({ item, onClick }: { item: SearchItemType; onClick: () => void }) {
  if (item.type !== "page") {
    return <SearchDialogListItem className="help-row" item={item} onClick={onClick} />;
  }
  const visual = guideVisual(item.url);
  const section = item.breadcrumbs?.at(-1);
  return (
    <SearchDialogListItem className="help-row help-result" item={item} onClick={onClick}>
      <GuideFrame kind={visual.frame} name={visual.picture} size="thumb" />
      <span className="flex min-w-0 flex-col">
        {section ? <span className="text-xs text-fd-muted-foreground">{section}</span> : null}
        <span className="font-medium">
          {typeof item.content === "string" ? item.content : null}
        </span>
      </span>
    </SearchDialogListItem>
  );
}

/**
 * The help centre search (⌘K / Ctrl K): Fumadocs' built-in static search. The index is one JSON
 * file written at build (`/api/search`, src/app/api/search/route.ts) and searched in the browser,
 * filtered to the page's language; no search service, no query leaves the browser. A guide's result
 * shows its thumbnail (ACA-2351).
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
        <SearchDialogList Item={ResultItem} />
      </SearchDialogContent>
    </SearchDialog>
  );
}
