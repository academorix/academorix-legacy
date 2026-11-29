"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import type { SharedProps, TagItem } from "fumadocs-ui/contexts/search";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogListItem,
  SearchDialogOverlay,
  TagsList,
  TagsListItem,
  type SearchItemType,
} from "fumadocs-ui/components/dialog/search";
import { useState } from "react";

import { CHROME } from "@/lib/chrome-copy";
import { guideVisual } from "@/lib/guides";

import { GuideFrame } from "./guide-frame";
import { ProductMark } from "./product-mark";
import { useHelpLang } from "./use-help-lang";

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
 * file written at build (`/api/search`, app/api/search/route.ts) and searched in the browser,
 * filtered to the page's language and, with Fumadocs' `TagsList`, to one product (Help canvas v3
 * search board: "All products" first). No search service; no query leaves the browser, and the
 * footer says so. A guide's result shows its thumbnail (ACA-2351). The product tags arrive as
 * Fumadocs' own `tags` dialog option (`RootProvider search.options`, app/[lang]/layout.tsx): one per
 * product folder of the language's menu.
 */
export default function HelpSearchDialog({
  tags = [],
  ...props
}: SharedProps & { tags?: TagItem[] }) {
  const lang = useHelpLang();
  const words = CHROME[lang].search;
  const [tag, setTag] = useState<string | undefined>();
  const search = useStaticSearch({ from: "/api/search", locale: lang, tag });
  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent className="help-search">
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <TagsList
          aria-label={words.filters}
          allowClear
          className="help-search-tags"
          onTagChange={setTag}
          role="group"
          tag={tag}
        >
          <button
            aria-pressed={tag === undefined}
            className="help-pill help-row"
            data-active={tag === undefined || undefined}
            type="button"
            onClick={() => setTag(undefined)}
          >
            {words.allProducts}
          </button>
          {tags.map((t) => (
            <TagsListItem
              key={t.value}
              aria-pressed={tag === t.value}
              className="help-pill help-row"
              tabIndex={0}
              value={t.value}
            >
              <ProductMark product={t.value} size={14} />
              {t.name}
            </TagsListItem>
          ))}
        </TagsList>
        <SearchDialogList Item={ResultItem} />
        <SearchDialogFooter className="help-search-foot">
          <span className="help-search-keys">
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            {words.move}
          </span>
          <span className="help-search-keys">
            <kbd>↵</kbd>
            {words.open}
          </span>
          <span className="help-search-keys">
            <kbd>esc</kbd>
            {words.close}
          </span>
          <span className="help-search-private">{words.private}</span>
        </SearchDialogFooter>
      </SearchDialogContent>
    </SearchDialog>
  );
}
