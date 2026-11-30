"use client";

import Link from "fumadocs-core/link";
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
import { useMemo, useState } from "react";

import { CHROME, fill } from "@/lib/chrome-copy";
import { guideVisual } from "@/lib/guides";
import { groupByProduct, type GroupHead } from "@/lib/search-groups";
import { SHELL } from "@/lib/shell-copy";

import { GuideFrame } from "./guide-frame";
import { LineIcon } from "./line-icons";
import { ProductMark } from "./product-mark";
import { SearchEmpty } from "./search-empty";
import { useSearchStart } from "./search-start";
import { useHelpLang } from "./use-help-lang";

/** A product group's head (Help canvas v3 `.hp-dlg-grp`): its mark, its name, its page count. */
function GroupHeading({ head, label }: { head: GroupHead; label: string }) {
  return (
    <div className="help-dlg-grp" role="presentation" title={label}>
      <ProductMark product={head.product} />
      {head.name}
      <span className="help-dlg-grp-n">{head.count}</span>
    </div>
  );
}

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
      <span className="help-result-text">
        {section ? <span className="help-result-section">{section}</span> : null}
        <span className="help-result-title">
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
 * search board: "All products" first, then one pill per product tab with its mark; ACA-2692). When
 * nothing matches, the board's §3 says so in the reader's language and, with a product chosen,
 * names it and offers "Search all products" (components/search-empty.tsx). Results are grouped by
 * product, each group headed by its name and page count (lib/search-groups.ts); with nothing typed
 * the dialog shows
 * "Start here by role" and "Popular" (lib/start-lists.ts, the 404's lists, through
 * components/search-start.tsx). No search service; no query leaves the browser, and the footer says
 * so. The product tags arrive as Fumadocs' own `tags` dialog option (`RootProvider search.options`,
 * app/[lang]/layout.tsx).
 */
export default function HelpSearchDialog({
  tags = [],
  ...props
}: SharedProps & { tags?: TagItem[] }) {
  const lang = useHelpLang();
  const start = useSearchStart();
  const words = CHROME[lang].search;
  const [tag, setTag] = useState<string | undefined>();
  const search = useStaticSearch({ from: "/api/search", locale: lang, tag });
  const typed = search.search.trim() !== "";
  const names = useMemo(() => Object.fromEntries(tags.map((t) => [t.value, t.name])), [tags]);
  const grouped = useMemo(
    () => (search.data ? groupByProduct(search.data.items, names) : undefined),
    [search.data, names],
  );
  const close = () => props.onOpenChange(false);
  return (
    <SearchDialog {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent className="help-search">
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          {/* The esc key on a keyboard; a phone's full-screen search shows "Cancel" instead. */}
          <SearchDialogClose className="help-search-close">
            <span className="help-close-esc">esc</span>
            <span className="help-close-cancel">{words.cancel}</span>
          </SearchDialogClose>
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
              <ProductMark product={t.value} />
              {t.name}
            </TagsListItem>
          ))}
        </TagsList>
        {!typed && start ? (
          <div className="help-dlg-start">
            <nav aria-label={words.startByRole}>
              <p className="help-dlg-start-h">{words.startByRole}</p>
              <ul className="help-tags">
                {start.roles.map((r) => (
                  <li key={r.url}>
                    <Link className="help-pill help-row" href={r.url} onClick={close}>
                      {r.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <nav aria-label={words.popular}>
              <p className="help-dlg-start-h">{words.popular}</p>
              <ul className="help-dlg-popular">
                {start.popular.map((p) => (
                  <li key={p.url}>
                    <Link className="help-srow help-row" href={p.url} onClick={close}>
                      <span className="help-pic" data-size="sm">
                        <ProductMark product={p.product} />
                      </span>
                      <span className="help-srow-title">
                        <span className="help-result-title">{p.title}</span>
                        <span className="help-result-section">
                          {names[p.product] ?? p.product} · {p.section}
                        </span>
                      </span>
                      <LineIcon className="help-srow-chev" name="chevronEnd" />
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        ) : null}
        <SearchDialogList
          Empty={() => (
            <SearchEmpty
              contact={SHELL[lang].header.contact}
              product={tags.find((t) => t.value === tag)}
              q={search.search}
              words={words}
              onSearchAll={() => setTag(undefined)}
            />
          )}
          Item={({ item, onClick }) => {
            const head = grouped?.heads.get(item.id);
            return (
              <>
                {head ? (
                  <GroupHeading
                    head={head}
                    label={fill(words.groupLabel, { product: head.name, n: head.count })}
                  />
                ) : null}
                <ResultItem item={item} onClick={onClick} />
              </>
            );
          }}
          items={typed ? grouped?.items : null}
        />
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
